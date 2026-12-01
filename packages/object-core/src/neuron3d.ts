import type * as T from "three";
import { kit } from "./cells3d";
import { tube } from "./heart3d";
import type { BuiltObject, Palette } from "./types";

/**
 * A nerve cell (neuron) built from maths: a cell body with its nucleus, branching dendrites that receive signals on the left, one long axon
 * that carries them to the right, wrapped in a fatty myelin sheath made of separate segments with small gaps between (the nodes of Ranvier),
 * and branching axon terminals at the far end. A signal travels left to right: dendrites, cell body, axon, terminals. Deterministic, tagged
 * parts, nothing from a model; the order along the cell and the gaps in the sheath are checked on the finished mesh.
 */
export const NEURON_PARTS = ["dendrites", "cell-body", "nucleus", "axon", "myelin-sheath", "axon-terminals"] as const;

type V3 = [number, number, number];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

export function buildNeuron(three: typeof T, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);
  const soma: V3 = [-2.8, 0, 0];

  // the cell body, see-through so the nucleus shows
  const body = k.ell([0.55, 0.5, 0.5], soma, k.glass("#E9A8B8", 0.55));
  k.put("cell-body", soma, [body]);
  const nucleus = k.ell([0.22, 0.22, 0.22], add(soma, [0.03, 0.02, 0.05]), k.glossy("#6B4C9A"));
  k.put("nucleus", add(soma, [0.03, 0.02, 0.05]), [nucleus]);

  // dendrites: five stems that leave the left side, each splitting in two
  const stems: V3[] = [[-1, 0.8, 0.2], [-1, -0.8, 0.1], [-0.35, 1, 0.3], [-0.35, -1, -0.2], [-1, 0.05, -0.9]];
  const dMat = k.glossy("#D9849A", { roughness: 0.5 });
  const dendrites: T.Object3D[] = [];
  for (const d of stems) {
    const len = Math.hypot(...d);
    const dir: V3 = [d[0] / len, d[1] / len, d[2] / len];
    const start = add(soma, dir, 0.5);
    const mid = add(start, dir, 0.7);
    dendrites.push(new three.Mesh(tube(three, [start, add(start, dir, 0.35), mid], 0.06), dMat));
    // two branches, turned either side of the stem
    for (const turn of [-0.7, 0.7]) {
      const side: V3 = [-dir[1] * turn, dir[0] * turn, dir[2] * 0.2];
      const tip = add(add(mid, dir, 0.45), side, 0.55);
      dendrites.push(new three.Mesh(tube(three, [mid, add(mid, [dir[0] + side[0] * 0.4, dir[1] + side[1] * 0.4, dir[2]], 0.25), tip], 0.04), dMat));
    }
  }
  k.put("dendrites", add(soma, [-1.2, 1.1, 0.2]), dendrites);

  // the axon: one long thin fibre to the right
  const axonStart: V3 = [-2.3, 0, 0], axonEnd: V3 = [3.1, 0, 0];
  k.put("axon", [0.4, 0, 0], [new three.Mesh(tube(three, [axonStart, [-0.5, 0.06, 0], [1.2, -0.05, 0], axonEnd], 0.07), k.glossy("#F2D27A", { roughness: 0.45 }))]);

  // the myelin sheath: five wrapped segments with gaps between them
  const sheathMat = k.glass("#F4F0E6", 0.78);
  const segments: T.Object3D[] = [];
  for (let i = 0; i < 5; i++) {
    const seg = new three.Mesh(new three.CapsuleGeometry(0.17, 0.5, 8, 24), sheathMat);
    seg.rotation.z = Math.PI / 2; // lie along x
    seg.position.set(-1.4 + i * 0.95, 0, 0);
    segments.push(seg);
  }
  k.put("myelin-sheath", [-1.4, 0, 0], segments);

  // the axon terminals: the fibre branches at its end, each branch finishing in a small bulb
  const tMat = k.glossy("#F2D27A", { roughness: 0.45 }), bulbMat = k.glossy("#F28B5A", { roughness: 0.4, clearcoat: 0.6 });
  const terminals: T.Object3D[] = [];
  for (const [dy, dz] of [[0.6, 0.25], [0.25, -0.5], [-0.35, 0.45], [-0.65, -0.2]] as const) {
    const tip: V3 = [3.95, dy, dz];
    terminals.push(new three.Mesh(tube(three, [axonEnd, [3.45, dy * 0.4, dz * 0.4], tip], 0.05), tMat));
    terminals.push(k.ell([0.12, 0.12, 0.12], tip, bulbMat));
  }
  k.put("axon-terminals", [3.95, 0.6, 0.25], terminals);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}
