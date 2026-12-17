import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import ffmpegPath from "ffmpeg-static";
import { buildManifest, injectPlayer, placeStory, rewriteForPackage, sanitizeStory, storyPageHtml, type PackageManifest } from "../index";
import { runtime } from "./browser-page";

export const shell = readFileSync(resolve(__dirname, "../../../scripts/story-player.js"), "utf8");

/** Silence of the given length as the two voice files of a package (made with the ffmpeg the engine ships). */
export function silentVoice(totalMs: number): { opus: Buffer; m4a: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), "eve-voice-"));
  const make = (name: string, codec: string[]): Buffer => {
    const r = spawnSync(ffmpegPath as string, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", String(totalMs / 1000), ...codec, name], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return readFileSync(join(dir, name));
  };
  return { opus: make("voice.opus", ["-c:a", "libopus", "-b:a", "24k"]), m4a: make("voice.m4a", ["-c:a", "aac", "-b:a", "40k"]) };
}

/** A package on disk for a story, built the way scripts/story-package.ts builds one (without a job): returns its folder, its files and its manifest. */
export function buildPackage(raw: unknown, sentenceMs: number[]): { dir: string; files: Map<string, Uint8Array>; manifest: PackageManifest; totalMs: number; pageHtml: string } {
  const story = sanitizeStory(raw).story!;
  const placed = placeStory(story, story.scenes.map((sc) => sc.sentences.map((_, i) => sentenceMs[i % sentenceMs.length]!)));
  const pageHtml = storyPageHtml(placed, "whiteboard", {}, runtime, "x");
  const page = rewriteForPackage(pageHtml);
  const files = new Map<string, Uint8Array>();
  files.set("index.html", Buffer.from(injectPlayer(page.html, shell, "Voice: synthetic (test)"), "utf8"));
  for (const a of page.assets) files.set(a.to, readFileSync(a.from));
  const v = silentVoice(placed.totalMs);
  files.set("voice.opus", v.opus);
  files.set("voice.m4a", v.m4a);
  const manifest = buildManifest(files, { contract: "0.7", locale: "en-IN", totalMs: placed.totalMs, voice: { id: "test", status: "development", credit: "Voice: synthetic (test)" } });
  const dir = mkdtempSync(join(tmpdir(), "eve-package-"));
  for (const [path, bytes] of files) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  expectExists(join(dir, "index.html"));
  return { dir, files, manifest, totalMs: placed.totalMs, pageHtml };
}
function expectExists(p: string): void {
  if (!existsSync(p)) throw new Error(`${p} was not written`);
}

/** The page the video render opens, for every scene of a story, at 1920 by 1080 (the render's own page, not a package). */
export async function openRenderPage(browser: Browser, raw: unknown, sentenceMs: number[]): Promise<Page> {
  const story = sanitizeStory(raw).story!;
  const placed = placeStory(story, story.scenes.map((sc) => sc.sentences.map((_, i) => sentenceMs[i % sentenceMs.length]!)));
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const dir = mkdtempSync(join(tmpdir(), "eve-render-"));
  writeFileSync(join(dir, "page.html"), storyPageHtml(placed, "whiteboard", {}, runtime, "x"));
  await page.goto(pathToFileURL(join(dir, "page.html")).href);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.evaluate(() => document.fonts.ready.then(() => undefined)); // as the render does before it draws a frame
  return page;
}
