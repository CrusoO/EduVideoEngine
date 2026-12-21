import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { resolve } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPack, checkPack, type PackManifest } from "../index";
import { launchBrowser } from "./browser-page";
import { buildPackage } from "./story-package-helper";

// ADR 0135: a pack entry plays inside a frame on another origin, the way a host's Video tab would embed it. A real story package (a built page, its fonts, a silent voice) goes through
// buildPack and checkPack, is served from one local port, and is framed by a page served from another port.
const old = JSON.parse(readFileSync(resolve(__dirname, "video-rules/old-story.json"), "utf8")) as { scenes: Array<{ sentences: string[] }> };
const MIME: Record<string, string> = { ".html": "text/html", ".woff2": "font/woff2", ".opus": "audio/ogg", ".m4a": "audio/mp4", ".json": "application/json", ".css": "text/css" };

let browser: Browser;
let packServer: Server;
let hostServer: Server;
let packOrigin = "";
let hostOrigin = "";
let manifest: PackManifest;
let entryPath = "";

const listen = (s: Server): Promise<string> => new Promise((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

beforeAll(async () => {
  const pkg = buildPackage(old, [2000, 1500]);
  const files = new Map(pkg.files);
  files.set("manifest.json", Buffer.from(JSON.stringify(pkg.manifest)));
  const pack = buildPack([{ id: "ohm-law", title: "Test story", curriculum: { board: "CBSE", grade: 10, subject: "physics" }, topics: ["electricity"], files, content: { checkedByPerson: false, approvedBy: null } }]);
  const all = new Map([...pack.files, ["manifest.json", Buffer.from(JSON.stringify(pack.manifest))]]);
  expect(checkPack(pack.manifest, all)).toEqual([]);
  manifest = pack.manifest;
  entryPath = manifest.entries[0]!.path;
  packServer = createServer((q, res) => {
    const f = decodeURIComponent((q.url ?? "/").split("?")[0]!).slice(1);
    const b = pack.files.get(f);
    if (!b) {
      res.statusCode = 404;
      return res.end("no");
    }
    res.setHeader("content-type", MIME[f.slice(f.lastIndexOf("."))] ?? "application/octet-stream");
    res.end(Buffer.from(b));
  });
  packOrigin = await listen(packServer);
  hostServer = createServer((q, res) => {
    const sandbox = new URL(q.url ?? "/", "http://x").searchParams.get("sandbox");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><iframe id="f" src="${packOrigin}/${entryPath}" style="width:960px;height:560px;border:0"${sandbox === null ? "" : ` sandbox="${sandbox}"`}></iframe><script>window.ev=[];addEventListener("message",function(e){if(e.data&&e.data.source==="eve-story-player")window.ev.push({event:e.data.event,timeMs:e.data.timeMs,origin:e.origin})})</script>`);
  });
  hostOrigin = await listen(hostServer);
  browser = await launchBrowser();
}, 180_000);
afterAll(async () => {
  await browser?.close();
  packServer?.close();
  hostServer?.close();
}, 60_000);

async function embed(sandbox: string | null): Promise<{ page: Page; ev: () => Promise<Array<{ event: string; timeMs: number; origin: string }>>; failed: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1000, height: 620 } });
  const failed: string[] = [];
  page.on("requestfailed", (r) => failed.push(r.url()));
  await page.goto(`${hostOrigin}/host${sandbox === null ? "" : `?sandbox=${encodeURIComponent(sandbox)}`}`);
  const frame = page.frameLocator("#f");
  await frame.locator("#sp-play").waitFor({ timeout: 30_000 });
  return { page, ev: () => page.evaluate(() => (window as unknown as { ev: Array<{ event: string; timeMs: number; origin: string }> }).ev), failed };
}
/** The player's own state, read inside the frame. */
const playerState = (page: Page): Promise<{ playing: boolean; t: number; total: number }> =>
  page
    .frames()
    .find((x) => x.url().startsWith(packOrigin))!
    .evaluate(() => {
      const p = (window as unknown as { StoryPlayer: { isPlaying(): boolean; getTimeMs(): number; getTotalMs(): number } }).StoryPlayer;
      return { playing: p.isPlaying(), t: p.getTimeMs(), total: p.getTotalMs() };
    });

describe("a pack entry in a frame on another origin (ADR 0135)", () => {
  it("is another origin than the host", () => {
    expect(packOrigin).not.toBe(hostOrigin);
    expect(manifest.entries[0]!.path).toBe("stories/ohm-law/index.html");
  });

  for (const sandbox of [null, "allow-scripts allow-same-origin"]) {
    it(`plays when the frame is ${sandbox === null ? "plain" : `sandbox="${sandbox}"`}: ready and play reach the host with the pack's own origin, and the clock runs`, async () => {
      const { page, ev, failed } = await embed(sandbox);
      await page.frameLocator("#f").locator("#sp-play").click();
      await page.waitForFunction(() => (window as unknown as { ev: unknown[] }).ev.length >= 2);
      await page.waitForTimeout(1200);
      const events = await ev();
      expect(events.map((e) => e.event)).toEqual(expect.arrayContaining(["ready", "play"]));
      for (const e of events) expect(e.origin).toBe(packOrigin);
      const state = await playerState(page);
      expect(state.playing).toBe(true);
      expect(state.t).toBeGreaterThan(500);
      expect(state.total).toBe(manifest.entries[0]!.totalMs);
      // nothing the pack names fails to load. Two requests are not the pack's: the browser's own /favicon.ico, and "x", the stand-in stylesheet name the shared test helper gives the page
      // (a real job names katex.min.css, or no stylesheet when the story has no formula)
      expect(failed.filter((u) => !u.endsWith("/favicon.ico") && !u.endsWith("/stories/ohm-law/x"))).toEqual([]);
      await page.close();
    }, 90_000);
  }

  it('is not supported with sandbox="allow-scripts" alone: the frame has no origin, so the browser blocks the fonts and the host sees the origin "null"', async () => {
    const { page, ev, failed } = await embed("allow-scripts");
    await page.frameLocator("#f").locator("#sp-play").click();
    await page.waitForFunction(() => (window as unknown as { ev: unknown[] }).ev.length >= 2);
    const events = await ev();
    expect(new Set(events.map((e) => e.origin))).toEqual(new Set(["null"]));
    expect(failed.some((u) => u.endsWith(".woff2"))).toBe(true);
    await page.close();
  }, 90_000);
});
