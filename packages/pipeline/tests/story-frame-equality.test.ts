import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeStory, sanitizeStory, storyPageHtml } from "../index";
import { drawAt, launchBrowser, runtime } from "./browser-page";

// E2 of the engine lesson program: a frame of a story is a function of its time alone. The renderer (scripts/story-video.ts) draws a time with window.__draw(T) and takes a screenshot; a player on a
// device will do the same with a clock. For the player to show what the video shows, the frame at T must not depend on what was drawn before it, on the order of the times, or on a fresh page.
// This is tested in the browser the render uses, on three stories, ten times each, by comparing the screenshots byte for byte.
const SENTENCE_MS = [2000, 1500];
const old = JSON.parse(readFileSync(resolve(__dirname, "video-rules/old-story.json"), "utf8")) as { scenes: unknown[] };
const SHAPES = [
  { kind: "circle", cx: 50, cy: 20, r: 8 },
  { kind: "rect", x: 40, y: 10, w: 20, h: 20 },
  { kind: "polygon", points: [[40, 10], [60, 10], [50, 30]] },
  { kind: "path", d: "M 40,30 C 40,10 60,10 60,30 Z" },
];
const STORIES: Array<{ name: string; story: unknown }> = [
  { name: "the seesaw story (shapes, an arrow, a formula)", story: old },
  {
    name: "four shapes that flood in",
    story: { title: "A title", scenes: [{ heading: "h", sentences: ["One.", "Two."], visuals: SHAPES.map((s, i) => ({ ...s, id: `s${i}`, fill: "green", fillOpacity: 0.8, how: "flood", in: { s: 0, off: 0 } })) }] },
  },
  {
    name: "shapes that move on a cue, with a label",
    story: {
      title: "A moving thing",
      scenes: [
        { heading: "Slide", sentences: ["A ball rolls across.", "It stops at the wall."], visuals: [{ id: "b", kind: "circle", cx: 20, cy: 20, r: 4, fill: "blue", color: "blue", label: "ball", in: { s: 0, off: 0 } }, { id: "w", kind: "rect", x: 80, y: 10, w: 2, h: 20, fill: "soft", color: "ink", in: { s: 0, off: 200 } }] },
        { heading: "Again", sentences: ["Now it rolls back.", "Slowly."], visuals: [{ id: "a", kind: "arrow", x1: 70, y1: 20, x2: 30, y2: 20, color: "red", label: "back", in: { s: 0, off: 0 } }] },
      ],
    },
  },
];

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
}, 180_000);
afterAll(async () => {
  await browser?.close();
}, 60_000);

// opens a whole story (every scene) as the render does: a file page, sentences of fixed length
async function openStory(b: Browser, raw: unknown): Promise<{ page: Page; totalMs: number }> {
  const story = sanitizeStory(raw).story!;
  const placed = placeStory(story, story.scenes.map((sc) => sc.sentences.map((_, i) => SENTENCE_MS[i % SENTENCE_MS.length]!)));
  const page = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const file = join(mkdtempSync(join(tmpdir(), "eve-frame-")), "page.html");
  writeFileSync(file, storyPageHtml(placed, "whiteboard", {}, runtime, "x"));
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.evaluate(() => document.fonts.ready.then(() => undefined)); // as the render does before it draws a frame
  return { page, totalMs: placed.totalMs };
}
const shot = (page: Page): Promise<Buffer> => page.screenshot({ type: "png", timeout: 60_000 });
// ten times across the story: the very start, the very end, and eight between (an off-grid fraction so the times fall inside sentences, on cues and between them)
const sample = (total: number): number[] => [0, ...Array.from({ length: 8 }, (_, i) => Math.round(((i + 1) / 9.3) * total)), total];

describe("a story frame depends on its time alone (E2)", () => {
  for (const { name, story } of STORIES) {
    it(`${name}: the same ten times give the same pixels in any order, and on a fresh page`, async () => {
      const a = await openStory(browser, story);
      const times = sample(a.totalMs);
      expect(new Set(times).size).toBe(times.length);

      // the render's order: ascending
      const asc: Buffer[] = [];
      for (const t of times) {
        await drawAt(a.page, t);
        asc.push(await shot(a.page));
      }
      // a distinct picture at the start and the end, so that "equal" means something
      expect(Buffer.compare(asc[0]!, asc[asc.length - 1]!)).not.toBe(0);

      // a player that seeks: the reverse order, each time first drawing a far-away time so the page holds another frame
      for (let i = times.length - 1; i >= 0; i--) {
        await drawAt(a.page, times[(i + 5) % times.length]!);
        await drawAt(a.page, times[i]!);
        expect(Buffer.compare(await shot(a.page), asc[i]!), `${name}: time ${times[i]} after a seek`).toBe(0);
      }
      // drawing the same time twice in a row changes nothing
      await drawAt(a.page, times[4]!);
      await drawAt(a.page, times[4]!);
      expect(Buffer.compare(await shot(a.page), asc[4]!)).toBe(0);
      await a.page.close();

      // a fresh page (a device that has just opened the story) shows the same frame at the same time
      const b = await openStory(browser, story);
      for (const i of [7, 2, 9, 0, 5]) {
        await drawAt(b.page, times[i]!);
        expect(Buffer.compare(await shot(b.page), asc[i]!), `${name}: time ${times[i]} on a fresh page`).toBe(0);
      }
      await b.page.close();
    }, 240_000);
  }

  it("rejects a page whose frame depends on history (a corrupted runtime)", async () => {
    // the corruption: a page that keeps a counter and draws it. The check above must tell it from a pure page.
    const a = await openStory(browser, STORIES[0]!.story);
    await a.page.evaluate(() => {
      const w = window as unknown as { __draw(t: number): void };
      const real = w.__draw;
      let calls = 0;
      w.__draw = (t: number) => {
        real(t);
        let bar = document.getElementById("history-bar");
        if (!bar) {
          bar = document.createElement("div");
          bar.id = "history-bar";
          bar.style.cssText = "position:fixed;left:0;top:0;height:40px;z-index:99999;background:#d00";
          document.body.appendChild(bar);
        }
        bar.style.width = `${40 * ++calls}px`; // grows with every draw, so the same time draws a different frame
      };
    });
    await drawAt(a.page, 3000);
    const first = await shot(a.page);
    await drawAt(a.page, 3000);
    expect(Buffer.compare(await shot(a.page), first)).not.toBe(0);
    await a.page.close();
  }, 120_000);
});
