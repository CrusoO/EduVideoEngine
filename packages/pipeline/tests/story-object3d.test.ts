import { describe, expect, it } from "vitest";
import { parseDo } from "../job/story-object3d";
import { boxOf } from "../job/story-layout";
import { placeStory } from "../job/story";
import { sanitizeStory } from "../index";

/**
 * The `object3d` story visual (ADR 0122, contract 0.5): closed and strict, no coordinate and no free text, never another object in place of
 * one that is not there, and a note for everything dropped.
 */
const HEART = ["right-atrium", "right-ventricle", "left-atrium", "left-ventricle", "aorta", "pulmonary-artery", "vena-cava"];
const make = (visual: Record<string, unknown>) =>
  sanitizeStory({ title: "A title", scenes: [{ heading: "h", sentences: ["The blood goes round.", "It leaves by the aorta."], visuals: [{ kind: "object3d", in: { s: 0 }, ...visual }] }] });
const first = (visual: Record<string, unknown>) => make(visual).story?.scenes[0]?.visuals[0] as unknown as Record<string, unknown> | undefined;

describe("reading an object3d visual", () => {
  it("keeps a valid one: the object, the default camera, a box from its area, its actions and its labels", () => {
    const v = first({ object: "heart", area: "B1:D3", acts: [{ s: 0, do: "pulse:aorta" }, { s: 1, word: "aorta", do: "flow:vena-cava>right-atrium>right-ventricle" }, { s: 1, do: "xray" }], labels: ["aorta", "right-atrium"] })!;
    expect(v.kind).toBe("object3d");
    expect(v.object).toBe("heart");
    expect(v.camera).toBe("default");
    const box = v.box as { x: number; y: number; w: number; h: number };
    expect(box.w).toBeGreaterThan(30);
    expect(box.w).toBeLessThanOrEqual(3 * 16 + 1);
    expect((v.acts as Array<{ do: string }>).map((a) => a.do)).toEqual(["pulse:aorta", "flow:vena-cava>right-atrium>right-ventricle", "xray"]);
    expect(v.labels).toEqual(["aorta", "right-atrium"]);
  });

  it("drops an object the registry does not have, and says so, and draws nothing in its place", () => {
    const r = make({ object: "dragon", area: "A1:C3" });
    expect(r.story?.scenes[0]?.visuals).toHaveLength(0);
    expect(r.notes.join(" ")).toMatch(/object3d needs an object from the registry/);
    expect(make({ area: "A1:C3" }).story?.scenes[0]?.visuals).toHaveLength(0);
    expect(make({ object: 7, area: "A1:C3" }).story?.scenes[0]?.visuals).toHaveLength(0);
  });

  it("needs a grid area of at most three columns by three rows: no coordinates, nothing bigger", () => {
    expect(make({ object: "heart", area: "A1:D3" }).notes.join(" ")).toMatch(/at most 3 columns by 3 rows/);
    expect(make({ object: "heart", area: "A1:C4" }).notes.join(" ")).toMatch(/at most 3 columns by 3 rows/);
    expect(make({ object: "heart", area: "A1:F6" }).story?.scenes[0]?.visuals).toHaveLength(0);
    expect(make({ object: "heart" }).notes.join(" ")).toMatch(/needs an area of the grid/);
    // a coordinate is not a place
    expect(make({ object: "heart", box: { x: 5, y: 5, w: 40, h: 30 } }).story?.scenes[0]?.visuals).toHaveLength(0);
    expect(make({ object: "heart", x: 10, y: 10, w: 20, h: 20 }).story?.scenes[0]?.visuals).toHaveLength(0);
    expect(first({ object: "heart", area: "A1:C3" })).toBeDefined();
    expect(first({ object: "heart", cell: "B2" })).toBeDefined();
  });

  it("refuses a camera that is not on the closed list", () => {
    expect(make({ object: "heart", area: "A1:C3", camera: "behind-the-couch" }).story?.scenes[0]?.visuals).toHaveLength(0);
    expect(first({ object: "heart", area: "A1:C3", camera: "default" })?.camera).toBe("default");
  });

  it("drops an action that is not allowed, with a note, and keeps the visual and the good actions", () => {
    const r = make({
      object: "heart",
      area: "A1:C3",
      acts: [{ s: 0, do: "pulse:wing" }, { s: 0, do: "pulse" }, { s: 0, do: "explode" }, { s: 0, do: "flow:aorta" }, { s: 0, do: "flow:aorta>aorta>aorta>aorta>aorta" }, { s: 0, do: 7 }, { s: 0, do: "glow:aorta" }],
    });
    expect((r.story?.scenes[0]?.visuals[0] as unknown as { acts: Array<{ do: string }> }).acts.map((a) => a.do)).toEqual(["glow:aorta"]);
    expect(r.notes.filter((n) => /action was dropped/.test(n)).length).toBe(6);
  });

  it("allows at most three actions at one cue", () => {
    const acts = ["glow:aorta", "pulse:aorta", "xray", "spin"].map((d) => ({ s: 0, do: d }));
    const r = make({ object: "heart", area: "A1:C3", acts });
    expect((r.story?.scenes[0]?.visuals[0] as unknown as { acts: unknown[] }).acts).toHaveLength(3);
    expect(r.notes.join(" ")).toMatch(/at most 3 actions at one cue/);
  });

  it("drops a label that names a part the object lacks, with a note", () => {
    const r = make({ object: "heart", area: "A1:C3", labels: ["aorta", "wing", "aorta"] });
    expect((r.story?.scenes[0]?.visuals[0] as unknown as { labels: string[] }).labels).toEqual(["aorta"]);
    expect(r.notes.join(" ")).toMatch(/label was dropped/);
  });

  it("checks every action word against the object's own parts", () => {
    expect(parseDo("pulse:aorta", HEART)).toEqual({ ok: true, value: "pulse:aorta" });
    expect(parseDo("spin", HEART)).toEqual({ ok: true, value: "spin" });
    expect(parseDo("slide:aorta", HEART)).toEqual({ ok: true, value: "slide:aorta" });
    expect(parseDo("flow:vena-cava>aorta", HEART)).toEqual({ ok: true, value: "flow:vena-cava>aorta" });
    for (const bad of ["pulse", "glow", "focus", "pulse:wing", "flow:aorta", "flow:aorta>wing", "spin:aorta:extra", "dance", "", "PULSE:aorta", 5, null])
      expect(parseDo(bad, HEART).ok, String(bad)).toBe(false);
  });
});

describe("placing an object3d visual", () => {
  it("is an obstacle with the box of its area, so labels and text keep clear of it", () => {
    const story = make({ object: "heart", area: "B1:D3" }).story!;
    const placed = placeStory(story, [[1000, 1000]]);
    const v = placed.scenes[0]!.visuals[0]!;
    const b = boxOf(v)!;
    const box = (v as unknown as { box: { x: number; y: number; w: number; h: number } }).box;
    expect(b).toEqual({ x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.h });
  });

  it("turns each action's cue into a time in the video, a word of a sentence included", () => {
    const story = make({ object: "heart", area: "A1:C3", acts: [{ s: 0, off: 500, do: "pulse:aorta" }, { s: 1, word: "aorta", do: "glow:aorta" }] }).story!;
    const placed = placeStory(story, [[2000, 3000]]);
    const v = placed.scenes[0]!.visuals[0] as unknown as { acts: Array<{ do: string; atMs: number }> };
    const s0 = placed.scenes[0]!.sentences[0]!.startMs, s1 = placed.scenes[0]!.sentences[1]!;
    expect(v.acts[0]!.atMs).toBe(s0 + 500);
    expect(v.acts[1]!.atMs).toBeGreaterThanOrEqual(s1.startMs);
    expect(v.acts[1]!.atMs).toBeLessThan(s1.startMs + s1.durMs);
  });

  it("changes nothing for a story with no object3d visual: no such field appears", () => {
    const r = sanitizeStory({ title: "A title", scenes: [{ heading: "h", sentences: ["One."], visuals: [{ kind: "circle", cx: 50, cy: 20, r: 5, in: { s: 0 } }] }] });
    expect(r.story?.scenes[0]?.visuals).toHaveLength(1);
    expect(JSON.stringify(r.story)).not.toMatch(/object3d|"acts"|"labels"/);
  });
});
