import type * as T from "three";
import { tube } from "./heart3d";
import type { BuiltObject, Palette } from "./types";

/**
 * Plant and animal cells built from maths: a see-through outer layer (the plant's stiff wall, or the animal cell's thin membrane) with the
 * organelles inside, each a recognisable shape. Same rules as the heart and lungs: deterministic, tagged parts, nothing from a model.
 * The outer layer is already glass-like, so the organelles can be seen without x-ray; focus still zooms to one organelle.
 */
export const PLANT_CELL_PARTS = ["cell-wall", "cell-membrane", "vacuole", "nucleus", "chloroplast", "mitochondrion"] as const;
export const ANIMAL_CELL_PARTS = ["cell-membrane", "nucleus", "endoplasmic-reticulum", "golgi-body", "mitochondrion", "lysosome"] as const;

type V3 = [number, number, number];

export interface Kit {
  three: typeof T;
  planes: T.Plane[];
  root: T.Group;
  parts: Map<string, { group: T.Group; anchor: T.Vector3 }>;
  glossy: (color: string, o?: T.MeshPhysicalMaterialParameters) => T.MeshPhysicalMaterial;
  glass: (color: string, opacity: number) => T.MeshPhysicalMaterial;
  ell: (r: V3, at: V3, mat: T.Material, rot?: V3) => T.Mesh;
  put: (id: string, anchor: V3, things: T.Object3D[]) => void;
}

export function kit(three: typeof T): Kit {
  const planes: T.Plane[] = [];
  const root = new three.Group();
  const parts = new Map<string, { group: T.Group; anchor: T.Vector3 }>();
  const finish = (m: T.MeshPhysicalMaterial) => {
    m.userData.baseEmissive = m.emissive.getHex();
    m.userData.baseEmissiveIntensity = m.emissiveIntensity;
    return m;
  };
  const glossy = (color: string, o: T.MeshPhysicalMaterialParameters = {}) =>
    finish(new three.MeshPhysicalMaterial({ color, clippingPlanes: planes, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.35, ...o }));
  const glass = (color: string, opacity: number) =>
    finish(new three.MeshPhysicalMaterial({ color, clippingPlanes: planes, roughness: 0.2, clearcoat: 0.6, transparent: true, opacity, depthWrite: false, side: three.DoubleSide }));
  const ell = (r: V3, at: V3, mat: T.Material, rot: V3 = [0, 0, 0]) => {
    const m = new three.Mesh(new three.SphereGeometry(1, 40, 28), mat);
    m.scale.set(...r);
    m.position.set(...at);
    m.rotation.set(...rot);
    return m;
  };
  const put = (id: string, anchor: V3, things: T.Object3D[]) => {
    const group = new three.Group();
    for (const t of things) {
      t.traverse((n) => {
        if ((n as T.Mesh).isMesh) n.userData.partId = id;
      });
      group.add(t);
    }
    root.add(group);
    parts.set(id, { group, anchor: new three.Vector3(...anchor) });
  };
  return { three, planes, root, parts, glossy, glass, ell, put };
}

/** A rounded box: a unit sphere pushed out toward a cube (k = how square; higher is squarer). */
function roundedBox(three: typeof T, hx: number, hy: number, hz: number, k = 6): T.BufferGeometry {
  const g = new three.SphereGeometry(1, 56, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = (Math.abs(x) ** k + Math.abs(y) ** k + Math.abs(z) ** k) ** (1 / k);
    p.setXYZ(i, (x / n) * hx, (y / n) * hy, (z / n) * hz);
  }
  g.computeVertexNormals();
  return g;
}

/** A mitochondrion: a capsule body with a folded inner membrane (the cristae) showing through. */
function mitochondrion(k: Kit, at: V3, rot: V3, scale = 1): T.Group {
  const { three } = k;
  const g = new three.Group();
  const body = new three.Mesh(new three.CapsuleGeometry(0.11, 0.3, 8, 18), k.glass("#E8803A", 0.55));
  g.add(body);
  const zig: V3[] = [];
  for (let i = 0; i < 9; i++) zig.push([(i % 2 ? 0.06 : -0.06), -0.2 + i * 0.05, 0]);
  g.add(new three.Mesh(tube(three, zig, 0.022), k.glossy("#B8481C")));
  const zig2: V3[] = [];
  for (let i = 0; i < 9; i++) zig2.push([0, -0.2 + i * 0.05, i % 2 ? 0.06 : -0.06]);
  g.add(new three.Mesh(tube(three, zig2, 0.022), k.glossy("#B8481C")));
  g.position.set(...at);
  g.rotation.set(...rot);
  g.scale.setScalar(scale);
  return g;
}

/** The nucleus: a lightly see-through sphere with a dark nucleolus inside. */
function nucleus(k: Kit, at: V3, r: number): T.Object3D[] {
  const shell = k.ell([r, r, r], at, k.glass("#8E7CC3", 0.62));
  const core = k.ell([r * 0.34, r * 0.34, r * 0.34], [at[0] + r * 0.2, at[1] + r * 0.08, at[2] + r * 0.2], k.glossy("#4B3A86"));
  const chromatin = new k.three.Mesh(tube(k.three, [[at[0] - r * 0.4, at[1] + r * 0.2, at[2]], [at[0] - r * 0.1, at[1] - r * 0.3, at[2] + r * 0.2], [at[0] + r * 0.3, at[1] - r * 0.1, at[2] - r * 0.3], [at[0] + r * 0.1, at[1] + r * 0.4, at[2] - r * 0.1]], r * 0.05), k.glossy("#5B4A9C"));
  return [shell, core, chromatin];
}

export function buildPlantCell(three: typeof T, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);

  // the cell wall: a stiff, squared-off box, see-through
  const wall = new three.Mesh(roundedBox(three, 1.9, 1.3, 1.3), k.glass("#7FBF6A", 0.2));
  wall.renderOrder = 2;
  k.put("cell-wall", [1.7, 1.0, 0.9], [wall]);
  // the membrane: a thin skin just inside the wall
  const skin = new three.Mesh(roundedBox(three, 1.8, 1.2, 1.2), k.glass("#F2B5C0", 0.16));
  skin.renderOrder = 2;
  k.put("cell-membrane", [1.6, -0.9, 0.9], [skin]);

  // the big central vacuole
  k.put("vacuole", [-0.35, 0, 0.3], [k.ell([1.05, 0.72, 0.72], [-0.35, 0, 0], k.glass("#8EC6F2", 0.5))]);

  k.put("nucleus", [1.1, 0.15, 0.15], nucleus(k, [1.1, 0.15, 0.15], 0.42));

  // chloroplasts: flat green ovals with stacks of discs (grana) inside
  const cp = (at: V3, rz: number): T.Group => {
    const g = new three.Group();
    g.add(k.ell([0.3, 0.15, 0.18], [0, 0, 0], k.glass("#3FA34D", 0.7)));
    for (let i = -1; i <= 1; i++) for (let s = 0; s < 3; s++) g.add(new three.Mesh(new three.CylinderGeometry(0.045, 0.045, 0.014, 14), k.glossy("#1F6B33")).translateX(i * 0.12).translateY(-0.03 + s * 0.03));
    g.position.set(...at);
    g.rotation.z = rz;
    return g;
  };
  k.put("chloroplast", [0.1, 1.0, 0.4], [cp([0.1, 1.0, 0.4], 0.15), cp([-1.35, -0.95, 0.35], -0.2), cp([1.0, -0.9, -0.3], 0.1), cp([-0.5, 0.95, -0.6], -0.1)]);

  k.put("mitochondrion", [1.35, -0.45, 0.6], [
    mitochondrion(k, [1.35, -0.45, 0.6], [0, 0, 1.2]),
    mitochondrion(k, [-1.55, 0.45, -0.4], [0.4, 0, 0.5]),
    mitochondrion(k, [0.35, -1.0, 0.25], [0, 0.5, 1.5]),
  ]);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}

export function buildAnimalCell(three: typeof T, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);

  // the membrane: a thin, flexible, round-ish skin
  const mem = k.ell([1.9, 1.35, 1.3], [0, 0, 0], k.glass("#F2A6B5", 0.2));
  mem.renderOrder = 2;
  k.put("cell-membrane", [1.6, 0.9, 0.5], [mem, k.ell([1.84, 1.3, 1.25], [0, 0, 0], k.glass("#FFD3DB", 0.1))]);

  k.put("nucleus", [0.25, 0.1, 0], nucleus(k, [0.25, 0.1, 0], 0.62));

  // the endoplasmic reticulum: folded tubes wrapped round the nucleus
  const er: T.Object3D[] = [];
  for (let ring = 0; ring < 5; ring++) {
    const lat = -0.55 + ring * 0.27, rr = Math.sqrt(Math.max(0.05, 1 - lat * lat)) * 0.88;
    const pts: V3[] = [];
    for (let i = 0; i < 9; i++) {
      const a = -1.1 + i * 0.27 + ring * 0.35;
      const w = rr + (i % 2 ? 0.07 : -0.03);
      pts.push([0.25 + Math.cos(a) * w, 0.1 + lat * 0.62 + (i % 2 ? 0.05 : -0.05), Math.sin(a) * w]);
    }
    er.push(new three.Mesh(tube(three, pts, 0.045), k.glossy("#C9A0DC")));
  }
  k.put("endoplasmic-reticulum", [0.25, 0.7, 0.85], er);

  // the Golgi body: a stack of curved, flattened sacs
  const golgi: T.Object3D[] = [];
  for (let i = 0; i < 5; i++) golgi.push(k.ell([0.5 - Math.abs(i - 2) * 0.05, 0.05, 0.26], [-1.1, -0.55 + i * 0.11, 0.35 + Math.abs(i - 2) * 0.03], k.glossy("#F4C45A"), [0, 0, 0.18 - i * 0.02]));
  k.put("golgi-body", [-1.1, -0.35, 0.45], golgi);

  k.put("mitochondrion", [1.1, -0.55, 0.5], [
    mitochondrion(k, [1.1, -0.55, 0.5], [0, 0, 1.1], 1.1),
    mitochondrion(k, [-0.9, 0.7, 0.35], [0.4, 0, 0.4], 1.1),
    mitochondrion(k, [1.15, 0.65, -0.55], [0, 0.6, 1.4], 1.1),
    mitochondrion(k, [-0.3, -0.85, -0.5], [0.3, 0.2, 0.9], 1.1),
  ]);

  const ly = (at: V3) => [k.ell([0.13, 0.13, 0.13], at, k.glossy("#7BC96F")), k.ell([0.05, 0.05, 0.05], [at[0] + 0.03, at[1] + 0.03, at[2] + 0.05], k.glossy("#2E7D32"))];
  k.put("lysosome", [-1.3, 0.35, 0.3], [...ly([-1.3, 0.35, 0.3]), ...ly([-0.2, 1.0, 0.1]), ...ly([0.95, -0.15, 0.85])]);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}
