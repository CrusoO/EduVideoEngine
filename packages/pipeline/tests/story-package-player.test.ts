import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkPackage } from "../index";
import { drawAt, launchBrowser } from "./browser-page";
import { buildPackage, openRenderPage } from "./story-package-helper";

// E3: the package plays in a browser with no server, draws the frame the video render draws, fetches nothing but its own files, and its clock, seek bar and events work.
const old = JSON.parse(readFileSync(resolve(__dirname, "video-rules/old-story.json"), "utf8")) as { scenes: Array<{ sentences: string[] }> };
const SHORT = { title: "A short story", scenes: [{ heading: "One", sentences: ["First.", "Second."], visuals: [{ id: "c", kind: "circle", cx: 50, cy: 20, r: 6, fill: "blue", color: "blue", in: { s: 0, off: 0 } }] }] };

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
}, 180_000);
afterAll(async () => {
  await browser?.close();
}, 60_000);

const frameShot = (page: Page): Promise<Buffer> => page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1920, height: 1080 }, timeout: 60_000 });
type P = { StoryPlayer: { play(): void; pause(): void; seek(ms: number): void; getTimeMs(): number; getTotalMs(): number; isPlaying(): boolean; on(n: string, f: (e: { event: string; timeMs: number }) => void): void; destroy(): void } };

async function openPackage(dir: string, search = ""): Promise<{ page: Page; requests: string[] }> {
  // a viewport of 1920 by 1136: the frame is 1920 by 1080 and the bar is 56, so the frame is shown at its own size and its pixels can be compared with the render's
  const page = await browser.newPage({ viewport: { width: 1920, height: 1136 } });
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(pathToFileURL(resolve(dir, "index.html")).href + search);
  await page.waitForFunction(() => typeof (window as unknown as Partial<P>).StoryPlayer === "object");
  await page.evaluate(() => document.fonts.ready.then(() => undefined)); // as the render does before it draws a frame
  // events are read through the player's own API (a page that is not inside a frame posts to no one)
  await page.evaluate(() => {
    const w = window as unknown as P & { __events: string[] };
    w.__events = [];
    for (const n of ["play", "pause", "seek", "ended", "interrupted", "audio_unavailable"]) w.StoryPlayer.on(n, (e) => w.__events.push(e.event));
  });
  return { page, requests };
}

describe("the story package in a browser (E3)", () => {
  it("passes the package check and draws the same frame as the video render at the same time", async () => {
    const pkg = buildPackage(old, [2000, 1500]);
    expect(checkPackage(pkg.manifest, new Map([...pkg.files, ["manifest.json", Buffer.from("{}")]]))).toEqual([]);
    const { page } = await openPackage(pkg.dir);
    const render = await openRenderPage(browser, old, [2000, 1500]);
    // the render's page against the package at the same times: every scene, ten times across the story
    const times = [0, 700, 1500, 3400, 3600, 5200, 7100, 9000, 10500, pkg.totalMs];
    for (const t of times) {
      await drawAt(render, t);
      const want = await frameShot(render);
      await page.evaluate((x) => (window as unknown as P).StoryPlayer.seek(x), t);
      expect(Buffer.compare(await frameShot(page), want), `time ${t}`).toBe(0);
    }
    await page.close();
    await render.close();
  }, 240_000);

  it("fetches nothing outside the package folder, and nothing over the network", async () => {
    const pkg = buildPackage(old, [2000, 1500]);
    const { page, requests } = await openPackage(pkg.dir);
    await page.evaluate(() => (window as unknown as P).StoryPlayer.seek(1000));
    await page.waitForTimeout(300);
    const base = pathToFileURL(pkg.dir).href.toLowerCase();
    for (const url of requests) expect(url.startsWith("data:") || url.toLowerCase().startsWith(base), url).toBe(true);
    expect(requests.some((u) => /^https?:/i.test(u))).toBe(false);
    await page.close();
  }, 120_000);

  it("plays on a click: the clock runs, a pause holds it, a seek moves it, and the end is announced", async () => {
    const pkg = buildPackage(SHORT, [900, 900]);
    const { page } = await openPackage(pkg.dir);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTotalMs())).toBe(pkg.totalMs);
    expect(await page.locator("#sp-play").getAttribute("aria-label")).toBe("Play");
    await page.click("#sp-play");
    expect(await page.locator("#sp-play").getAttribute("aria-label")).toBe("Pause");
    await page.waitForTimeout(500);
    const running = await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs());
    expect(running).toBeGreaterThan(100);
    await page.click("#sp-play");
    const held = await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs());
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(held);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isPlaying())).toBe(false);
    await page.evaluate(() => (window as unknown as P).StoryPlayer.seek(99_999)); // past the end: held at the end
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(pkg.totalMs);
    await page.click("#sp-play"); // from the end it plays again from the start
    await page.waitForFunction(() => !(window as unknown as P).StoryPlayer.isPlaying(), undefined, { timeout: 8000 });
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(pkg.totalMs);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as unknown as { __events: string[] }).__events)).toEqual(expect.arrayContaining(["play", "pause", "seek", "ended"]));
    await page.close();
  }, 120_000);

  it("opens at a time given in the address, and the keys play and move", async () => {
    const pkg = buildPackage(old, [2000, 1500]);
    const { page } = await openPackage(pkg.dir, "?t=2500");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(2500);
    await page.keyboard.press("ArrowRight");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(7500);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(0);
    await page.keyboard.press(" ");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isPlaying())).toBe(true);
    await page.keyboard.press(" ");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isPlaying())).toBe(false);
    await page.close();
  }, 120_000);

  it("keeps animating, silently, when the voice cannot play, and says so", async () => {
    const pkg = buildPackage(SHORT, [900, 900]);
    // a browser that can play neither format
    const page = await browser.newPage({ viewport: { width: 1920, height: 1136 } });
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.canPlayType = () => "";
    });
    await page.goto(pathToFileURL(resolve(pkg.dir, "index.html")).href);
    await page.waitForFunction(() => typeof (window as unknown as Partial<P>).StoryPlayer === "object");
    await page.evaluate(() => {
      const w = window as unknown as P & { __events: string[] };
      w.__events = [];
      for (const n of ["audio_unavailable", "play", "ended"]) w.StoryPlayer.on(n, (e) => w.__events.push(e.event));
    });
    expect(await page.evaluate(() => (window as unknown as { StoryPlayer: { hasVoice(): boolean } }).StoryPlayer.hasVoice())).toBe(false);
    await page.click("#sp-play");
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBeGreaterThan(100);
    await page.waitForFunction(() => !(window as unknown as P).StoryPlayer.isPlaying(), undefined, { timeout: 8000 });
    expect(await page.evaluate(() => (window as unknown as { __events: string[] }).__events)).toEqual(["audio_unavailable", "play", "ended"]);
    await page.close();
  }, 120_000);

  it("a destroyed player ignores further calls", async () => {
    const pkg = buildPackage(SHORT, [900, 900]);
    const { page } = await openPackage(pkg.dir);
    await page.evaluate(() => {
      const p = (window as unknown as P).StoryPlayer;
      p.destroy();
      p.play();
      p.seek(500);
    });
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isPlaying())).toBe(false);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.getTimeMs())).toBe(0);
    await page.close();
  }, 60_000);
});
