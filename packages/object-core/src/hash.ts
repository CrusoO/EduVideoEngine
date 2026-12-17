import { createHash } from "node:crypto";
import type * as T from "three";
import type { BuiltObject } from "./types";

/**
 * A hash of the geometry of every part: vertex positions and indices, quantised to 1e-5 so rounding in the last bits cannot change it, and
 * the part's id. The geometry is built on the CPU from the code, so this is the same on every machine: it is what the contract's mesh tier
 * promises (ADR 0122). A part is hashed in the order the registry lists it.
 */
export function meshHashes(three: typeof T, built: BuiltObject, partOrder: readonly string[]): Record<string, string> {
  built.root.updateMatrixWorld(true);
  const out: Record<string, string> = {};
  const v = new three.Vector3();
  for (const id of partOrder) {
    const part = built.parts.get(id);
    const h = createHash("sha256");
    h.update(id);
    part?.group.traverse((n) => {
      const m = n as T.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.getAttribute("position");
      const used = m.geometry.index ? Array.from(m.geometry.index.array as ArrayLike<number>) : null;
      const buf: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        buf.push(Math.round(v.x * 1e5), Math.round(v.y * 1e5), Math.round(v.z * 1e5));
      }
      h.update(Buffer.from(new Int32Array(buf).buffer));
      if (used) h.update(Buffer.from(new Uint32Array(used).buffer));
    });
    out[id] = h.digest("hex");
  }
  return out;
}

/** One hash for a whole object: the part hashes in order. */
export function objectMeshHash(three: typeof T, built: BuiltObject, partOrder: readonly string[]): string {
  const parts = meshHashes(three, built, partOrder);
  return `sha256-${createHash("sha256").update(partOrder.map((id) => parts[id]).join("")).digest("hex")}`;
}
