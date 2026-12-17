import type * as T from "three";
import { kit } from "./cells3d";
import type { BuiltObject, Palette } from "./types";

/**
 * Solid shapes from maths: cube, cuboid, triangular prism, square pyramid, cylinder, cone and sphere. A polyhedron is a short table of corner
 * points and which corners make each face; its edges come from the faces, so its parts (faces, edges, vertices) always agree with each other
 * and Euler's rule (corners - edges + faces = 2) holds by construction and is checked on the mesh. A curved solid is drawn from its
 * measurements, with its radius and height as parts of their own so a lesson can point at them. The sizes below are what the tests check
 * (edge lengths, and volume against the textbook formula).
 */
type V3 = [number, number, number];

export interface PolyDef { id: string; kind: "poly"; points: V3[]; faces: number[][]; view: [number, number] }
export interface CurvedDef { id: string; kind: "cylinder" | "cone" | "sphere"; r: number; h: number; view: [number, number] }
export type SolidDef = PolyDef | CurvedDef;

const box = (x: number, y: number, z: number): V3[] => [
  [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z],
  [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
];
const BOX_FACES = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]];

const s3 = Math.sqrt(3);
export const SOLIDS: SolidDef[] = [
  { id: "cube", kind: "poly", points: box(1, 1, 1), faces: BOX_FACES, view: [-28, 22] },
  { id: "cuboid", kind: "poly", points: box(1.5, 0.75, 1), faces: BOX_FACES, view: [-28, 22] },
  {
    // a prism on an equilateral triangle of side 2, 3 units long
    id: "triangular-prism", kind: "poly", view: [-30, 20],
    points: [[-1, -s3 / 3, -1.5], [1, -s3 / 3, -1.5], [0, (2 * s3) / 3, -1.5], [-1, -s3 / 3, 1.5], [1, -s3 / 3, 1.5], [0, (2 * s3) / 3, 1.5]],
    faces: [[0, 2, 1], [3, 4, 5], [0, 1, 4, 3], [1, 2, 5, 4], [2, 0, 3, 5]],
  },
  {
    // a pyramid on a square of side 2, 3 units tall
    id: "square-pyramid", kind: "poly", view: [-28, 18],
    points: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [0, 2, 0]],
    faces: [[0, 1, 2, 3], [0, 4, 1], [1, 4, 2], [2, 4, 3], [3, 4, 0]],
  },
  { id: "cylinder", kind: "cylinder", r: 1, h: 3, view: [-25, 18] },
  { id: "cone", kind: "cone", r: 1, h: 3, view: [-25, 18] },
  { id: "sphere", kind: "sphere", r: 1.5, h: 0, view: [-25, 18] },
];

export const solidById = (id: string): SolidDef | undefined => SOLIDS.find((s) => s.id === id);
export const solidParts = (s: SolidDef): string[] =>
  s.kind === "poly" ? ["faces", "edges", "vertices"] : s.kind === "cylinder" ? ["bases", "curved-surface", "height", "radius"] : s.kind === "cone" ? ["base", "curved-surface", "apex", "height", "radius"] : ["surface", "centre", "radius"];

const COLOUR = { face: "#7FB6E8", curved: "#F2B866", edge: "#2B3140", vertex: "#F4F0E6", height: "#E8523A", radius: "#2F9E6B" } as const;

/** A thin stick from p to q. Its `height` is its length, which the tests read back. */
function stick(three: typeof T, p: T.Vector3, q: T.Vector3, radius: number, mat: T.Material): T.Mesh {
  const dir = q.clone().sub(p);
  const len = dir.length();
  const m = new three.Mesh(new three.CylinderGeometry(radius, radius, len, 14), mat);
  m.position.copy(p.clone().add(q).multiplyScalar(0.5));
  m.quaternion.setFromUnitVectors(new three.Vector3(0, 1, 0), dir.normalize());
  return m;
}

function buildPoly(three: typeof T, def: PolyDef): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);
  const pts = def.points.map((p) => new three.Vector3(...p));
  const centroid = pts.reduce((a, p) => a.add(p), new three.Vector3()).divideScalar(pts.length);

  // each face is one flat piece, wound so it faces outward (so the mesh's own volume can be measured)
  const faceMat = k.glass(COLOUR.face, 0.42);
  const faces = def.faces.map((f) => {
    const poly = f.map((i) => pts[i]);
    const n = poly[1].clone().sub(poly[0]).cross(poly[2].clone().sub(poly[0]));
    const mid = poly.reduce((a, p) => a.add(p), new three.Vector3()).divideScalar(poly.length);
    const order = n.dot(mid.clone().sub(centroid)) < 0 ? [...poly].reverse() : poly;
    const pos: number[] = [];
    for (let i = 1; i < order.length - 1; i++) for (const p of [order[0], order[i], order[i + 1]]) pos.push(p.x, p.y, p.z);
    const g = new three.BufferGeometry();
    g.setAttribute("position", new three.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return new three.Mesh(g, faceMat);
  });
  k.put("faces", [faces.length ? def.points[def.faces[0][0]][0] : 0, def.points[def.faces[0][0]][1], def.points[def.faces[0][0]][2]], faces);

  // an edge is a pair of corners that two faces share: found from the faces, never typed in
  const seen = new Set<string>();
  const edges: T.Object3D[] = [];
  const edgeMat = k.glossy(COLOUR.edge, { roughness: 0.4 });
  for (const f of def.faces)
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(stick(three, pts[a], pts[b], 0.035, edgeMat));
    }
  const e0 = [...seen][0].split("-").map(Number);
  const mid0 = pts[e0[0]].clone().add(pts[e0[1]]).multiplyScalar(0.5);
  k.put("edges", [mid0.x, mid0.y, mid0.z], edges);

  const vMat = k.glossy(COLOUR.vertex, { roughness: 0.3, clearcoat: 0.6 });
  const verts = pts.map((p) => {
    const m = new three.Mesh(new three.SphereGeometry(0.085, 20, 14), vMat);
    m.position.copy(p);
    return m;
  });
  k.put("vertices", def.points[0], verts);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99);
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}

function buildCurved(three: typeof T, def: CurvedDef): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);
  const { r, h } = def;
  const surface = k.glass(COLOUR.curved, 0.5);
  const flat = k.glass(COLOUR.face, 0.55);
  const lineH = k.glossy(COLOUR.height, { roughness: 0.4 });
  const lineR = k.glossy(COLOUR.radius, { roughness: 0.4 });
  const SEG = 72;

  if (def.kind === "sphere") {
    const s = new three.Mesh(new three.SphereGeometry(r, SEG, 54), surface);
    k.put("surface", [r, 0, 0], [s]);
    const c = new three.Mesh(new three.SphereGeometry(0.09, 18, 12), k.glossy(COLOUR.vertex, { roughness: 0.3 }));
    k.put("centre", [0, 0, 0], [c]);
    k.put("radius", [r / 2, 0, 0], [stick(three, new three.Vector3(0, 0, 0), new three.Vector3(r, 0, 0), 0.04, lineR)]);
  } else {
    const disc = (y: number, up: boolean) => {
      const m = new three.Mesh(new three.CircleGeometry(r, SEG), flat);
      m.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
      m.position.y = y;
      return m;
    };
    if (def.kind === "cylinder") {
      k.put("bases", [0, h / 2, 0], [disc(h / 2, true), disc(-h / 2, false)]);
      k.put("curved-surface", [r, 0, 0], [new three.Mesh(new three.CylinderGeometry(r, r, h, SEG, 1, true), surface)]);
      k.put("height", [0, 0, 0], [stick(three, new three.Vector3(0, -h / 2, 0), new three.Vector3(0, h / 2, 0), 0.04, lineH)]);
      k.put("radius", [r / 2, h / 2, 0], [stick(three, new three.Vector3(0, h / 2, 0), new three.Vector3(r, h / 2, 0), 0.04, lineR)]);
    } else {
      k.put("base", [0, -h / 2, 0], [disc(-h / 2, false)]);
      k.put("curved-surface", [r / 2, 0, 0], [new three.Mesh(new three.ConeGeometry(r, h, SEG, 1, true), surface)]);
      const tip = new three.Mesh(new three.SphereGeometry(0.09, 18, 12), k.glossy(COLOUR.vertex, { roughness: 0.3 }));
      tip.position.set(0, h / 2, 0);
      k.put("apex", [0, h / 2, 0], [tip]);
      k.put("height", [0, 0, 0], [stick(three, new three.Vector3(0, -h / 2, 0), new three.Vector3(0, h / 2, 0), 0.04, lineH)]);
      k.put("radius", [r / 2, -h / 2, 0], [stick(three, new three.Vector3(0, -h / 2, 0), new three.Vector3(r, -h / 2, 0), 0.04, lineR)]);
    }
  }
  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99);
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}

export function buildSolid(three: typeof T, def: SolidDef, _palette: Palette): BuiltObject {
  return def.kind === "poly" ? buildPoly(three, def) : buildCurved(three, def);
}
