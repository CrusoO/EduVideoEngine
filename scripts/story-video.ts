/**
 * pnpm vite-node scripts/story-video.ts <job folder> --stage build|render [--voice piper|kokoro] [--theme whiteboard|dark] [--fps 15]
 *
 * The animated story (ADR 0091), the second half of a job whose request carries a `story`. Run by scripts/video-job.ts in two stages, so a retry resumes where it stopped.
 * build: read the story (sanitizeStory), voice every sentence, work out when every cue happens, typeset the formulas and write the page that draws it (story/page.html,
 * story/timeline.json). render: open that page in several browsers tabs, ask it for the picture at each time the frame plan names (faster where something moves, slower where
 * nothing does), lay the voice on the timeline and encode story/lesson.mp4. No model is called and nothing is paid.
 */
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ffmpegPath from "ffmpeg-static";
import { chromium } from "@playwright/test";
import { REPO_ROOT, readEnv } from "../packages/adapters/src";
import { hasObject3d, launchOptionsFor, readObjectCoreScript, renderPagesFor } from "../packages/pipeline/job/object3d-render";
import { FRAME, KOKORO_VOICES, RENDER_SETTINGS, pageReadyMessage, pageReadyTimeoutMs, pipeRepeats, LessonRequest, resolveStoryOptions, storyForRender, frameTicks, kokoroSynthesizer, kokoroTools, sentenceCacheEnabled, withSentenceCache, piperLangModel, piperLangSynthesizer, isAllowedForUse, voiceById, piperSynthesizer, piperTools, placeStory, placedQA, resolveLayout, sanitizeStory, speechText, speedFor, spokenMathForVoice, sentenceCaptionCues, storyPageHtml, storyQA, toWebVtt, type PlacedStory, type QANote, type StorySentencePace } from "../packages/pipeline";
import { wavInfo } from "../packages/voice/src";
import { mixVoice, trimSilence } from "./voice-finish";

const args = process.argv.slice(2);
const jobDir = resolve(args.find((a) => !a.startsWith("--")) ?? "");
/** How many voice workers speak sentences at once (3; 1 to 3 through VIDEO_VOICE_WORKERS, for a machine too short of memory to load the model three times). */
const VOICE_WORKERS = Math.min(3, Math.max(1, Math.round(Number(process.env.VIDEO_VOICE_WORKERS) || 3)));
const option = (name: string, fallback: string): string => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1]! : fallback;
};
const stage = option("stage", "");
if (!jobDir || !existsSync(join(jobDir, "request.json")) || (stage !== "build" && stage !== "render")) {
  console.error("usage: story-video.ts <job folder> --stage build|render [--voice piper|kokoro] [--theme whiteboard|dark] [--fps 15]");
  process.exit(2);
}
const request = LessonRequest.parse(JSON.parse(readFileSync(join(jobDir, "request.json"), "utf8")));
const clean = sanitizeStory(storyForRender(request.story, readEnv(), REPO_ROOT).story);
if (!clean.story) {
  console.error(`the story is not usable: ${clean.notes.join("; ")}`);
  process.exit(2);
}
const story = clean.story;
const dir = join(jobDir, "story");
const theme = option("theme", request.options.theme) === "dark" ? "dark" : "whiteboard";
const visualStyle = (option("style", request.options.style ?? "technical") === "animated" ? "animated" : "technical") as "animated" | "technical";
const resolved = resolveStoryOptions(request.options); // the same defaults the job runner passes, so running this script by hand gives the same video
const chrome = option("chrome", resolved.chrome) === "none" ? "none" : "full";
const captionsMode = option("captions", request.options.captions ?? "sentence");
const sidecar = captionsMode === "sidecar"; // ADR 0114: no caption band in the picture; captions.vtt is written beside the video instead
const captions = captionsMode === "none" || sidecar ? "none" : "sentence";
const font = option("font", resolved.font) === "atkinson" ? "atkinson" : "inter";
const speedOption = Number(option("speed", String(resolved.voiceSpeed ?? "")));
const locale = request.options.locale ?? "en-IN";
const isDevanagari = locale === "hi-IN" || locale === "ne-NP";
// ADR 0106: off unless the request (or --spoken-math) asks, and only for Hindi and Nepali; the English path below is then the code it always was
const spokenMathRegister = option("spoken-math", request.options.spokenMath ?? "");
const spokenMathOn = isDevanagari && (spokenMathRegister === "hinglish" || spokenMathRegister === "ncert");
const sayText = (text: string): { text: string; extraPauseMs: number } => {
  if (!spokenMathOn) return { text: speechText(text), extraPauseMs: 0 };
  const m = spokenMathForVoice(text, { language: locale === "ne-NP" ? "ne" : "hi", register: spokenMathRegister as "hinglish" | "ncert" });
  return { text: speechText(m.text), extraPauseMs: m.extraPauseMs };
};
// ADR 0121: the render profile ("standard" is the render as it always was) and the page-ready timeout; the timeout may also come from VIDEO_PAGE_READY_TIMEOUT_MS (read here, through the engine's one env reader)
const profile = option("render", request.options.render?.profile ?? "standard") === "fast" ? "fast" : "standard";
const rs = RENDER_SETTINGS[profile];
const readyMs = pageReadyTimeoutMs(Number(option("page-ready-timeout-ms", "")) || request.options.render?.pageReadyTimeoutMs, readEnv().VIDEO_PAGE_READY_TIMEOUT_MS);
const timelineFile = join(dir, "timeline.json");
const pageFile = join(dir, "page.html");

/** Pages that draw frames at once: 3 took 70 s for the 856 frames of a 105 s video, 5 took 63 s and 7 took 56 s on an 8-thread laptop; each page costs memory, so it stops at 6. */
const RENDER_PAGES = Math.min(6, Math.max(3, availableParallelism() - 2));
const FRAME_ATTEMPTS = 3;

/** Prints the time since the last lap, so a stage's phases can be compared (measurement only: nothing else depends on it). */
let lapAt = Date.now();
const lap = (label: string): void => {
  const now = Date.now();
  console.log(`  ${label}: ${((now - lapAt) / 1000).toFixed(1)} s`);
  lapAt = now;
};

type Timeline = { totalMs: number; voice: { id: string; status: string }; placed: PlacedStory; audio: Array<{ wav: string; startMs: number }>; dropped: string[]; qa: { story: QANote[]; timing: QANote[]; layout?: QANote[] } };

async function build(): Promise<void> {
  lapAt = Date.now();
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "voice"), { recursive: true });
  // Locale-aware voice routing: hi-IN uses Kokoro Hindi voice; ne-NP uses Piper with Chitwan model
  const LOCALE_KOKORO: Record<string, { voice: string; speed: number }> = {
    "en-IN": { voice: "af_heart", speed: 0.92 },
    "hi-IN": { voice: "hf_alpha", speed: 0.88 },
  };
  const voiceName = option("voice", request.options.voice);
  const kokCfg = LOCALE_KOKORO[locale];
  const useKokoro = voiceName === "kokoro" || (voiceName === "auto" && !!kokCfg);
  // one job per sentence, with the pace and the silence its markers ask for (ADR 0097)
  const jobs = story.scenes.flatMap((sc, si) =>
    sc.sentences.map((s, i) => ({ si, i, text: s.text, file: `voice/s${si}_${i}.wav`, pauseMs: s.pauseMs ?? 0, pace: s.pace as StorySentencePace | undefined })),
  );
  const durations: number[][] = story.scenes.map((sc) => sc.sentences.map(() => 0));
  let next = 0;
  // synthVoice is set in whichever branch runs and used when writing the timeline
  let synthVoice: { id: string; status: string } = { id: "unknown", status: "unknown" };
  // a voice named in the request, if it is a registry voice of this locale (ADR 0120); the explainer default (af_kore) is English and is ignored for another language
  const named = voiceById(option("voice-name", resolved.voiceName ?? ""));
  const namedHere = named && (named.locales as readonly string[]).includes(locale) ? named : undefined;
  if (useKokoro) {
    if (!kokCfg) throw new Error(`no Kokoro voice speaks ${locale}: use the Piper voice of the registry (config/voices.json, ADR 0120)`);
    const base = kokCfg;
    const baseSpeed = Number.isFinite(speedOption) && speedOption >= 0.6 && speedOption <= 1 ? speedOption : base.speed;
    // a chosen voice is for English only (the Hindi voice is not interchangeable with an English one) and must be one that was measured
    const picked = option("voice-name", resolved.voiceName ?? "");
    const kokoroVoice = locale === "en-IN" ? ((KOKORO_VOICES as readonly string[]).includes(picked) ? picked : base.voice) : namedHere?.engine === "kokoro" ? namedHere.id : base.voice;
    // development and review only: no voice is cleared (ADR 0117, 0120)
    if (!isAllowedForUse(kokoroVoice, "development")) throw new Error(`voice ${kokoroVoice} is not in the registry or is not allowed for development use`);
    // a sentence heard before is read from dist/sentence-audio instead of spoken again (ADR 0103); --no-sentence-cache turns it off, --fresh does not (it is about the job, not the voice)
    const cacheDir = join(REPO_ROOT, "dist", "sentence-audio");
    const synthFor = (pace?: StorySentencePace) =>
      withSentenceCache(kokoroSynthesizer(kokoroTools(REPO_ROOT), { voice: kokoroVoice, speed: speedFor(baseSpeed, pace) }), { dir: cacheDir, enabled: sentenceCacheEnabled(args) });
    // three instances for the ordinary pace (each serializes internally; each holds the model in memory, so VIDEO_VOICE_WORKERS=1 is for a machine short of memory); one for each marked pace the story uses
    const normal = Array.from({ length: VOICE_WORKERS }, () => synthFor());
    const marked = new Map<StorySentencePace, ReturnType<typeof synthFor>>();
    for (const j of jobs) if (j.pace && !marked.has(j.pace)) marked.set(j.pace, synthFor(j.pace));
    const all = [...normal, ...marked.values()];
    synthVoice = { id: normal[0]!.voice.id, status: normal[0]!.voice.status };
    try {
      const worker = async (idx: number): Promise<void> => {
        for (let k = next++; k < jobs.length; k = next++) {
          const j = jobs[k]!;
          const synth = j.pace ? marked.get(j.pace)! : normal[idx]!;
          const out = join(dir, j.file);
          await synth.synthesizeAsync!(sayText(j.text).text, out);
        }
      };
      await Promise.all(normal.map((_, idx) => worker(idx)));
      lap(`voice synthesised (sentence cache: ${all.reduce((n, s) => n + s.stats.hits, 0)} read, ${all.reduce((n, s) => n + s.stats.misses, 0)} spoken)`);
      trimSilence(ffmpegPath as string, jobs.map((j) => join(dir, j.file)));
      // a pause is silence added to this sentence's length, so the next sentence starts later
      lap("silence trimmed");
      for (const j of jobs) durations[j.si]![j.i] = wavInfo(readFileSync(join(dir, j.file))).durationMs + j.pauseMs + sayText(j.text).extraPauseMs;
    } finally {
      all.forEach((s) => s.dispose?.());
    }
  } else {
    // Piper: use lang-specific model for ne-NP / hi-IN; fall back to English Jenny for en-IN
    const piperT = piperTools(REPO_ROOT);
    const synth = (locale === "ne-NP" || locale === "hi-IN")
      ? piperLangSynthesizer(piperT.exe, piperLangModel(REPO_ROOT, locale, namedHere?.engine === "piper" ? namedHere.id : undefined))
      : piperSynthesizer(piperT);
    if (!isAllowedForUse(synth.voice.id, "development")) throw new Error(`voice ${synth.voice.id} is not in the registry or is not allowed for development use`);
    synthVoice = { id: synth.voice.id, status: synth.voice.status };
    const worker = async (): Promise<void> => {
      for (let k = next++; k < jobs.length; k = next++) {
        const j = jobs[k]!;
        const out = join(dir, j.file);
        const said = sayText(j.text);
        const spoken = said.text;
        if (synth.synthesizeAsync) await synth.synthesizeAsync(spoken, out);
        else synth.synthesize(spoken, out);
        durations[j.si]![j.i] = wavInfo(readFileSync(out)).durationMs + said.extraPauseMs;
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
    synth.dispose?.();
  }
  // two lines of text on top of each other, or a formula off the stage, are moved to a free place (ADR 0115); a story with no collision is untouched
  const timed = placeStory(story, durations);
  const { placed, notes: layoutNotes } = resolveLayout(timed);

  // the formulas, typeset once here with KaTeX (no script runs in the page for them)
  const katexRoot = join(REPO_ROOT, "packages", "components");
  const katex = createRequire(join(katexRoot, "package.json"))("katex") as { renderToString(s: string, o: object): string };
  const math: Record<string, string> = {};
  story.scenes.forEach((sc, si) =>
    sc.visuals.forEach((v, vi) => {
      if (v.kind !== "math") return;
      try {
        math[`${si}:${vi}`] = katex.renderToString(v.latex, { throwOnError: false, output: "html", trust: false, strict: "ignore", maxSize: 20, maxExpand: 200, displayMode: v.display === true });
      } catch {
        math[`${si}:${vi}`] = "";
      }
    }),
  );
  const cssPath = createRequire(join(katexRoot, "package.json")).resolve("katex/dist/katex.min.css");
  const runtime = readFileSync(join(REPO_ROOT, "scripts", "story-runtime.js"), "utf8");
  writeFileSync(pageFile, storyPageHtml(placed, theme, math, runtime, pathToFileURL(cssPath).href, { visualStyle, locale, chrome, captions, font, ...(hasObject3d(placed) ? { objectCore: readObjectCoreScript(REPO_ROOT) } : {}) }));
  if (sidecar) writeFileSync(join(dir, "captions.vtt"), toWebVtt(sentenceCaptionCues(placed)));
  const audio = jobs.map((j) => ({ wav: j.file, startMs: placed.scenes[j.si]!.sentences[j.i]!.startMs }));
  // soft checks on the story and on how it was timed: notes for the host, never a failure
  const qa = { story: storyQA(story), timing: placedQA(placed), ...(layoutNotes.length ? { layout: layoutNotes } : {}) };
  const timeline: Timeline = { totalMs: placed.totalMs, voice: { id: synthVoice.id, status: synthVoice.status }, placed, audio, dropped: clean.notes, qa };
  writeFileSync(timelineFile, JSON.stringify(timeline, null, 2) + "\n");
  lap("page, notes and timeline written");
  console.log(`voiced ${jobs.length} sentences in ${story.scenes.length} scenes, ${(placed.totalMs / 1000).toFixed(1)} s${clean.notes.length ? `; ${clean.notes.length} shape(s) dropped` : ""}${qa.timing.length ? `; ${qa.timing.length} timing note(s)` : ""}`);
}

/** The encoder of the fast profile (ADR 0121): JPEG frames come in through a pipe at a constant rate, a frame written `times` times is held that long; the voice is the file mixed before. */
function startPipedEncoder(fps: number, totalMs: number) {
  const enc = spawn(
    ffmpegPath as string,
    ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "pipe:0", "-i", "voice.wav", "-vf", `scale=${rs.width}:${rs.height}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", rs.preset, "-crf", String(rs.crf), "-tune", "animation", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-t", (totalMs / 1000).toFixed(3), "lesson.mp4"],
    { cwd: dir, stdio: ["pipe", "ignore", "pipe"] },
  );
  let err = "";
  enc.stderr.on("data", (d: Buffer) => (err += d.toString()));
  enc.stdin.on("error", () => undefined); // a failed encoder is reported by its exit code below
  const closed = new Promise<void>((res, rej) => enc.on("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg failed: ${err}`)))));
  closed.catch(() => undefined);
  const exited = new Promise<void>((r) => enc.once("close", () => r()));
  return {
    async write(buf: Buffer, times: number): Promise<void> {
      for (let k = 0; k < times; k++) if (!enc.stdin.write(buf)) await Promise.race([new Promise<void>((r) => enc.stdin.once("drain", () => r())), exited]);
    },
    async end(): Promise<void> {
      enc.stdin.end();
      await closed;
    },
    abort(): void {
      enc.kill();
    },
  };
}

async function render(): Promise<void> {
  lapAt = Date.now();
  if (!ffmpegPath || !existsSync(ffmpegPath)) throw new Error("ffmpeg is not installed: run pnpm install");
  const timeline = JSON.parse(readFileSync(timelineFile, "utf8")) as Timeline;
  const fps = Math.min(30, Math.max(6, Number(option("fps", "24"))));
  const ticks = frameTicks(timeline.placed, 1000 / fps, 500);
  const secs = (ms: number): string => (ms / 1000).toFixed(3);
  // the fast profile (ADR 0121) pipes frames to the encoder, so the voice is mixed first and the encoder is started before the first frame; the standard profile is unchanged below
  let piped: { write(buf: Buffer, times: number): Promise<void>; end(): Promise<void>; abort(): void } | undefined;
  if (rs.pipe) {
    mixVoice(ffmpegPath as string, dir, timeline.audio, timeline.totalMs);
    lap("voice finished");
    piped = startPipedEncoder(fps, timeline.totalMs);
  } else {
    rmSync(join(dir, "frames"), { recursive: true, force: true });
    mkdirSync(join(dir, "frames"), { recursive: true });
  }
  const repeats = pipeRepeats(ticks, fps, timeline.totalMs);
  // a story with a 3D region needs software WebGL and fewer pages (ADR 0122); every other story launches as it always did
  const launch = launchOptionsFor(timeline.placed);
  const browser = await chromium.launch(launch).catch(() => chromium.launch({ ...launch, channel: "msedge" })).catch(() => chromium.launch({ ...launch, channel: "chrome" }));
  try {
    // one context per worker: a page behind another in the same context is a background tab, and the browser does not draw those
    const pages = await Promise.all(
      Array.from({ length: renderPagesFor(timeline.placed, RENDER_PAGES) }, async () => {
        // the page is always laid out and drawn at 1920 by 1080; a smaller profile is scaled by the encoder (ADR 0121)
        const context = await browser.newContext({ viewport: { width: FRAME.width, height: FRAME.height }, deviceScaleFactor: rs.scale });
        const page = await context.newPage();
        try {
          await page.goto(pathToFileURL(pageFile).href, { timeout: readyMs });
          await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, undefined, { timeout: readyMs });
          await page.evaluate(async (dev: boolean) => {
            await document.fonts.ready;
            if (dev) {
              await document.fonts.load('400 24px "Noto Sans Devanagari"');
              await document.fonts.load('600 24px "Noto Sans Devanagari"');
            }
          }, isDevanagari);
        } catch (e) {
          // a page that is not ready in time is nearly always a machine short of memory: say so, and say what to do (ADR 0121)
          if (e instanceof Error && e.name === "TimeoutError") throw new Error(pageReadyMessage(readyMs));
          throw e;
        }
        return page;
      }),
    );
    lap("browser and pages ready");
    let next = 0;
    let done = 0;
    // piped frames are written in order: a frame waits for the ones before it (at most one per page is ever waiting)
    const waiting = new Map<number, Buffer>();
    let written = 0;
    const flush = async (): Promise<void> => {
      for (let b = waiting.get(written); b !== undefined; b = waiting.get(written)) {
        waiting.delete(written);
        await piped!.write(b, repeats[written]!);
        written++;
      }
    };
    await Promise.all(
      pages.map(async (page) => {
        for (let i = next++; i < ticks.length; i = next++) {
          // a frame is a pure function of its time, so one that stalls (a busy machine can make a screenshot time out) is simply drawn again, a few times, before the job fails
          for (let attempt = 1; ; attempt++) {
            try {
              await page.evaluate((t) => (window as unknown as { __draw(t: number): void }).__draw(t), ticks[i]!.t);
              if (piped) {
                waiting.set(i, repeats[i] === 0 ? Buffer.alloc(0) : await page.screenshot({ type: "jpeg", quality: rs.jpegQuality, timeout: 60_000 }));
                await flush();
              } else await page.screenshot({ path: join(dir, "frames", `f${String(i).padStart(5, "0")}.jpg`), type: "jpeg", quality: 95, timeout: 60_000 });
              break;
            } catch (e) {
              if (attempt >= FRAME_ATTEMPTS) throw e;
            }
          }
          if (++done % 200 === 0) console.log(`  ${Math.round((100 * done) / ticks.length)}%`);
        }
      }),
    );
    lap(`${ticks.length} frames drawn`);
  } catch (e) {
    piped?.abort();
    throw e;
  } finally {
    await browser.close();
  }
  if (piped) {
    await piped.end();
    lap("video encoded (piped)");
    return;
  }
  // the voice: each sentence at its start, mixed and set to the speech loudness (scripts/voice-finish.ts)
  mixVoice(ffmpegPath as string, dir, timeline.audio, timeline.totalMs);
  lap("voice finished");
  const list = ticks.map((tk, i) => `file 'frames/f${String(i).padStart(5, "0")}.jpg'\nduration ${secs(Math.max(30, tk.hold))}`);
  list.push(`file 'frames/f${String(ticks.length - 1).padStart(5, "0")}.jpg'`);
  writeFileSync(join(dir, "frames.txt"), list.join("\n") + "\n");
  await new Promise<void>((res, rej) => {
    const enc = spawn(
      ffmpegPath as string,
      ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", "frames.txt", "-i", "voice.wav", "-vf", `fps=${fps},scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-tune", "animation", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-t", secs(timeline.totalMs), "lesson.mp4"],
      { cwd: dir, stdio: ["ignore", "ignore", "pipe"] },
    );
    let err = "";
    enc.stderr.on("data", (d: Buffer) => (err += d.toString()));
    enc.on("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg failed: ${err}`))));
  });
  lap("video encoded");
  rmSync(join(dir, "frames"), { recursive: true, force: true });
}

(stage === "build" ? build() : render()).then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
