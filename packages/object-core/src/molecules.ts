import type * as T from "three";
import { kit } from "./cells3d";
import type { BuiltObject, Palette } from "./types";

/**
 * Molecules built from a table of atoms and bonds. Each molecule is a short table: which atoms, where they sit (worked out from the usual
 * bond lengths and angles, in angstroms), and which atoms are joined by a single, double or triple bond. One builder draws any table the
 * same way: a ball for each atom (the colours chemists use: hydrogen white, carbon dark grey, nitrogen blue, oxygen red) and a stick for each
 * bond (a double bond is two sticks side by side). The parts are the elements plus the bonds. Nothing here is a model's guess: the positions
 * come from the numbers below, and a test measures the angles on the finished mesh.
 */
type V3 = [number, number, number];
type Element = "H" | "C" | "N" | "O";

export interface MolAtom { el: Element; at: V3 }
export interface MolBond { a: number; b: number; order: 1 | 2 | 3 }
export interface MolDef { id: string; atoms: MolAtom[]; bonds: MolBond[]; view: [number, number] }

const ELEMENT: Record<Element, { part: string; radius: number; colour: string }> = {
  H: { part: "hydrogen", radius: 0.3, colour: "#C9D1DC" }, // pale grey-blue: pure white would blow out under the lights
  C: { part: "carbon", radius: 0.46, colour: "#3C3C3C" },
  N: { part: "nitrogen", radius: 0.43, colour: "#3050F8" },
  O: { part: "oxygen", radius: 0.41, colour: "#E8252A" },
};

const rad = (d: number) => (d * Math.PI) / 180;
const round = (n: number) => Math.round(n * 1e4) / 1e4;
const unit = (v: V3): V3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const scale = (v: V3, k: number): V3 => [round(v[0] * k), round(v[1] * k), round(v[2] * k)];

/** The usual bond lengths (angstroms) and angles (degrees) these molecules are drawn from. */
const FACTS = {
  OH: 0.96, HOH: 104.5, // water
  CO: 1.16, // carbon dioxide: the two C=O bonds, in a straight line
  CH: 1.09, // methane: the four H point to the corners of a tetrahedron (109.5 degrees apart)
  NH: 1.01, HNH: 106.7, // ammonia: a shallow pyramid
  OO: 1.21, // oxygen gas: a double bond
  HH: 0.74, // hydrogen gas
} as const;

function water(): MolDef {
  const half = rad(FACTS.HOH / 2);
  const h = (s: 1 | -1): V3 => [round(s * FACTS.OH * Math.sin(half)), round(-FACTS.OH * Math.cos(half)), 0];
  return { id: "water-molecule", view: [-18, 10], atoms: [{ el: "O", at: [0, 0, 0] }, { el: "H", at: h(1) }, { el: "H", at: h(-1) }], bonds: [{ a: 0, b: 1, order: 1 }, { a: 0, b: 2, order: 1 }] };
}

function carbonDioxide(): MolDef {
  return { id: "carbon-dioxide", view: [-18, 10], atoms: [{ el: "C", at: [0, 0, 0] }, { el: "O", at: [FACTS.CO, 0, 0] }, { el: "O", at: [-FACTS.CO, 0, 0] }], bonds: [{ a: 0, b: 1, order: 2 }, { a: 0, b: 2, order: 2 }] };
}

function methane(): MolDef {
  const dirs: V3[] = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  return {
    id: "methane",
    view: [-25, 18],
    atoms: [{ el: "C", at: [0, 0, 0] }, ...dirs.map((d) => ({ el: "H" as const, at: scale(unit(d), FACTS.CH) }))],
    bonds: [1, 2, 3, 4].map((b) => ({ a: 0, b, order: 1 as const })),
  };
}

function ammonia(): MolDef {
  // three hydrogens below the nitrogen, equally spaced round the vertical axis; cos(HNH) = (3 cos^2(t) - 1) / 2 gives the angle t from the axis
  const cosT = Math.sqrt((2 * Math.cos(rad(FACTS.HNH)) + 1) / 3);
  const t = Math.acos(cosT);
  const h = (i: number): V3 => [round(FACTS.NH * Math.sin(t) * Math.cos(rad(120 * i))), round(-FACTS.NH * cosT), round(FACTS.NH * Math.sin(t) * Math.sin(rad(120 * i)))];
  return { id: "ammonia", view: [-25, 14], atoms: [{ el: "N", at: [0, 0, 0] }, { el: "H", at: h(0) }, { el: "H", at: h(1) }, { el: "H", at: h(2) }], bonds: [1, 2, 3].map((b) => ({ a: 0, b, order: 1 as const })) };
}

function oxygenGas(): MolDef {
  return { id: "oxygen-molecule", view: [-18, 10], atoms: [{ el: "O", at: [-FACTS.OO / 2, 0, 0] }, { el: "O", at: [FACTS.OO / 2, 0, 0] }], bonds: [{ a: 0, b: 1, order: 2 }] };
}

function hydrogenGas(): MolDef {
  return { id: "hydrogen-molecule", view: [-18, 10], atoms: [{ el: "H", at: [-FACTS.HH / 2, 0, 0] }, { el: "H", at: [FACTS.HH / 2, 0, 0] }], bonds: [{ a: 0, b: 1, order: 1 }] };
}


/**
 * beta-D-glucopyranose, C6H12O6, in the chair form most of it is in. Viewed from above, the ring runs clockwise O5, C1, C2, C3, C4, C5, with
 * the ring carbons alternately a little up and a little down (a chair). In this form every hydroxyl group and the CH2OH group stick out to
 * the side (equatorial) and the ring hydrogens point straight up or down (axial). Same builder as the small molecules: only the table is long.
 */
function glucose(): MolDef {
  const atoms: MolAtom[] = [];
  const bonds: MolBond[] = [];
  const add = (el: Element, at: V3): number => atoms.push({ el, at: scale(at, 1) }) - 1;
  const bond = (a: number, b: number) => bonds.push({ a, b, order: 1 });
  const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  /** Three directions at the tetrahedral angle from `d` (pointing away from the parent), spaced evenly round it, starting at `phase` degrees. */
  const fan = (d: V3, phase: number): V3[] => {
    const ref: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = unit(cross(d, ref));
    const v = unit(cross(d, u));
    const cosA = Math.cos(rad(109.5)), sinA = Math.sin(rad(109.5));
    return [0, 1, 2].map((i) => {
      const t = rad(phase + 120 * i);
      return unit([cosA * d[0] + sinA * (Math.cos(t) * u[0] + Math.sin(t) * v[0]), cosA * d[1] + sinA * (Math.cos(t) * u[1] + Math.sin(t) * v[1]), cosA * d[2] + sinA * (Math.cos(t) * u[2] + Math.sin(t) * v[2])]);
    });
  };

  // ring: atom k sits at angle ANG[k] (degrees, from above), height SIGN[k] * 0.25. Order: C1, C2, C3, C4, C5, O5.
  const ANG = [0, -60, -120, 180, 120, 60];
  const SIGN = [-1, 1, -1, 1, -1, 1];
  const RHO = 1.44, RISE = 0.25;
  // the ring oxygen sits a little nearer the middle (1.21), which makes its two C-O bonds the usual 1.43 angstroms rather than the C-C length
  const ringAt = (k: number): V3 => {
    const rho = k === 5 ? 1.21 : RHO;
    return [round(rho * Math.cos(rad(ANG[k]))), round(rho * Math.sin(rad(ANG[k]))), round(SIGN[k] * RISE)];
  };
  const out = (k: number): V3 => [Math.cos(rad(ANG[k])), Math.sin(rad(ANG[k])), 0];
  const tangent = (k: number): V3 => [-Math.sin(rad(ANG[k])), Math.cos(rad(ANG[k])), 0];
  // equatorial: outward and tilted against the ring's own up or down; axial: straight along the ring's own up or down
  const equatorial = (k: number): V3 => unit([out(k)[0] * Math.cos(rad(19.5)), out(k)[1] * Math.cos(rad(19.5)), -SIGN[k] * Math.sin(rad(19.5))]);
  const axial = (k: number): V3 => [0, 0, SIGN[k]];

  const C = [0, 1, 2, 3, 4].map((k) => add("C", ringAt(k)));
  const O5 = add("O", ringAt(5));
  const ring = [...C, O5];
  for (let k = 0; k < 6; k++) bond(ring[k], ring[(k + 1) % 6]);

  const hydroxyl = (parent: number, parentPos: V3, dir: V3, k: number) => {
    const o = add("O", plus(parentPos, dir, 1.43));
    bond(parent, o);
    // the hydroxyl hydrogen leans sideways along the ring edge, about 109 degrees from the C-O bond
    const t = tangent(k);
    const h = add("H", plus(atoms[o].at, unit([Math.cos(rad(109)) * dir[0] + Math.sin(rad(109)) * t[0], Math.cos(rad(109)) * dir[1] + Math.sin(rad(109)) * t[1], Math.cos(rad(109)) * dir[2] + Math.sin(rad(109)) * t[2]]), 0.96));
    bond(o, h);
  };
  const ringH = (k: number) => {
    const h = add("H", plus(ringAt(k), axial(k), 1.09));
    bond(ring[k], h);
  };

  // C1 to C4 each carry one hydroxyl (equatorial) and one hydrogen (axial)
  for (const k of [0, 1, 2, 3]) {
    hydroxyl(ring[k], ringAt(k), equatorial(k), k);
    ringH(k);
  }
  // C5 carries the CH2OH group (equatorial) and a hydrogen (axial)
  const c6dir = equatorial(4);
  const c6pos = plus(ringAt(4), c6dir, 1.52);
  const c6 = add("C", c6pos);
  bond(ring[4], c6);
  ringH(4);
  const arms = fan(c6dir, 30);
  const o6 = add("O", plus(c6pos, arms[0], 1.43));
  bond(c6, o6);
  const h6o = add("H", plus(atoms[o6].at, unit(plus(arms[0], tangent(4), 0.9)), 0.96));
  bond(o6, h6o);
  for (const a of [arms[1], arms[2]]) {
    const h = add("H", plus(c6pos, a, 1.09));
    bond(c6, h);
  }
  return { id: "glucose", view: [-20, 22], atoms, bonds };
}

export const MOLECULES: MolDef[] = [water(), carbonDioxide(), methane(), ammonia(), oxygenGas(), hydrogenGas(), glucose()];

/** The parts of a molecule: each element in the order it first appears, then the bonds. */
export const partsOf = (m: MolDef): string[] => [...new Set(m.atoms.map((a) => ELEMENT[a.el].part)), "bonds"];
export const moleculeById = (id: string): MolDef | undefined => MOLECULES.find((m) => m.id === id);

export function buildMolecule(three: typeof T, def: MolDef, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);

  const parts = new Map<string, { atoms: T.Object3D[]; first: V3 }>();
  for (const a of def.atoms) {
    const e = ELEMENT[a.el];
    const entry = parts.get(e.part) ?? { atoms: [], first: a.at };
    entry.atoms.push(k.ell([e.radius, e.radius, e.radius], a.at, k.glossy(e.colour, { roughness: 0.3, clearcoat: 0.7 })));
    parts.set(e.part, entry);
  }
  for (const [id, entry] of parts) {
    // the label and any flow point at the first atom of the kind, a real atom (the average of the atoms can sit on a different one)
    k.put(id, entry.first, entry.atoms);
  }

  // a stick between two atom centres; a double or triple bond is two or three thinner sticks side by side
  const bondMat = k.glossy("#C9CED6", { roughness: 0.35, clearcoat: 0.5, metalness: 0.2 });
  const sticks: T.Object3D[] = [];
  let firstBond: V3 = [0, 0, 0];
  for (const b of def.bonds) {
    const p = new three.Vector3(...def.atoms[b.a].at);
    const q = new three.Vector3(...def.atoms[b.b].at);
    const dir = q.clone().sub(p);
    const len = dir.length();
    dir.normalize();
    const side = new three.Vector3().crossVectors(dir, Math.abs(dir.z) < 0.9 ? new three.Vector3(0, 0, 1) : new three.Vector3(1, 0, 0)).normalize();
    const radius = b.order === 1 ? 0.085 : b.order === 2 ? 0.06 : 0.05;
    const gap = b.order === 2 ? 0.1 : 0.13;
    for (let i = 0; i < b.order; i++) {
      const off = side.clone().multiplyScalar((i - (b.order - 1) / 2) * gap * 2);
      const stick = new three.Mesh(new three.CylinderGeometry(radius, radius, len, 18), bondMat);
      stick.position.copy(p.clone().add(q).multiplyScalar(0.5).add(off));
      stick.quaternion.setFromUnitVectors(new three.Vector3(0, 1, 0), dir);
      sticks.push(stick);
    }
    if (sticks.length === b.order) firstBond = [round((p.x + q.x) / 2), round((p.y + q.y) / 2), round((p.z + q.z) / 2)];
  }
  k.put("bonds", firstBond, sticks);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}
