import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drawAt, launchBrowser } from "./browser-page";
import { buildPackage, openRenderPage } from "./story-package-helper";

// ADR 0132: the player's still pictures (reduced motion), its portrait layout and its measure mode. Every picture is still window.__draw(T) of the render's page.
const old = JSON.parse(readFileSync(resolve(__dirname, "video-rules/old-story.json"), "utf8")) as { scenes: Array<{ sentences: string[] }> };
const SENT = [2000, 1500];

type Story = { scenes: Array<{ endMs: number; sentences: Array<{ startMs: number; text: string }> }> };
type P = {
  __STORY: Story;
  StoryPlayer: { play(): void; pause(): void; seek(ms: number): void; isStill(): boolean; setStill(on: boolean): void; getStats(): Record<string, unknown>; on(n: string, f: (e: { event: string }) => void): void };
};

let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
}, 180_000);
afterAll(async () => {
  await browser?.close();
}, 60_000);

const frameShot = (page: Page): Promise<Buffer> => page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1920, height: 1080 }, timeout: 60_000 });

async function open(dir: string, search = "", ctx: BrowserContextOptions = { viewport: { width: 1920, height: 1136 } }): Promise<Page> {
  const context = await browser.newContext(ctx);
  const page = await context.newPage();
  await page.goto(pathToFileURL(resolve(dir, "index.html")).href + search);
  await page.waitForFunction(() => typeof (window as unknown as Partial<P>).StoryPlayer === "object");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page;
}
const close = async (page: Page): Promise<void> => {
  await page.context().close();
};

/** Every sentence with the time it is shown until, worked out in the test from the story the page carries (not from the player's own code). */
async function sentenceSpans(page: Page): Promise<Array<{ start: number; end: number; text: string }>> {
  const story = await page.evaluate(() => (window as unknown as P).__STORY);
  return story.scenes.flatMap((sc) => sc.sentences.map((s, i) => ({ start: s.startMs, end: i + 1 < sc.sentences.length ? sc.sentences[i + 1]!.startMs : sc.endMs, text: s.text })));
}
const seek = (page: Page, t: number): Promise<void> => page.evaluate((x) => (window as unknown as P).StoryPlayer.seek(x), t);

describe("still pictures (ADR 0132)", () => {
  it("with reduced motion asked for, each sentence shows the render's frame at the end of that sentence, and nothing moves within it", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "", { viewport: { width: 1920, height: 1136 }, reducedMotion: "reduce" });
    const render = await openRenderPage(browser, old, SENT);
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isStill())).toBe(true);
    expect(await page.locator("#sp-still").getAttribute("aria-pressed")).toBe("true");
    const spans = await sentenceSpans(page);
    expect(spans.length).toBeGreaterThan(3);
    for (const sp of spans.slice(0, 4)) {
      await drawAt(render, sp.end - 1);
      const want = await frameShot(render);
      for (const t of [sp.start, Math.round((sp.start + sp.end) / 2), sp.end - 1]) {
        await seek(page, t);
        expect(Buffer.compare(await frameShot(page), want), `sentence at ${sp.start}, time ${t}`).toBe(0);
      }
    }
    await close(page);
    await render.close();
  }, 240_000);

  it("the test above can fail: with motion on, two times within one sentence give different frames", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "?motion=full", { viewport: { width: 1920, height: 1136 }, reducedMotion: "reduce" });
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isStill())).toBe(false); // the address wins over the device setting
    const spans = await sentenceSpans(page);
    let differs = false;
    for (const sp of spans) {
      await seek(page, sp.start);
      const a = await frameShot(page);
      await seek(page, sp.end - 1);
      if (Buffer.compare(a, await frameShot(page)) !== 0) differs = true;
    }
    expect(differs).toBe(true);
    await close(page);
  }, 240_000);

  it("?motion=still, the button and setStill turn it on and off, and say so", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "?motion=still");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isStill())).toBe(true);
    await page.evaluate(() => {
      const w = window as unknown as P & { __n: number };
      w.__n = 0;
      w.StoryPlayer.on("still", () => w.__n++);
    });
    await page.click("#sp-still");
    expect(await page.evaluate(() => (window as unknown as P).StoryPlayer.isStill())).toBe(false);
    expect(await page.locator("#sp-still").getAttribute("aria-pressed")).toBe("false");
    await page.evaluate(() => (window as unknown as P).StoryPlayer.setStill(true));
    expect(await page.locator("#sp-still").getAttribute("aria-pressed")).toBe("true");
    expect(await page.evaluate(() => (window as unknown as { __n: number }).__n)).toBe(2);
    await close(page);
    // no setting and no address: the picture moves
    const plain = await open(pkg.dir);
    expect(await plain.evaluate(() => (window as unknown as P).StoryPlayer.isStill())).toBe(false);
    await close(plain);
  }, 120_000);
});

describe("portrait (ADR 0132)", () => {
  it("held upright, the frame sits at the top and the sentence being said is shown below it in large type", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "", { viewport: { width: 390, height: 844 } });
    const spans = await sentenceSpans(page);
    const cap = page.locator("#sp-caption");
    expect(await cap.isVisible()).toBe(true);
    const frameBox = (await page.locator("#frame").boundingBox())!;
    expect(Math.round(frameBox.y)).toBe(0);
    expect(Math.round(frameBox.width)).toBe(390);
    const capBox = (await cap.boundingBox())!;
    expect(Math.abs(capBox.y - Math.round((1080 * 390) / 1920))).toBeLessThanOrEqual(1);
    expect(Number.parseFloat(await cap.evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(20);
    for (const sp of spans.slice(0, 3)) {
      await seek(page, sp.start + 10);
      expect(await page.locator("#sp-cap-text").textContent()).toBe(sp.text);
    }
    // the synthetic-voice credit stays on screen (below the sentence), and every control of the bar fits the width of the phone
    expect(await page.locator("#sp-cap-credit").isVisible()).toBe(true);
    expect(await page.locator("#sp-cap-credit").textContent()).toBe("Voice: synthetic (test)");
    for (const id of ["#sp-play", "#sp-seek", "#sp-time", "#sp-still"]) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.x + box.width, id).toBeLessThanOrEqual(390);
    }
    await close(page);
  }, 120_000);

  it("on a phone (a mobile profile) the page is laid out at the width of the screen, so the bar is at the bottom and the frame fills the width", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "?measure=1", { viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
    expect(await page.evaluate(() => window.innerWidth)).toBe(393);
    const bar = (await page.locator("#sp-bar").boundingBox())!;
    expect(Math.round(bar.y + bar.height)).toBe(851);
    const frameBox = (await page.locator("#frame").boundingBox())!;
    expect(Math.round(frameBox.width)).toBe(393);
    for (const id of ["#sp-play", "#sp-seek", "#sp-time", "#sp-still"]) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.x + box.width, id).toBeLessThanOrEqual(393);
    }
    // the measure panel sits below the picture, in the space under it, so the picture can be looked at while measuring
    const panel = (await page.locator("#sp-measure").boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(frameBox.y + frameBox.height - 1);
    expect(panel.y + panel.height).toBeLessThanOrEqual(bar.y);
    await close(page);
  }, 120_000);

  it("held sideways, there is no caption panel and the frame is centred as before", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "", { viewport: { width: 844, height: 390 } });
    expect(await page.locator("#sp-caption").isVisible()).toBe(false);
    expect(await page.locator("#sp-credit").isVisible()).toBe(true);
    const frameBox = (await page.locator("#frame").boundingBox())!;
    const k = Math.min(844 / 1920, (390 - 56) / 1080);
    expect(Math.abs(frameBox.height - 1080 * k)).toBeLessThanOrEqual(1);
    expect(Math.abs(frameBox.y - (390 - 56 - 1080 * k) / 2)).toBeLessThanOrEqual(1);
    await close(page);
  }, 120_000);
});

describe("measure mode (ADR 0132)", () => {
  it("?measure=1 shows the numbers and getStats returns them after a short play", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir, "?measure=1");
    expect(await page.locator("#sp-measure").isVisible()).toBe(true);
    await page.click("#sp-play");
    await page.waitForTimeout(800);
    await page.click("#sp-play");
    const s = await page.evaluate(() => (window as unknown as P).StoryPlayer.getStats());
    expect(s.readyMs as number).toBeGreaterThan(0);
    expect(s.frames as number).toBeGreaterThan(5);
    expect(s.drawMsP50 as number).toBeGreaterThanOrEqual(0);
    expect(["voice.opus", "voice.m4a", "none"]).toContain(s.voiceFile);
    expect(Object.keys(s.canPlay as object).sort()).toEqual(["voice.m4a", "voice.opus"]);
    expect(await page.locator("#sp-measure").textContent()).toMatch(/^ready \d+ ms/);
    expect(await page.locator("#sp-measure").textContent()).toMatch(/stalls \d+ \| voice start \d+ ms/);
    expect(typeof s.voiceStartMs).toBe("number");
    await close(page);
  }, 120_000);

  // the voice clock is replaced by one the test moves, so a late start, a freeze and a jump are exact
  type Voice = { run(): void; freeze(): void };
  async function openWithFakeVoice(dir: string): Promise<Page> {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1136 } });
    const page = await context.newPage();
    await page.addInitScript(() => {
      const Real = window.Audio;
      const w = window as unknown as { __voice: Voice };
      const Fake = function (this: unknown, ...args: ConstructorParameters<typeof Audio>): HTMLAudioElement {
        const el = new Real(...args);
        let base = 0;
        let since = performance.now();
        let frozen = true;
        Object.defineProperty(el, "currentTime", {
          get: () => (frozen ? base : base + performance.now() - since) / 1000,
          set: (v: number) => {
            base = v * 1000;
            since = performance.now();
          },
        });
        w.__voice = {
          run: () => {
            if (frozen) since = performance.now();
            frozen = false;
          },
          freeze: () => {
            if (!frozen) base += performance.now() - since;
            frozen = true;
          },
        };
        return el;
      } as unknown as typeof Audio;
      Fake.prototype = Real.prototype;
      window.Audio = Fake;
    });
    await page.goto(pathToFileURL(resolve(dir, "index.html")).href + "?measure=1");
    await page.waitForFunction(() => typeof (window as unknown as Partial<P>).StoryPlayer === "object");
    return page;
  }
  const voice = (page: Page, what: "run" | "freeze"): Promise<void> => page.evaluate((w) => (window as unknown as { __voice: Voice }).__voice[w](), what);
  const stat = (page: Page, key: string): Promise<number> => page.evaluate((k) => (window as unknown as P).StoryPlayer.getStats()[k] as number, key);

  it("a voice that is slow to start is reported as the voice start, not as a stall", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await openWithFakeVoice(pkg.dir);
    await page.click("#sp-play");
    await page.waitForTimeout(500); // playing, but the voice clock has not moved yet
    await voice(page, "run");
    await page.waitForTimeout(600);
    expect(await stat(page, "stalls")).toBe(0);
    expect(await stat(page, "voiceStartMs")).toBeGreaterThanOrEqual(450);
    expect(await page.locator("#sp-measure").textContent()).toMatch(/voice start \d{3,4} ms/);
    await close(page);
  }, 120_000);

  it("a voice that stops moving for more than 250 ms after it has started is a stall", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await openWithFakeVoice(pkg.dir);
    await page.click("#sp-play");
    await voice(page, "run");
    await page.waitForTimeout(500);
    expect(await stat(page, "stalls")).toBe(0);
    await voice(page, "freeze");
    // counted while it lasts, not when the voice moves again (a busy test browser may take a while to look at the clock, so wait for it)
    await page.waitForFunction(() => ((window as unknown as P).StoryPlayer.getStats().stalls as number) >= 1, undefined, { timeout: 5000 });
    await page.waitForTimeout(600);
    expect(await stat(page, "stalls")).toBe(1);
    await voice(page, "run");
    await page.waitForTimeout(400);
    expect(await stat(page, "stalls")).toBe(1); // and once
    await close(page);
  }, 120_000);

  it("a late frame while the voice keeps going is a long gap, not a stall", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await openWithFakeVoice(pkg.dir);
    await page.click("#sp-play");
    await voice(page, "run");
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const t = performance.now();
      while (performance.now() - t < 450); // the page is busy: no frame for 450 ms, the voice clock goes on
    });
    await page.waitForTimeout(300);
    expect(await stat(page, "stalls")).toBe(0);
    expect(await stat(page, "longGaps")).toBeGreaterThanOrEqual(1);
    await close(page);
  }, 120_000);

  it("a jump while playing starts the voice again: a slow restart after it is not a stall", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await openWithFakeVoice(pkg.dir);
    await page.click("#sp-play");
    await voice(page, "run");
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      // in one step: a slow browser could otherwise put more than 250 ms between the freeze and the jump
      (window as unknown as { __voice: Voice }).__voice.freeze();
      (window as unknown as P).StoryPlayer.seek(1000);
    });
    await page.waitForTimeout(500);
    await voice(page, "run");
    await page.waitForTimeout(500);
    expect(await stat(page, "stalls")).toBe(0);
    await close(page);
  }, 120_000);

  it("without it the panel stays hidden", async () => {
    const pkg = buildPackage(old, SENT);
    const page = await open(pkg.dir);
    expect(await page.locator("#sp-measure").isVisible()).toBe(false);
    await close(page);
  }, 120_000);
});
