import { createHash } from "node:crypto";
import * as three from "three";
import { describe, expect, it } from "vitest";
import { STRUCTURE, createHost, factsHash, mergeReviews, parseReview, proceduralById, sha256, storyTimeline, type ReviewFile } from "../src";

/** Reviews of the written facts: the hash, the strict file reader, and the two-reviewer rule. */
const FACTS = { thing: { rules: [{ fact: "A is left of B." }, { fact: "B is above C." }] } };
const hash = factsHash(FACTS.thing.rules);
const file = (name: string, verdicts: Array<"right" | "wrong" | "unsure">, over: Partial<ReviewFile> = {}): ReviewFile => ({
  format: "object-review/1", objectId: "thing", factsHash: hash, coreVersion: "0.1.0", reviewer: { name, role: "Biology teacher" }, date: "2026-12-02",
  verdicts: verdicts.map((verdict, n) => ({ n, verdict })), ...over,
});

describe("sha256", () => {
  it("matches the platform's on empty, short, block-edge, long and non-ASCII text", () => {
    for (const s of ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "x".repeat(1000), "नमस्ते हृदय ❤", JSON.stringify(["a", "b"])])
      expect(sha256(s), s.slice(0, 12)).toBe(createHash("sha256").update(s).digest("hex"));
  });
});

describe("the review file reader", () => {
  const good = file("Asha", ["right", "right"]);
  it("reads a good file and refuses a damaged one with a reason", () => {
    expect(parseReview(JSON.parse(JSON.stringify(good)))).toEqual({ ok: true, review: good });
    const bad = (patch: object) => parseReview({ ...good, ...patch });
    expect(bad({ format: "x" })).toMatchObject({ ok: false });
    expect(bad({ factsHash: "abc" })).toMatchObject({ ok: false });
    expect(bad({ reviewer: { name: "", role: "x" } })).toMatchObject({ ok: false });
    expect(bad({ reviewer: { name: "A", role: "" } })).toMatchObject({ ok: false });
    expect(bad({ date: "2 Dec" })).toMatchObject({ ok: false });
    expect(bad({ verdicts: [] })).toMatchObject({ ok: false });
    expect(bad({ verdicts: [{ n: 0, verdict: "maybe" }] })).toMatchObject({ ok: false });
    expect(bad({ verdicts: [{ n: 0, verdict: "right" }, { n: 0, verdict: "wrong" }] })).toMatchObject({ ok: false });
    expect(bad({ verdicts: [{ n: 0, verdict: "right", note: "x".repeat(501) }] })).toMatchObject({ ok: false });
    expect(parseReview(null)).toMatchObject({ ok: false });
  });
});

describe("adding reviews up", () => {
  const tier = (files: ReviewFile[]) => mergeReviews(files, FACTS)[0]!;
  it("needs two different reviewers who each marked every fact Right", () => {
    expect(tier([]).tier).toBe("not-reviewed");
    expect(tier([file("Asha", ["right", "right"])]).tier).toBe("in-review");
    expect(tier([file("Asha", ["right", "right"]), file("  asha ", ["right", "right"])]).tier).toBe("in-review"); // the same person twice
    expect(tier([file("Asha", ["right", "right"]), file("Ravi", ["right", "unsure"])]).tier).toBe("in-review");
    expect(tier([file("Asha", ["right", "right"]), file("Ravi", ["right", "right"])]).tier).toBe("community-reviewed");
  });
  it("is disputed by one Wrong, with who said it and why", () => {
    const r = tier([file("Asha", ["right", "right"]), file("Ravi", ["right", "right"]), { ...file("Meena", ["wrong", "right"]), verdicts: [{ n: 0, verdict: "wrong", note: "it is the other way" }, { n: 1, verdict: "right" }] }]);
    expect(r.tier).toBe("disputed");
    expect(r.disputes).toEqual([{ n: 0, fact: "A is left of B.", by: "Meena", note: "it is the other way" }]);
  });
  it("ignores a review written against older facts, and counts a reviewer's latest file only", () => {
    const stale = tier([file("Asha", ["right", "right"], { factsHash: "0".repeat(64) }), file("Ravi", ["right", "right"])]);
    expect(stale.tier).toBe("in-review");
    expect(stale.ignored).toEqual([{ by: "Asha", reason: "written against older facts" }]);
    const redo = tier([file("Asha", ["wrong", "right"], { date: "2026-12-01" }), file("Asha", ["right", "right"], { date: "2026-12-03" }), file("Ravi", ["right", "right"])]);
    expect(redo.tier).toBe("community-reviewed");
  });
  it("counts a missing verdict as not Right, and a changed fact makes every old review stale", () => {
    const partial = file("Asha", ["right"]);
    partial.verdicts = [{ n: 0, verdict: "right" }];
    expect(tier([partial, file("Ravi", ["right", "right"])]).tier).toBe("in-review");
    const changed = mergeReviews([file("Asha", ["right", "right"]), file("Ravi", ["right", "right"])], { thing: { rules: [{ fact: "A is left of B." }, { fact: "B is BELOW C." }] } })[0]!;
    expect(changed.tier).toBe("not-reviewed");
    expect(changed.ignored).toHaveLength(2);
  });
  it("never names the expert tier, and tells of a file for an object that does not exist", () => {
    const r = mergeReviews([file("Asha", ["right", "right"], { objectId: "ghost" })], FACTS);
    expect(r.find((x) => x.objectId === "ghost")!.ignored).toEqual([{ by: "Asha", reason: "no such object" }]);
    expect(JSON.stringify(r)).not.toMatch(/expert/);
  });
  it("gives every real object a hash and a not-reviewed start", () => {
    const all = mergeReviews([], STRUCTURE);
    expect(all.length).toBe(Object.keys(STRUCTURE).length);
    for (const r of all) expect(r.tier).toBe("not-reviewed");
    expect(new Set(Object.values(STRUCTURE).map((o) => factsHash(o.rules))).size).toBe(Object.keys(STRUCTURE).length);
  });
});

describe("the host's reviewer hooks", () => {
  it("turns by hand and lights chosen parts, and clears them", () => {
    let sc: three.Scene | null = null;
    const host = createHost(three, { render: (s) => (sc = s) }, proceduralById("heart")!, { w: 400, h: 300 });
    const { log, scene } = storyTimeline([], 0, host.parts);
    host.draw(log, scene, 5);
    const pivot = () => sc!.children.find((c) => c.type === "Group")! as three.Group;
    const before = pivot().rotation.y;
    host.turn(0.5, 9);
    host.draw(log, scene, 5);
    expect(pivot().rotation.y).toBeCloseTo(before + 0.5, 6);
    expect(pivot().rotation.x).toBeLessThanOrEqual(1.4 + 0.5);
    const emissive = (part: string) => {
      let v = 0;
      sc!.traverse((n) => { const m = n as three.Mesh; if (m.isMesh && m.userData.partId === part) v = Math.max(v, (m.material as three.MeshStandardMaterial).emissive?.getHex() ?? 0); });
      return v;
    };
    const part = host.parts[0]!;
    const off = emissive(part);
    host.setGlow([part]);
    host.draw(log, scene, 5);
    expect(emissive(part)).toBeGreaterThan(off);
    host.setGlow([]);
    host.draw(log, scene, 5);
    expect(emissive(part)).toBe(off);
  });
});
