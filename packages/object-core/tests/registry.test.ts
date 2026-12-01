import * as three from "three";
import { describe, expect, it } from "vitest";
import { FALLBACK_PALETTE, PROCEDURAL, disposeObject, meshHashes, objectMeshHash, proceduralById } from "../src";

/**
 * The registry of objects (ADR 0122): every object builds, every part is tagged, the geometry is finite and the same every time (the mesh tier of
 * the contract's determinism statement), and each object stays inside the budget that keeps one frame near 100 ms.
 */
const MAX_TRIANGLES = 150_000;
const MAX_MESHES = 200;

const trianglesOf = (root: three.Object3D): { tris: number; meshes: number } => {
  let tris = 0, meshes = 0;
  root.traverse((n) => {
    const m = n as three.Mesh;
    if (!m.isMesh) return;
    meshes++;
    tris += m.geometry.index ? m.geometry.index.count / 3 : m.geometry.getAttribute("position").count / 3;
  });
  return { tris, meshes };
};

describe("the object registry", () => {
  it("has unique ids and, for every object, unique part ids", () => {
    expect(new Set(PROCEDURAL.map((p) => p.id)).size).toBe(PROCEDURAL.length);
    for (const p of PROCEDURAL) {
      expect(p.parts.length, p.id).toBeGreaterThanOrEqual(2);
      expect(new Set(p.parts).size, p.id).toBe(p.parts.length);
    }
    expect(proceduralById("heart")).toBeDefined();
    expect(proceduralById("dragon")).toBeUndefined();
  });

  describe.each(PROCEDURAL.map((p) => [p.id, p] as const))("%s", (_id, def) => {
    it("builds exactly its parts, each tagged, with finite geometry", () => {
      const built = def.build(three, FALLBACK_PALETTE);
      expect([...built.parts.keys()].sort()).toEqual([...def.parts].sort());
      for (const [id, p] of built.parts) {
        let meshes = 0;
        p.group.traverse((n) => {
          const m = n as three.Mesh;
          if (!m.isMesh) return;
          meshes++;
          expect(m.userData.partId, `${id}: a mesh without its part id`).toBe(id);
          const pos = m.geometry.getAttribute("position");
          for (let i = 0; i < pos.count; i += 5) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), `${id}: a non-finite vertex`).toBe(true);
        });
        expect(meshes, id).toBeGreaterThan(0);
      }
      disposeObject(built);
    });

    it("has the same mesh every time it is built (the mesh hash)", () => {
      const a = def.build(three, FALLBACK_PALETTE), b = def.build(three, FALLBACK_PALETTE);
      expect(objectMeshHash(three, a, def.parts)).toBe(objectMeshHash(three, b, def.parts));
      expect(meshHashes(three, a, def.parts)).toEqual(meshHashes(three, b, def.parts));
      expect(objectMeshHash(three, a, def.parts)).toMatch(/^sha256-[0-9a-f]{64}$/);
    });

    it(`stays inside the budget: at most ${MAX_TRIANGLES} triangles and ${MAX_MESHES} meshes`, () => {
      const built = def.build(three, FALLBACK_PALETTE);
      const { tris, meshes } = trianglesOf(built.root);
      expect(tris, `${def.id} triangles`).toBeLessThanOrEqual(MAX_TRIANGLES);
      expect(meshes, `${def.id} meshes`).toBeLessThanOrEqual(MAX_MESHES);
    });
  });

  it("two different objects never share a mesh hash", () => {
    const hashes = PROCEDURAL.map((d) => objectMeshHash(three, d.build(three, FALLBACK_PALETTE), d.parts));
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});
