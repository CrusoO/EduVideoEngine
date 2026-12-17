import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeStory } from "../index";
import { OBJECT3D_LAUNCH_ARGS, OBJECT3D_RENDER_PAGES, hasObject3d, launchOptionsFor, objectCoreKey, readObjectCoreScript, renderPagesFor } from "../job/object3d-render";
import { placeStory } from "../job/story";
import { storyPageHtml } from "../job/story-page";

/**
 * What a story with an object3d visual needs from the render stage (ADR 0122), and the promise that a story without one is untouched: it is
 * launched with no options, drawn on the normal number of pages, and its page has nothing added.
 */
const place = (visuals: Record<string, unknown>[]) => {
  const { story } = sanitizeStory({ title: "A title", scenes: [{ heading: "h", sentences: ["One sentence here."], visuals }] });
  expect(story, "the fixture story must be valid").not.toBeNull();
  return placeStory(story!, [[2000]]);
};
const flat = place([{ kind: "circle", cx: 50, cy: 20, r: 5, in: { s: 0 } }]);
const solid = place([{ kind: "object3d", object: "cube", area: "A1:C3", in: { s: 0 } }]);
const RUNTIME = "/* runtime */ window.__ready = true;";

describe("a story with a 3D region", () => {
  it("is found by its visual and by nothing else", () => {
    expect(hasObject3d(solid)).toBe(true);
    expect(hasObject3d(flat)).toBe(false);
    expect(hasObject3d(place([{ kind: "prop", name: "heart", cx: 50, cy: 20, size: 20, in: { s: 0 } }]))).toBe(false);
  });

  it("launches the render browser with software WebGL, and a story without one with no options at all", () => {
    expect(launchOptionsFor(solid)).toEqual({ args: [...OBJECT3D_LAUNCH_ARGS] });
    expect(OBJECT3D_LAUNCH_ARGS).toContain("--enable-unsafe-swiftshader");
    expect(OBJECT3D_LAUNCH_ARGS).toContain("--use-angle=swiftshader");
    expect(launchOptionsFor(flat)).toEqual({}); // exactly the chromium.launch({}) it always was
  });

  it("draws on two pages at most, and every other story on the number it always used", () => {
    expect(renderPagesFor(solid, 6)).toBe(OBJECT3D_RENDER_PAGES);
    expect(renderPagesFor(solid, 3)).toBe(2);
    expect(renderPagesFor(solid, 1)).toBe(1); // never more than the machine allows
    for (const n of [3, 4, 6]) expect(renderPagesFor(flat, n)).toBe(n);
  });

  it("says plainly what to do when object-core has not been built, and reads the script when it has", () => {
    const empty = mkdtempSync(join(tmpdir(), "o3d-"));
    expect(() => readObjectCoreScript(empty)).toThrow(/run pnpm object-core:build/);
    mkdirSync(join(empty, "dist", "object-core"), { recursive: true });
    writeFileSync(join(empty, "dist", "object-core", "object-core.js"), "window.ObjectCore = {};");
    expect(readObjectCoreScript(empty)).toBe("window.ObjectCore = {};");
  });
});

describe("the page", () => {
  it("loads the object-core script before the runtime, for a story with a 3D region", () => {
    const html = storyPageHtml(solid, "whiteboard", {}, RUNTIME, "x", { objectCore: "window.ObjectCore = {mark:1};" });
    expect(html).toContain("window.ObjectCore = {mark:1};");
    expect(html.indexOf("window.ObjectCore = {mark:1};")).toBeLessThan(html.indexOf("/* runtime */"));
    expect(html.indexOf("window.__STORY=")).toBeLessThan(html.indexOf("window.ObjectCore = {mark:1};"));
  });

  it("refuses to build a page for a story with a 3D region when the script is missing, instead of drawing nothing", () => {
    expect(() => storyPageHtml(solid, "whiteboard", {}, RUNTIME, "x", {})).toThrow(/object-core/);
  });

  it("is byte for byte the same for a story without a 3D region, whether or not the script is handed in", () => {
    const without = storyPageHtml(flat, "whiteboard", {}, RUNTIME, "x", {});
    const withScript = storyPageHtml(flat, "whiteboard", {}, RUNTIME, "x", { objectCore: "window.ObjectCore = {mark:1};" });
    expect(withScript).toBe(without);
    expect(without).not.toMatch(/ObjectCore/);
  });

  it("does not let a script close its own tag early", () => {
    const html = storyPageHtml(solid, "whiteboard", {}, RUNTIME, "x", { objectCore: "var s = '</script><img>';" });
    expect(html).not.toContain("</script><img>");
  });
});

describe("the build key of a story with a 3D region", () => {
  it("adds nothing for a story without one, so every existing key is unchanged", () => {
    expect(objectCoreKey(flat)).toBeNull();
    expect(objectCoreKey({ scenes: [{ visuals: [{ kind: "circle" }, { kind: "text" }] }] })).toBeNull();
  });

  it("names the core version and each used object's content version and mesh, sorted, once each", () => {
    const k = objectCoreKey({ scenes: [{ visuals: [{ kind: "object3d", object: "heart" }, { kind: "object3d", object: "cube" }] }, { visuals: [{ kind: "object3d", object: "heart" }] }] })!;
    expect(k.coreVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Object.keys(k.objects)).toEqual(["cube", "heart"]);
    for (const v of Object.values(k.objects)) expect(v).toMatch(/^\d+\.\d+\.\d+:[0-9a-f]{12}$/);
    expect(objectCoreKey(solid)).toEqual(objectCoreKey(solid));
  });
});
