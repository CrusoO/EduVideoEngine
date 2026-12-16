/*
 * The story player shell (ADR 0127): turns the page that draws a story (scripts/story-runtime.js, window.__draw(T)) into something a person can play on a device, with no server.
 * It adds a clock, a play button, a seek bar, the voice, and an API. It never draws anything itself: every frame is window.__draw(T), the same function the video render calls
 * (a frame depends on its time alone, proved in packages/pipeline/tests/story-frame-equality.test.ts), so the picture on a device is the picture in the video.
 *
 * The voice is one mixed track, voice.opus or voice.m4a, whichever the browser can play. While it plays it is the clock; if it cannot play (blocked, missing, a decode error) the
 * animation keeps going on the wall clock without sound, and an "audio_unavailable" event says so. Nothing is fetched after load except that one file.
 *
 * API (window.StoryPlayer): play(), pause(), seek(ms), getTimeMs(), getTotalMs(), isPlaying(), hasVoice(), on(name, fn), off(name, fn), destroy().
 * Events: ready, play, pause, seek, ended, interrupted, audio_unavailable. When the page is inside a frame, each event is also posted to the parent as
 * { source: "eve-story-player", event, timeMs } (no text, no personal data). Keys: space plays and pauses, the arrows move 5 seconds.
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

  // fit the 1920 by 1080 frame into the window above the bar, keeping its shape
  function fit() {
    var w = window.innerWidth;
    var h = window.innerHeight - bar.offsetHeight;
    var k = Math.max(0.01, Math.min(w / 1920, h / 1080));
    var x = (w - 1920 * k) / 2;
    var y = (h - 1080 * k) / 2;
    frame.style.transform = "translate(" + x + "px," + y + "px) scale(" + k + ")";
  }

  function fmt(ms) {
    var s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  }

  function render() {
    draw(t);
    seekEl.value = String(Math.round(t));
    timeEl.textContent = fmt(t) + " / " + fmt(total);
  }

  function current() {
    if (audioUsable && !audio.paused && audio.readyState >= 2) return audio.currentTime * 1000;
    return t0 + (performance.now() - w0);
  }

  function tick() {
    raf = 0;
    if (!playing || destroyed) return;
    t = Math.max(0, Math.min(current(), total));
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
    if (audio) audio.pause();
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
    if (audioUsable) audio.currentTime = t / 1000;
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
    for (var i = 0; i < cfg.audio.length && !chosen; i++) if (audio.canPlayType(cfg.audio[i].type)) chosen = cfg.audio[i].src;
    if (chosen) {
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
  window.addEventListener("resize", fit);
  document.addEventListener("keydown", onKey);
  fit();
  var at = Number(new URLSearchParams(location.search).get("t"));
  if (at > 0) t = Math.min(at, total);
  render();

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
  };
  emit("ready");
})();
