/**
 * Builds the story package (ADR 0127) from a finished story job: pnpm story:package <job folder> [--out <folder>]
 * Reads <job>/story/page.html, timeline.json and the voice clips (made by scripts/story-video.ts --stage build), mixes the voice, encodes it as Opus and AAC,
 * copies the fonts and styles the page names, puts the player in the page, writes manifest.json and checks the result. No server, no model, no network.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ffmpegPath from "ffmpeg-static";
import { LessonRequest, buildManifest, checkPackage, injectPlayer, rewriteForPackage, slimKatexCss } from "../packages/pipeline";
import { mixVoice } from "./voice-finish";

const args = process.argv.slice(2);
const jobDir = resolve(args.find((a) => !a.startsWith("--")) ?? "");
const outAt = args.indexOf("--out");
const out = resolve(outAt >= 0 && args[outAt + 1] ? args[outAt + 1]! : join(jobDir, "story-package"));
const dir = join(jobDir, "story");
const REPO_ROOT = resolve(__dirname, "..");
if (!jobDir || !existsSync(join(dir, "page.html")) || !existsSync(join(dir, "timeline.json"))) {
  console.error("usage: story-package.ts <job folder> [--out <folder>]   (the job must have run its build stage: story/page.html and story/timeline.json)");
  process.exit(2);
}
if (!ffmpegPath || !existsSync(ffmpegPath)) {
  console.error("ffmpeg is not installed: run pnpm install");
  process.exit(2);
}
const ffmpeg = ffmpegPath as string;
const timeline = JSON.parse(readFileSync(join(dir, "timeline.json"), "utf8")) as { totalMs: number; voice: { id: string; status: string }; audio: Array<{ wav: string; startMs: number }> };
const request = LessonRequest.parse(JSON.parse(readFileSync(join(jobDir, "request.json"), "utf8")));
const locale = request.options.locale ?? "en-IN";

// the voice, mixed as the video's voice is (one loudness), then two small files
mixVoice(ffmpeg, dir, timeline.audio, timeline.totalMs);
const encode = (name: string, extra: string[]): Buffer => {
  const r = spawnSync(ffmpeg, ["-y", "-loglevel", "error", "-i", "voice.wav", "-ac", "1", ...extra, name], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg could not make ${name}: ${r.stderr}`);
  return readFileSync(join(dir, name));
};
const opus = encode("voice.opus", ["-c:a", "libopus", "-b:a", "24k", "-application", "voip", "-vbr", "on"]);
const m4a = encode("voice.m4a", ["-c:a", "aac", "-b:a", "40k", "-movflags", "+faststart"]);
rmSync(join(dir, "voice.opus"), { force: true });
rmSync(join(dir, "voice.m4a"), { force: true });

const files = new Map<string, Uint8Array>();
const shell = readFileSync(resolve(REPO_ROOT, "scripts", "story-player.js"), "utf8");
const credit = `Voice: synthetic (${timeline.voice.id}, ${timeline.voice.status})`;
const page = rewriteForPackage(readFileSync(join(dir, "page.html"), "utf8"));
files.set("index.html", Buffer.from(injectPlayer(page.html, shell, credit), "utf8"));
for (const a of page.assets) {
  if (a.to === "katex/katex.min.css") {
    const slim = slimKatexCss(readFileSync(a.from, "utf8"));
    files.set(a.to, Buffer.from(slim.css, "utf8"));
    for (const f of slim.fonts) files.set(`katex/fonts/${f}`, readFileSync(join(dirname(a.from), "fonts", f)));
  } else files.set(a.to, readFileSync(a.from));
}
files.set("voice.opus", opus);
files.set("voice.m4a", m4a);
const manifest = buildManifest(files, { contract: "0.7", locale, totalMs: timeline.totalMs, voice: { ...timeline.voice, credit } });
const problems = checkPackage(manifest, new Map([...files, ["manifest.json", Buffer.from(JSON.stringify(manifest))]]));

rmSync(out, { recursive: true, force: true });
for (const [path, bytes] of files) {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  writeFileSync(join(out, path), bytes);
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`story package: ${manifest.files.length} files, ${manifest.downloadBytes} bytes to download (budget ${manifest.budgetBytes}), ${(timeline.totalMs / 1000).toFixed(1)} s`);
if (problems.length > 0) {
  for (const p of problems) console.error(`  ${p.code}: ${p.message}`);
  process.exit(1);
}
console.log(`written to ${out}`);
