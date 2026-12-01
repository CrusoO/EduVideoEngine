import type * as T from "three";
import { kit } from "./cells3d";
import { fbm, tube } from "./heart3d";
import type { BuiltObject, Palette } from "./types";

/**
 * A human kidney built from maths, drawn as a see-through bean so the inside shows: the outer cortex, eight cone-shaped pyramids of medulla
 * pointing in toward the renal pelvis (the funnel that collects urine), the ureter leaving downward, and the renal artery and renal vein
 * entering at the notch on the inner edge. Deterministic, tagged parts, nothing from a model; what is inside what, and which way the tubes
 * run, is checked on the finished mesh.
 */
export const KIDNEY_PARTS = ["cortex", "medulla", "renal-pelvis", "ureter", "renal-artery", "renal-vein"] as const;

type V3 = [number, number, number];

export function buildKidney(three: typeof T, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);

  // the bean: a stretched ball with a notch pressed into the inner (left) side, and a little natural unevenness
  const g = new three.SphereGeometry(1, 64, 48);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 1.0, y = p.getY(i) * 1.55, z = p.getZ(i) * 0.75;
    const notch = Math.exp(-(y * y) / 0.35) * Math.exp(-((z * z) / 0.5)) * Math.max(0, -x - 0.2);
    x += notch * 1.25 * (x < 0 ? 1 : 0);
    const bump = (fbm(x * 2 + 1.3, y * 2, z * 2) - 0.5) * 0.06;
    p.setXYZ(i, x * (1 + bump), y * (1 + bump), z * (1 + bump));
  }
  g.computeVertexNormals();
  const cortex = new three.Mesh(g, k.glass("#C4573F", 0.5));
  cortex.renderOrder = 1;
  k.put("cortex", [0.7, 0.6, 0.3], [cortex]);

  // eight pyramids of medulla, arranged in an arc round the pelvis, their points toward it
  const medulla: T.Object3D[] = [];
  const mMat = k.glossy("#7F2F28", { roughness: 0.55 });
  for (let i = 0; i < 8; i++) {
    const a = -1.1 + (i * 2.2) / 7; // the arc round the pelvis, from the top to the bottom
    const cone = new three.Mesh(new three.ConeGeometry(0.2, 0.62, 20), mMat);
    const dir = new three.Vector3(Math.cos(a) * 0.45 + 0.65, Math.sin(a) * 1.0, 0).normalize();
    const pos = new three.Vector3(-0.2 + Math.cos(a) * 0.5, Math.sin(a) * 0.95, 0).add(new three.Vector3(0.15, 0, 0));
    cone.position.copy(pos);
    cone.quaternion.setFromUnitVectors(new three.Vector3(0, 1, 0), dir.clone().multiplyScalar(-1)); // the point faces the pelvis
    medulla.push(cone);
  }
  k.put("medulla", [0.15, 0.95, 0], medulla);

  // the pelvis: a funnel in the notch, narrowing into the ureter
  const pelvis = new three.Mesh(new three.ConeGeometry(0.34, 0.7, 28), k.glossy("#F2D27A", { roughness: 0.4 }));
  pelvis.position.set(-0.2, -0.1, 0);
  pelvis.rotation.z = Math.PI; // wide end up, narrow end down
  k.put("renal-pelvis", [-0.2, -0.1, 0], [pelvis]);

  // the ureter runs down from the pelvis
  k.put("ureter", [-0.2, -1.9, 0], [new three.Mesh(tube(three, [[-0.2, -0.4, 0], [-0.2, -1.3, 0], [-0.12, -2.4, 0], [-0.08, -3.1, 0]], 0.09), k.glossy("#E8D9A0", { roughness: 0.5 }))]);

  // the artery brings blood in and the vein takes it out, both at the notch
  const artery: V3[] = [[-1.5, 0.45, 0.2], [-0.95, 0.35, 0.15], [-0.45, 0.2, 0.1]];
  const vein: V3[] = [[-1.5, -0.1, -0.2], [-0.95, -0.05, -0.15], [-0.45, 0, -0.1]];
  k.put("renal-artery", [-1.2, 0.4, 0.18], [new three.Mesh(tube(three, artery, 0.095), k.glossy("#D32F2F", { roughness: 0.4 }))]);
  k.put("renal-vein", [-1.2, -0.08, -0.18], [new three.Mesh(tube(three, vein, 0.125), k.glossy("#3F6FD1", { roughness: 0.4 }))]);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}
