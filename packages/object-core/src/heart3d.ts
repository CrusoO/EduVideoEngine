import type * as T from "three";
import type { BuiltObject, Palette } from "./types";

/**
 * A realistic 3D heart, built from maths: a tapered, slightly flattened ventricle mass with the groove between the two ventricles,
 * lumpy atria, the aorta with its arch and branches, the pulmonary trunk and the great veins, and coronary vessels lying on the surface.
 * Pure construction (no renderer, no DOM needed beyond an optional bump texture), deterministic: the same call gives the same mesh.
 *
 * Parts, in the names the scene uses: right-atrium, right-ventricle, left-atrium, left-ventricle, aorta, pulmonary-artery, vena-cava.
 * Colours are realistic on purpose (they are not the theme's); glow and the cut still come from the viewer.
 */
export const HEART_PARTS = ["right-atrium", "right-ventricle", "left-atrium", "left-ventricle", "aorta", "pulmonary-artery", "vena-cava"] as const;

const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number, z: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi), w = s(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), l(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
    l(l(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), l(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}
export const fbm = (x: number, y: number, z: number) => vnoise(x, y, z) * 0.55 + vnoise(x * 2.1, y * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3, z * 4.3) * 0.15;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Radius of the ventricle mass at height y (1 top to -1 apex) and angle th. The left side (+x) is the bigger one. */
export function bodyRadius(y: number, th: number): number {
  let r = 0.98 * Math.sqrt(Math.max(0, 1 - y * y)) * (0.78 + 0.22 * y);
  r *= 1 + 0.17 * Math.cos(th);
  const d = th - (1.32 + 0.1 * (1 - y));
  r *= 1 - 0.055 * Math.exp(-(d * d) / 0.025) * smooth(-0.9, 0.2, y);
  return r;
}
export function bodyPoint(y: number, th: number, k = 1): [number, number, number] {
  const r = bodyRadius(y, th) * k;
  return [r * Math.cos(th), y * 1.1, r * Math.sin(th) * 0.82];
}

interface Grid {
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  idx: number[];
}

function bodyGrid(three: typeof T): Grid {
  const U = GRID_U, V = GRID_V;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const muscle = new three.Color("#B3262E"), deep = new three.Color("#6E111B"), fat = new three.Color("#D8A650"), pale = new three.Color("#CF4A4C"), c = new three.Color();
  for (let i = 0; i <= U; i++) {
    const y = 1 - (2 * i) / U;
    for (let j = 0; j <= V; j++) {
      const th = (j / V) * Math.PI * 2;
      const [x, py, z] = bodyPoint(y, th);
      pos.push(x, py, z);
      uv.push(j / V, i / U);
      const n = fbm(x * 2.4, py * 2.4, z * 2.4);
      c.copy(muscle).lerp(pale, 0.35 * smooth(0.2, 1, n));
      c.lerp(deep, 0.55 * smooth(-0.1, -1, y) + 0.12 * (1 - n));
      const groove = Math.exp(-Math.pow(th - (1.32 + 0.1 * (1 - y)), 2) / 0.012) * smooth(-0.8, 0.3, y);
      c.lerp(fat, Math.min(0.85, smooth(0.5, 0.95, y) * smooth(0.4, 0.75, n) + 0.9 * groove));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < U; i++)
    for (let j = 0; j < V; j++) {
      const a = i * (V + 1) + j, b = a + V + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  // normals from the whole surface, so the two ventricles shade as one even though they are separate parts
  const g = new three.BufferGeometry();
  g.setAttribute("position", new three.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { pos, nor: Array.from(g.getAttribute("normal").array as ArrayLike<number>), uv, col, idx };
}

/** The right ventricle is the front-right of the heart: from the groove round to the patient's right edge (about 195 degrees). The left ventricle takes the rest, the left side and the back. */
const RIGHT_VENTRICLE_ENDS = 3.4;
const GRID_U = 90;
const GRID_V = 120;

/**
 * One side of the ventricle mass. The split follows the grid cells (two triangles each) along the groove, so the edge between the two
 * ventricles is clean, not ragged: the left ventricle is the cells on the +x side of the groove, round the left side to the back.
 */
function halfGeometry(three: typeof T, grid: Grid, side: "left" | "right"): T.BufferGeometry {
  const keep: number[] = [];
  for (let c = 0; c < GRID_U * GRID_V; c++) {
    const i = Math.floor(c / GRID_V), j = c % GRID_V;
    const y = 1 - (2 * (i + 0.5)) / GRID_U, th = ((j + 0.5) / GRID_V) * Math.PI * 2;
    const left = th < 1.32 + 0.1 * (1 - y) || th > RIGHT_VENTRICLE_ENDS;
    if ((side === "left") !== left) continue;
    const t = c * 6;
    for (let k = 0; k < 6; k++) keep.push(grid.idx[t + k]);
  }
  const g = new three.BufferGeometry();
  g.setAttribute("position", new three.Float32BufferAttribute(grid.pos, 3));
  g.setAttribute("normal", new three.Float32BufferAttribute(grid.nor, 3));
  g.setAttribute("uv", new three.Float32BufferAttribute(grid.uv, 2));
  g.setAttribute("color", new three.Float32BufferAttribute(grid.col, 3));
  g.setIndex(keep);
  return g;
}

export function blob(three: typeof T, rx: number, ry: number, rz: number, base: string, seed: number): T.BufferGeometry {
  const g = new three.SphereGeometry(1, 56, 42);
  const p = g.attributes.position;
  const colors: number[] = [];
  const c = new three.Color(), b = new three.Color(base), dk = new three.Color("#4B1226");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = fbm(x * 1.6 + seed, y * 1.6, z * 1.6);
    const k = 1 + (n - 0.5) * 0.28;
    p.setXYZ(i, x * rx * k, y * ry * k, z * rz * k);
    c.copy(b).lerp(dk, 0.5 * (1 - n));
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new three.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

export function tube(three: typeof T, pts: Array<[number, number, number]>, radius: number): T.BufferGeometry {
  return new three.TubeGeometry(new three.CatmullRomCurve3(pts.map((p) => new three.Vector3(...p))), 48, radius, 20, false);
}

/** A small tileable noise texture for the surface (skipped when there is no canvas, e.g. in tests). */
export function bumpTexture(three: typeof T): T.Texture | null {
  try {
    const s = 128, cv = document.createElement("canvas");
    cv.width = cv.height = s;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const v = fbm(x / 14, y / 14, 3.3) * 255, o = (y * s + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    const t = new three.CanvasTexture(cv);
    t.wrapS = t.wrapT = three.RepeatWrapping;
    t.repeat.set(5, 4);
    return t;
  } catch {
    return null;
  }
}

export function buildHeart(three: typeof T, _palette: Palette): BuiltObject {
  const planes: T.Plane[] = [];
  const bump = bumpTexture(three);
  const mat = (o: T.MeshPhysicalMaterialParameters): T.MeshPhysicalMaterial => {
    const m = new three.MeshPhysicalMaterial({ clippingPlanes: planes, clearcoat: 0.55, clearcoatRoughness: 0.32, roughness: 0.46, ...o });
    m.userData.baseEmissive = m.emissive.getHex();
    m.userData.baseEmissiveIntensity = m.emissiveIntensity;
    return m;
  };
  const surface: T.MeshPhysicalMaterialParameters = { vertexColors: true, ...(bump ? { bumpMap: bump, bumpScale: 1.6 } : {}) };
  const root = new three.Group();
  const base = new three.Group();
  root.add(base);
  const parts = new Map<string, { group: T.Group; anchor: T.Vector3 }>();
  const part = (id: string, anchor: [number, number, number], meshes: T.Mesh[]) => {
    const group = new three.Group();
    for (const m of meshes) {
      m.userData.partId = id;
      group.add(m);
    }
    root.add(group);
    parts.set(id, { group, anchor: new three.Vector3(...anchor) });
  };

  const grid = bodyGrid(three);
  part("left-ventricle", [0.72, -0.15, 0.62], [new three.Mesh(halfGeometry(three, grid, "left"), mat(surface))]);
  part("right-ventricle", [-0.5, -0.3, 0.62], [new three.Mesh(halfGeometry(three, grid, "right"), mat(surface))]);

  const ra = new three.Mesh(blob(three, 0.52, 0.5, 0.42, "#9B3E55", 1.3), mat({ ...surface, roughness: 0.5, clearcoat: 0.4 }));
  ra.position.set(-0.78, 0.82, 0.02);
  part("right-atrium", [-0.98, 0.78, 0.15], [ra]);
  const la = new three.Mesh(blob(three, 0.5, 0.34, 0.3, "#A5445A", 4.7), mat({ ...surface, roughness: 0.5, clearcoat: 0.4 }));
  la.position.set(0.72, 0.84, 0.36);
  la.rotation.z = -0.5;
  part("left-atrium", [0.82, 0.9, 0.5], [la]);

  const art = "#C73B35", ven = "#5B6FB5", pul = "#6E7DBB";
  const vessel = (pts: Array<[number, number, number]>, r: number, color: string) => new three.Mesh(tube(three, pts, r), mat({ color, roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.25 }));
  part("aorta", [0.95, 1.72, -0.2], [
    vessel([[0.14, 0.9, 0.02], [0.18, 1.35, -0.02], [0.3, 1.8, -0.08], [0.62, 2.0, -0.12], [1.0, 1.82, -0.18], [1.1, 1.3, -0.28]], 0.21, art),
    vessel([[0.42, 1.96, -0.1], [0.42, 2.3, -0.1]], 0.095, art),
    vessel([[0.68, 2.0, -0.12], [0.7, 2.34, -0.14]], 0.095, art),
    vessel([[0.9, 1.92, -0.15], [0.98, 2.22, -0.18]], 0.085, art),
  ]);
  part("pulmonary-artery", [-0.62, 1.6, 0.18], [
    vessel([[-0.02, 0.92, 0.38], [-0.12, 1.28, 0.42], [-0.4, 1.55, 0.3], [-0.82, 1.62, 0.12]], 0.19, pul),
    vessel([[-0.4, 1.55, 0.3], [-0.2, 1.8, 0.1], [0.1, 1.95, -0.05]], 0.14, pul),
  ]);
  part("vena-cava", [-0.74, 1.7, -0.12], [
    vessel([[-0.74, 1.05, -0.12], [-0.74, 1.6, -0.12], [-0.74, 2.2, -0.12]], 0.19, ven),
    vessel([[-0.7, 0.4, -0.2], [-0.62, -0.1, -0.3], [-0.55, -0.7, -0.35]], 0.17, ven),
  ]);

  // coronary vessels lie on the surface and belong with the ventricles
  const onSurface = (pairs: Array<[number, number]>, r: number) => {
    const pts = pairs.map(([y, th]) => bodyPoint(y, th, 1.012));
    const fatM = mat({ color: "#E6B560", roughness: 0.55, clearcoat: 0.2 });
    const redM = mat({ color: "#B5202A", roughness: 0.4, clearcoat: 0.5 });
    const a = new three.Mesh(tube(three, pts, r * 1.5), fatM);
    const b = new three.Mesh(tube(three, pts.map((p) => [p[0] * 1.006, p[1] * 1.006, p[2] * 1.006] as [number, number, number]), r), redM);
    return [a, b];
  };
  for (const m of onSurface([[0.8, 1.3], [0.5, 1.34], [0.1, 1.39], [-0.3, 1.43], [-0.65, 1.47], [-0.86, 1.5]], 0.016)) {
    m.userData.partId = "left-ventricle";
    parts.get("left-ventricle")!.group.add(m);
  }
  for (const m of onSurface([[0.8, 0.95], [0.55, 0.72], [0.2, 0.58], [-0.2, 0.64], [-0.55, 0.8]], 0.013)) {
    m.userData.partId = "right-ventricle";
    parts.get("right-ventricle")!.group.add(m);
  }

  root.rotation.z = 0.32; // the apex points to the heart's left, as in the body
  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // nothing to cut: a heart is shown whole
  return { root, base, parts, cutPlane, planes };
}
