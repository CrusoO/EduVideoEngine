/*
 * The story player shell (ADR 0127): turns the page that draws a story (scripts/story-runtime.js, window.__draw(T)) into something a person can play on a device, with no server.
 * It adds a clock, a play button, a seek bar, the voice, and an API. It never draws anything itself: every frame is window.__draw(T), the same function the video render calls
 * (a frame depends on its time alone, proved in packages/pipeline/tests/story-frame-equality.test.ts), so the picture on a device is the picture in the video.
 *
 * The voice is one mixed track, voice.opus or voice.m4a, whichever the browser can play. While it plays it is the clock; if it cannot play (blocked, missing, a decode error) the
 * animation keeps going on the wall clock without sound, and an "audio_unavailable" event says so. Nothing is fetched after load except that one file.
 *
 * API (window.StoryPlayer): play(), pause(), seek(ms), getTimeMs(), getTotalMs(), isPlaying(), hasVoice(), on(name, fn), off(name, fn), destroy(),
 * and (ADR 0132) setStill(on), isStill(), getStats().
 * Events: ready, play, pause, seek, ended, interrupted, audio_unavailable, still. When the page is inside a frame, each event is also posted to the parent as
 * { source: "eve-story-player", event, timeMs } (no text, no personal data). Keys: space plays and pauses, the arrows move 5 seconds.
 *
 * Modes (ADR 0132):
 *  - Still pictures: when the device asks for reduced motion (prefers-reduced-motion), or ?motion=still, or the "Still" button, the picture does not move. While a sentence
 *    is said, the frame shown is the frame at the end of that sentence, window.__draw(end - 1); it changes only when the next sentence starts. ?motion=full turns it off.
 *  - Portrait: when the window is taller than it is wide, the frame fills the width at the top and the sentence being said is shown below it in large type, because the
 *    words inside a 1920 by 1080 frame are too small on a phone held upright.
 *  - Measure: ?measure=1 shows a panel of numbers for testing on a real phone (time to ready, the voice file chosen, frame times, voice stalls, drift). Nothing is sent anywhere.
 */
(function () {
  "use strict";
  var S = window.__STORY;
  var draw = window.__draw;
  var cfg = window.__STORY_PLAYER || {};
  var total = S.totalMs;
  var frame = document.getElementById("frame");
  var bar = document.getElementById("sp-bar");
  var playBtn = document.getElementById("sp-play");
  var seekEl = document.getElementById("sp-seek");
  var timeEl = document.getElementById("sp-time");
  var t = 0; // the time shown, milliseconds
  var t0 = 0; // the time when the wall clock last started
  var w0 = 0; // performance.now() when the wall clock last started
  var playing = false;
  var raf = 0;
  var destroyed = false;
  var listeners = {};
  var audio = null;
  var audioUsable = false;
  var silentSaid = false; // "audio_unavailable" is said once, when it first matters (a host cannot listen before the page runs)
  var stillBtn = document.getElementById("sp-still");
  var capEl = document.getElementById("sp-caption");
  var capText = document.getElementById("sp-cap-text");
  var measureEl = document.getElementById("sp-measure");
  var params = new URLSearchParams(location.search);
  var lastDrawn = -1; // the time last given to draw(), so a still picture is drawn once
  var portrait = false;

  // every sentence, in order, with the time it is shown until (the next sentence, or the end of its scene)
  var spans = [];
  (S.scenes || []).forEach(function (sc) {
    var ss = sc.sentences || [];
    for (var i = 0; i < ss.length; i++) spans.push({ start: ss[i].startMs, end: i + 1 < ss.length ? ss[i + 1].startMs : sc.endMs, text: ss[i].text || "" });
  });
  function spanAt(ms) {
    var found = null;
    for (var i = 0; i < spans.length; i++) if (ms >= spans[i].start) found = spans[i];
    return found;
  }
  // the time whose frame a still picture shows: the end of the sentence being said (before the first sentence, the first frame)
  function heldTime(ms) {
    var sp = spanAt(ms);
    return sp ? Math.max(sp.start, sp.end - 1) : 0;
  }

  var motionParam = params.get("motion");
  var still = motionParam === "still" ? true : motionParam === "full" ? false : !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // measure mode: numbers for a test on a real phone, shown on the page and returned by getStats(); never sent
  var measuring = params.get("measure") === "1";
  var stats = {
    readyMs: 0,
    voiceFile: "none",
    canPlay: {},
    frames: 0,
    drawMs: [],
    gapMs: [],
    longGaps: 0,
    stalls: 0,
    voiceStartMs: 0,
    maxDriftMs: 0,
    still: false,
    portrait: false,
    device: { dpr: window.devicePixelRatio || 1, screen: (screen.width || 0) + "x" + (screen.height || 0), cores: navigator.hardwareConcurrency || 0, memoryGb: navigator.deviceMemory || 0, agent: navigator.userAgent },
  };
  var lastFrameAt = 0;
  var audioMark = null; // { a: audio ms, w: wall ms } when the voice last started, to measure drift
  var lastAudioMs = -1;
  var lastAudioMoveAt = 0;
  // the voice takes a moment to start after Play or a jump: that start-up is reported as "voice start", and only a stop after the voice has moved counts as a stall
  var voiceFrom = 0; // the voice time asked for at the last Play or jump (ms)
  var voiceAskedAt = 0; // the wall time of that ask
  var voiceStarted = false;
  var stallCounted = false; // the stall that is going on has been counted (once per stall)
  function askVoice(fromMs) {
    voiceFrom = fromMs;
    voiceAskedAt = performance.now();
    voiceStarted = false;
    stallCounted = false;
  }
  function pct(list, p) {
    if (!list.length) return 0;
    var s = list.slice().sort(function (a, b) {
      return a - b;
    });
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  }
  function summary() {
    return {
      readyMs: Math.round(stats.readyMs),
      voiceFile: stats.voiceFile,
      canPlay: stats.canPlay,
      hasVoice: audioUsable,
      frames: stats.frames,
      drawMsP50: +pct(stats.drawMs, 0.5).toFixed(2),
      drawMsP95: +pct(stats.drawMs, 0.95).toFixed(2),
      drawMsMax: +pct(stats.drawMs, 1).toFixed(2),
      fps: stats.gapMs.length ? +(1000 / pct(stats.gapMs, 0.5)).toFixed(1) : 0,
      longGaps: stats.longGaps,
      stalls: stats.stalls,
      voiceStartMs: Math.round(stats.voiceStartMs),
      maxDriftMs: Math.round(stats.maxDriftMs),
      still: still,
      portrait: portrait,
      device: stats.device,
    };
  }
  function showStats() {
    if (!measureEl) return;
    var s = summary();
    measureEl.textContent =
      "ready " + s.readyMs + " ms | voice " + s.voiceFile + (s.hasVoice ? "" : " (silent)") + "\n" +
      "draw p50 " + s.drawMsP50 + " p95 " + s.drawMsP95 + " max " + s.drawMsMax + " ms | " + s.fps + " fps | long gaps " + s.longGaps + "\n" +
      "stalls " + s.stalls + " | voice start " + s.voiceStartMs + " ms | drift max " + s.maxDriftMs + " ms | " + (s.still ? "still" : "moving") + (s.portrait ? " portrait" : " landscape") + "\n" +
      "dpr " + s.device.dpr + " | screen " + s.device.screen + " | cores " + s.device.cores + " | memory " + s.device.memoryGb + " GB";
  }

  function emit(name) {
    var fns = (listeners[name] || []).slice();
    for (var i = 0; i < fns.length; i++) {
      try {
        fns[i]({ event: name, timeMs: t });
      } catch (e) {
        /* a host's handler must not stop the player */
      }
    }
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage({ source: "eve-story-player", event: name, timeMs: t }, "*");
    } catch (e) {
      /* a parent that cannot be reached is not an error */
    }
  }

  // fit the 1920 by 1080 frame into the window above the bar, keeping its shape; held upright, the frame goes to the top and the sentence is shown below it
  function fit() {
    var w = window.innerWidth;
    var h = window.innerHeight - bar.offsetHeight;
    portrait = !!capEl && spans.length > 0 && window.innerHeight > window.innerWidth;
    stats.portrait = portrait;
    var k = Math.max(0.01, Math.min(w / 1920, h / 1080));
    var x = (w - 1920 * k) / 2;
    var y = portrait ? 0 : (h - 1080 * k) / 2;
    frame.style.transform = "translate(" + x + "px," + y + "px) scale(" + k + ")";
    if (capEl) {
      capEl.style.display = portrait ? "block" : "none";
      capEl.style.top = Math.round(1080 * k) + "px";
      capEl.style.bottom = bar.offsetHeight + "px";
    }
  }

  function fmt(ms) {
    var s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  }

  function render() {
    var shown = still ? heldTime(t) : t;
    if (shown !== lastDrawn) {
      var d0 = measuring ? performance.now() : 0;
      draw(shown);
      lastDrawn = shown;
      if (measuring) stats.drawMs.push(performance.now() - d0);
    }
    if (capText && portrait) {
      var sp = spanAt(t);
      var text = sp ? sp.text : "";
      if (capText.textContent !== text) capText.textContent = text;
    }
    seekEl.value = String(Math.round(t));
    timeEl.textContent = fmt(t) + " / " + fmt(total);
  }

  function setStill(on) {
    if (destroyed) return;
    still = !!on;
    stats.still = still;
    lastDrawn = -1;
    if (stillBtn) stillBtn.setAttribute("aria-pressed", still ? "true" : "false");
    render();
    emit("still");
  }

  // measure: the gap between frames, a voice that stops moving while it should play (a stall), and how far the voice clock moved from the wall clock
  function measureTick(now) {
    stats.frames++;
    if (lastFrameAt) {
      var gap = now - lastFrameAt;
      stats.gapMs.push(gap);
      if (gap > 50) stats.longGaps++;
    }
    lastFrameAt = now;
    if (audioUsable && audio && !audio.paused) {
      var a = audio.currentTime * 1000;
      if (a !== lastAudioMs) {
        if (!voiceStarted && a - voiceFrom > 5) {
          voiceStarted = true;
          stats.voiceStartMs = Math.max(stats.voiceStartMs, now - voiceAskedAt);
        }
        lastAudioMs = a;
        lastAudioMoveAt = now;
        stallCounted = false;
      } else if (voiceStarted && !stallCounted && lastAudioMoveAt && now - lastAudioMoveAt > 250) {
        // a stall is a voice clock that is still where it was at a later look, not a late look at a clock that kept going (that is a long gap)
        stats.stalls++;
        stallCounted = true;
      }
      if (!audioMark && a > 0) audioMark = { a: a, w: now };
      if (audioMark) stats.maxDriftMs = Math.max(stats.maxDriftMs, Math.abs(a - audioMark.a - (now - audioMark.w)));
    }
    if (stats.frames % 15 === 0) showStats();
  }

  function current() {
    if (audioUsable && !audio.paused && audio.readyState >= 2) return audio.currentTime * 1000;
    return t0 + (performance.now() - w0);
  }

  function tick() {
    raf = 0;
    if (!playing || destroyed) return;
    t = Math.max(0, Math.min(current(), total));
    if (measuring) measureTick(performance.now());
    render();
    if (t >= total) {
      stop();
      emit("ended");
      return;
    }
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    audioMark = null;
    lastFrameAt = 0;
    lastAudioMoveAt = 0;
    if (audio) audio.pause();
    if (measuring) showStats();
    playBtn.textContent = "Play";
    playBtn.setAttribute("aria-label", "Play");
  }

  function startWall() {
    t0 = t;
    w0 = performance.now();
  }

  function play() {
    if (destroyed || playing) return;
    if (t >= total) t = 0;
    playing = true;
    startWall();
    playBtn.textContent = "Pause";
    playBtn.setAttribute("aria-label", "Pause");
    if (audioUsable) {
      audio.currentTime = t / 1000;
      askVoice(t);
      var p = audio.play();
      if (p && p.catch)
        p.catch(function () {
          audioUsable = false;
          startWall();
          sayNoVoice();
        });
    } else sayNoVoice();
    emit("play");
    raf = requestAnimationFrame(tick);
  }

  function sayNoVoice() {
    if (silentSaid) return;
    silentSaid = true;
    emit("audio_unavailable");
  }

  function pause() {
    if (destroyed || !playing) return;
    t = Math.max(0, Math.min(current(), total));
    stop();
    render();
    emit("pause");
  }

  function seek(ms) {
    if (destroyed) return;
    t = Math.max(0, Math.min(Number(ms) || 0, total));
    startWall();
    audioMark = null;
    if (audioUsable) {
      audio.currentTime = t / 1000;
      askVoice(t);
    }
    render();
    emit("seek");
  }

  function on(name, fn) {
    (listeners[name] = listeners[name] || []).push(fn);
  }
  function off(name, fn) {
    listeners[name] = (listeners[name] || []).filter(function (f) {
      return f !== fn;
    });
  }

  function destroy() {
    if (destroyed) return;
    stop();
    destroyed = true;
    window.removeEventListener("resize", fit);
    document.removeEventListener("keydown", onKey);
    if (audio) {
      audio.removeAttribute("src");
      audio.load();
    }
    listeners = {};
  }

  function onKey(e) {
    if (e.target && e.target.tagName === "INPUT" && e.target.type === "range") return;
    if (e.key === " ") {
      e.preventDefault();
      if (playing) pause();
      else play();
    } else if (e.key === "ArrowRight") seek(t + 5000);
    else if (e.key === "ArrowLeft") seek(t - 5000);
  }

  // the voice: the first file the browser says it can play
  if (cfg.audio && cfg.audio.length) {
    audio = new Audio();
    audio.preload = "auto";
    var chosen = "";
    for (var i = 0; i < cfg.audio.length; i++) {
      var can = audio.canPlayType(cfg.audio[i].type);
      stats.canPlay[cfg.audio[i].src] = can || "no";
      if (can && !chosen) chosen = cfg.audio[i].src;
    }
    if (chosen) {
      stats.voiceFile = chosen;
      audio.src = chosen;
      audioUsable = true;
      audio.addEventListener("error", function () {
        if (audioUsable) {
          audioUsable = false;
          if (playing) startWall();
          sayNoVoice();
        }
      });
      // the system took the sound away (a call, another app): stop and say so, the host decides what next
      audio.addEventListener("pause", function () {
        if (playing && !audio.ended && audioUsable && t < total) {
          t = Math.max(0, Math.min(audio.currentTime * 1000, total));
          stop();
          render();
          emit("interrupted");
        }
      });
    }
  }

  playBtn.addEventListener("click", function () {
    if (playing) pause();
    else play();
  });
  seekEl.max = String(total);
  seekEl.addEventListener("input", function () {
    seek(Number(seekEl.value));
  });
  if (stillBtn)
    stillBtn.addEventListener("click", function () {
      setStill(!still);
    });
  stats.still = still;
  if (stillBtn) stillBtn.setAttribute("aria-pressed", still ? "true" : "false");
  if (measureEl) measureEl.style.display = measuring ? "block" : "none";
  window.addEventListener("resize", fit);
  document.addEventListener("keydown", onKey);
  fit();
  var at = Number(params.get("t"));
  if (at > 0) t = Math.min(at, total);
  render();
  stats.readyMs = performance.now();
  if (measuring) showStats();

  window.StoryPlayer = {
    version: 1,
    play: play,
    pause: pause,
    seek: seek,
    getTimeMs: function () {
      return playing ? Math.max(0, Math.min(current(), total)) : t;
    },
    getTotalMs: function () {
      return total;
    },
    hasVoice: function () {
      return audioUsable;
    },
    isPlaying: function () {
      return playing;
    },
    on: on,
    off: off,
    destroy: destroy,
    setStill: setStill,
    isStill: function () {
      return still;
    },
    getStats: summary,
  };
  emit("ready");
})();
