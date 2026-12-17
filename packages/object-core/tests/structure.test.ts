import * as three from "three";
import { describe, expect, it } from "vitest";
import { FALLBACK_PALETTE, PROCEDURAL, STRUCTURE, checkObject } from "../src";

/**
 * An object is checked against what the real structure looks like, not only against "the mesh is sound". The facts are plain statements in
 * facts/structure.json that a subject reviewer can read and sign (every one is reviewed:false until someone does). Each fact is measured on
 * the built mesh. An object with no entry fails here, so none can ship unchecked.
 */
describe("every object has structure facts, and its mesh keeps every one", () => {
  it("has facts for every object, a plain statement on every rule, and no facts for an object that does not exist", () => {
    for (const p of PROCEDURAL) expect(STRUCTURE[p.id], `${p.id} has no facts`).toBeDefined();
    for (const [id, e] of Object.entries(STRUCTURE)) {
      expect(PROCEDURAL.some((p) => p.id === id), `facts name ${id}, which is not in the registry`).toBe(true);
      expect(e.reviewed, `${id}: nobody has reviewed these facts yet`).toBe(false);
      expect(e.rules.length, id).toBeGreaterThan(3);
      for (const r of e.rules) expect(r.fact.length, `${id}: ${r.rel} ${r.a}`).toBeGreaterThan(10);
    }
  });

  it("every part a rule names is a real part of that object", () => {
    for (const [id, e] of Object.entries(STRUCTURE)) {
      const parts = PROCEDURAL.find((p) => p.id === id)!.parts;
      for (const r of e.rules) for (const n of [r.a, r.b, r.center, ...(r.within ?? [])]) if (n && r.rel !== "absent") expect(parts, `${id}: ${n}`).toContain(n);
    }
  });

  it.each(Object.entries(STRUCTURE).map(([id, e]) => [id, e] as const))("%s: the built mesh keeps every structural fact", (id, e) => {
    const built = PROCEDURAL.find((p) => p.id === id)!.build(three, FALLBACK_PALETTE);
    expect(checkObject(three, built, e.rules).filter((f): f is string => f !== null)).toEqual([]);
  });
});
