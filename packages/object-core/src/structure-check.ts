import type * as T from "three";
import structureFile from "../facts/structure.json";
import type { BuiltObject } from "./types";

/**
 * Measures a built 3D object against the written structure facts (packages/shared/fixtures/scene_objects/structure.json). The same code
 * runs in the release tests and on the reviewer's checklist page, so what a reviewer sees ticked is what the build enforces.
 * Axes: x grows to the viewer's right (the patient's right side is at smaller x), y is up, z is toward the viewer.
 */
export type Rule = { rel: string; a: string; b?: string; center?: string; deg?: [number, number]; n?: number; value?: number; tol?: number; within?: string[]; fact: string };
export type ObjectFacts = { reviewed: boolean; rules: Rule[] };
export type StructureSpec = Record<string, ObjectFacts>;

const ALL = structureFile as unknown as Record<string, unknown>;
/** Object id to its facts (the file's own `_about` note is left out). */
export const STRUCTURE: Record<string, ObjectFacts> = Object.fromEntries(Object.entries(ALL).filter(([k]) => !k.startsWith("_"))) as Record<string, ObjectFacts>;

interface Cluster { box: T.Box3; volume: number; fill: number }
interface Measured { box: T.Box3; clusters: Cluster[]; mass: T.Vector3 }
type Three = typeof T;

/** Closed-mesh volume of one mesh in world space (sum of signed tetrahedra). */
function meshVolume(three: Three, m: T.Mesh): number {
  m.updateWorldMatrix(true, false);
  const pos = m.geometry.getAttribute("position");
  const idx = m.geometry.index;
  const a = new three.Vector3(), b = new three.Vector3(), c = new three.Vector3();
  let v = 0;
  const n = idx ? idx.count : pos.count;
  for (let i = 0; i < n; i += 3) {
    const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
    a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
    b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
    v += a.dot(b.cross(c)) / 6;
  }
  return Math.abs(v);
}

/** Signed volume of one mesh in world space: the outward-facing pieces of a closed solid add up to its volume. */
function signedVolume(three: Three, m: T.Mesh): number {
  m.updateWorldMatrix(true, false);
  const pos = m.geometry.getAttribute("position");
  const idx = m.geometry.index;
  const a = new three.Vector3(), b = new three.Vector3(), c = new three.Vector3();
  let v = 0;
  const n = idx ? idx.count : pos.count;
  for (let i = 0; i < n; i += 3) {
    const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2];
    a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
    b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
    c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

export function measure(three: Three, built: BuiltObject, id: string): Measured | null {
  const part = built.parts.get(id);
  if (!part) return null;
  built.root.updateMatrixWorld(true);
  const kids = part.group.children.length ? [...part.group.children] : [part.group];
  const boxes = kids.map((k) => new three.Box3().setFromObject(k));
  // children whose boxes touch are one thing (a nucleus is a shell, a nucleolus and chromatin); apart, they are separate instances
  const parent = kids.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) if (boxes[i].intersectsBox(boxes[j])) parent[find(i)] = find(j);
  const groups = new Map<number, number[]>();
  kids.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  const clusters: Cluster[] = [...groups.values()].map((members) => {
    const box = new three.Box3();
    let volume = 0;
    for (const i of members) {
      box.union(boxes[i]);
      kids[i].traverse((n) => {
        if ((n as T.Mesh).isMesh) volume += meshVolume(three, n as T.Mesh);
      });
    }
    const size = box.getSize(new three.Vector3());
    return { box, volume, fill: volume / Math.max(1e-9, size.x * size.y * size.z) };
  });
  const box = new three.Box3();
  clusters.forEach((c) => box.union(c.box));
  // where the part's surface sits on average: a stray vessel or tube cannot drag it, unlike a bounding box
  const mass = new three.Vector3(), p = new three.Vector3();
  let count = 0;
  part.group.traverse((n) => {
    const m = n as T.Mesh;
    if (!m.isMesh) return;
    const pos = m.geometry.getAttribute("position");
    // only the vertices a mesh actually draws (a half-mesh shares its parent's vertex array and uses some of the triangles)
    const used = m.geometry.index ? new Set<number>(Array.from(m.geometry.index.array as ArrayLike<number>)) : null;
    for (let i = 0; i < pos.count; i++) {
      if (used && !used.has(i)) continue;
      mass.add(p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      count++;
    }
  });
  mass.divideScalar(Math.max(1, count));
  return { box, clusters, mass };
}

const vol = (three: Three, b: T.Box3) => {
  const s = b.getSize(new three.Vector3());
  return s.x * s.y * s.z;
};
const TOL = 0.03;

/** null when the fact holds on this mesh, otherwise a plain sentence saying how it does not. */
export function checkRule(three: Three, built: BuiltObject, r: Rule): string | null {
  const a = measure(three, built, r.a);
  const b = r.b ? measure(three, built, r.b) : null;
  if (r.rel === "absent") return a ? `${r.a} must not exist` : null;
  if (!a) return `${r.a} is missing`;
  if (r.b && !b) return `${r.b} is missing`;
  switch (r.rel) {
    case "left_of": return a.mass.x < b!.mass.x - TOL ? null : `${r.a} is not left of ${r.b}`;
    case "above": return a.mass.y > b!.mass.y + TOL ? null : `${r.a} is not above ${r.b}`;
    case "in_front_of": return a.mass.z > b!.mass.z + TOL ? null : `${r.a} is not in front of ${r.b}`;
    case "larger": return vol(three, a.box) > vol(three, b!.box) ? null : `${r.a} is not larger than ${r.b}`;
    case "overlaps": return a.box.intersectsBox(b!.box) ? null : `${r.a} does not meet ${r.b}`;
    case "apart": return a.box.intersectsBox(b!.box) ? `${r.a} touches ${r.b}` : null;
    case "inside": return b!.box.clone().expandByScalar(TOL).containsBox(a.box) ? null : `${r.a} sticks out of ${r.b}`;
    case "centred": {
      const whole = new three.Box3().setFromObject(built.root);
      const w = whole.getSize(new three.Vector3()).x;
      return Math.abs(a.box.getCenter(new three.Vector3()).x - whole.getCenter(new three.Vector3()).x) < w * 0.1 ? null : `${r.a} is not in the middle`;
    }
    case "angle_at": {
      // the angle at `center` between each pair of atoms of part `a` (or between `a` and `b`), in degrees
      const c = measure(three, built, r.center!);
      if (!c) return `${r.center} is missing`;
      const from = c.clusters[0].box.getCenter(new three.Vector3());
      const arms = [...a.clusters, ...(b ? b.clusters : [])].map((cl) => cl.box.getCenter(new three.Vector3()).sub(from).normalize());
      if (arms.length < 2) return `${r.a} needs at least two atoms around ${r.center}`;
      const [lo, hi] = r.deg!;
      for (let i = 0; i < arms.length; i++)
        for (let j = i + 1; j < arms.length; j++) {
          const deg = (Math.acos(Math.max(-1, Math.min(1, arms[i].dot(arms[j])))) * 180) / Math.PI;
          if (deg < lo || deg > hi) return `an angle at ${r.center} is ${deg.toFixed(1)} degrees, needs ${lo} to ${hi}`;
        }
      return null;
    }
    case "pieces_exactly": {
      let pieces = 0;
      built.parts.get(r.a)!.group.traverse((n) => {
        if ((n as T.Mesh).isMesh) pieces++;
      });
      return pieces === r.n ? null : `${r.a} is drawn in ${pieces} pieces, needs exactly ${r.n}`;
    }
    case "euler": {
      // corners - edges + faces, counted as the pieces of three parts (a = corners, b = edges, center = faces)
      const count = (id: string) => {
        let n = 0;
        built.parts.get(id)?.group.traverse((o) => {
          if ((o as T.Mesh).isMesh) n++;
        });
        return n;
      };
      const v = count(r.a), e = count(r.b!), f = count(r.center!);
      return v - e + f === r.n ? null : `corners ${v} - edges ${e} + faces ${f} is ${v - e + f}, needs ${r.n}`;
    }
    case "distinct_lengths": {
      const lens = new Set<number>();
      built.parts.get(r.a)!.group.traverse((o) => {
        const g = (o as T.Mesh).geometry as T.CylinderGeometry | undefined;
        if (g?.parameters && "height" in g.parameters) lens.add(Math.round(g.parameters.height * 1000) / 1000);
      });
      return lens.size === r.n ? null : `${r.a} come in ${lens.size} different lengths (${[...lens].join(", ")}), needs ${r.n}`;
    }
    case "length": {
      const bad: string[] = [];
      built.parts.get(r.a)!.group.traverse((o) => {
        const g = (o as T.Mesh).geometry as T.CylinderGeometry | undefined;
        if (g?.parameters && "height" in g.parameters && Math.abs(g.parameters.height - r.value!) > r.value! * (r.tol ?? 0.01)) bad.push(g.parameters.height.toFixed(3));
      });
      return bad.length ? `${r.a} is ${bad.join(", ")} long, needs ${r.value}` : null;
    }
    case "volume": {
      // the volume the mesh itself encloses (signed pieces, all facing outward), against the textbook formula's value
      let total = 0;
      for (const id of r.within ?? [r.a])
        built.parts.get(id)?.group.traverse((o) => {
          if ((o as T.Mesh).isMesh) total += signedVolume(three, o as T.Mesh);
        });
      return Math.abs(total - r.value!) <= r.value! * (r.tol ?? 0.01) ? null : `the solid encloses ${total.toFixed(3)}, the formula gives ${r.value}`;
    }
    case "wider_than": {
      // the widest dimension of each part (a flat disc has width but no volume)
      const width = (m: { box: T.Box3 }) => Math.max(...m.box.getSize(new three.Vector3()).toArray());
      return width(a) > width(b!) ? null : `${r.a} is not wider than ${r.b}`;
    }
    case "same_axis": {
      // the two centres lie on one line from front to back (the front faces +z): the same x and y
      return Math.abs(a.mass.x - b!.mass.x) < 0.12 && Math.abs(a.mass.y - b!.mass.y) < 0.12 ? null : `${r.a} and ${r.b} are not on the same line from front to back`;
    }
    case "count_at_least": return a.clusters.length >= r.n! ? null : `${r.a} has ${a.clusters.length}, needs at least ${r.n}`;
    case "count_exactly": return a.clusters.length === r.n ? null : `${r.a} has ${a.clusters.length}, needs exactly ${r.n}`;
    case "largest_inside": {
      const size = (id: string) => Math.max(...(measure(three, built, id)?.clusters.map((c) => vol(three, c.box)) ?? [0]));
      const mine = size(r.a);
      return (r.within ?? []).every((o) => o === r.a || size(o) < mine) ? null : `${r.a} is not the largest of ${(r.within ?? []).join(", ")}`;
    }
    case "boxy": return Math.max(...a.clusters.map((c) => c.fill)) >= 0.75 ? null : `${r.a} is not boxy enough`;
    case "round": return Math.max(...a.clusters.map((c) => c.fill)) <= 0.6 ? null : `${r.a} is not round enough`;
    default: return `unknown rule ${r.rel}`;
  }
}

/** Every rule's result for one object: the failures (empty when it keeps all its facts). */
export function checkObject(three: Three, built: BuiltObject, rules: Rule[]): Array<string | null> {
  return rules.map((r) => checkRule(three, built, r));
}
