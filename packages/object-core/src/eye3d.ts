import type * as T from "three";
import { kit } from "./cells3d";
import { tube } from "./heart3d";
import type { BuiltObject, Palette } from "./types";

/**
 * A human eye built from maths: a see-through eyeball with the cornea bulging at the front, the coloured iris with the pupil in it, the lens
 * behind it held by the ciliary muscle, the jelly (vitreous humour) filling the back, the retina lining the back wall and the optic nerve
 * leaving behind. The front of the eye faces the viewer's way (+z); turn it to see it from the side. Same rules as the other objects:
 * deterministic, tagged parts, nothing from a model, and the order from front to back is checked on the finished mesh.
 */
export const EYE_PARTS = ["sclera", "cornea", "iris", "pupil", "lens", "ciliary-muscle", "vitreous-humour", "retina", "optic-nerve"] as const;

export function buildEye(three: typeof T, _palette: Palette): BuiltObject {
  const k = kit(three);
  const base = new three.Group();
  k.root.add(base);
  // built with the front along +y, then turned so the front faces +z
  k.root.rotation.x = Math.PI / 2;
  const R = 1.2;

  // the white of the eye: a see-through shell with the front left open for the cornea
  const open = 0.55; // angle from the front where the shell stops
  const sclera = new three.Mesh(new three.SphereGeometry(R, 72, 54, 0, Math.PI * 2, open, Math.PI - open), k.glass("#F1ECE2", 0.34));
  sclera.renderOrder = 1;
  k.put("sclera", [R, 0, 0], [sclera]);

  // the cornea: a clear dome, a smaller sphere than the eyeball, through the rim of the opening
  const rimR = R * Math.sin(open), rimY = R * Math.cos(open), cr = 0.8;
  const cy = rimY - Math.sqrt(cr * cr - rimR * rimR);
  const cornea = new three.Mesh(new three.SphereGeometry(cr, 56, 28, 0, Math.PI * 2, 0, Math.asin(rimR / cr)), k.glass("#CFE6F4", 0.42));
  cornea.position.y = cy;
  cornea.renderOrder = 2;
  k.put("cornea", [0, cy + cr, 0], [cornea]);

  // the iris: a coloured ring just behind the cornea; the pupil is the dark opening in its middle
  const irisY = 0.8;
  const iris = new three.Mesh(new three.RingGeometry(0.22, 0.62, 56), k.glossy("#4F83B8", { side: three.DoubleSide, roughness: 0.5 }));
  iris.rotation.x = -Math.PI / 2;
  iris.position.y = irisY;
  k.put("iris", [0.42, irisY, 0], [iris]);
  const pupil = new three.Mesh(new three.CircleGeometry(0.22, 40), k.glossy("#0A0A10", { side: three.DoubleSide, roughness: 0.9 }));
  pupil.rotation.x = -Math.PI / 2;
  pupil.position.y = irisY - 0.005;
  k.put("pupil", [0, irisY, 0], [pupil]);

  // the lens: a clear, curved-both-sides disc (thicker in the middle) behind the pupil, held by a ring of muscle
  const lensY = 0.52;
  const lens = new three.Mesh(new three.SphereGeometry(1, 48, 32), k.glass("#F2E6A6", 0.62));
  lens.scale.set(0.43, 0.2, 0.43);
  lens.position.y = lensY;
  k.put("lens", [0, lensY, 0], [lens]);
  const muscle = new three.Mesh(new three.TorusGeometry(0.58, 0.075, 16, 48), k.glossy("#B5523B", { roughness: 0.5 }));
  muscle.rotation.x = Math.PI / 2;
  muscle.position.y = lensY;
  k.put("ciliary-muscle", [0.58, lensY, 0], [muscle]);

  // the jelly that fills the eye behind the lens
  const jelly = new three.Mesh(new three.SphereGeometry(R * 0.93, 48, 36, 0, Math.PI * 2, 0.9, Math.PI - 0.9), k.glass("#BFD9F0", 0.13));
  jelly.renderOrder = 0;
  k.put("vitreous-humour", [0, -0.2, R * 0.6], [jelly]);

  // the retina: a thin lining on the inside of the back wall
  const retina = new three.Mesh(new three.SphereGeometry(R * 0.965, 64, 40, 0, Math.PI * 2, 1.95, Math.PI - 1.95), k.glossy("#D96B57", { side: three.DoubleSide, roughness: 0.55 }));
  k.put("retina", [R * 0.5, -R * 0.62, 0], [retina]);

  // the optic nerve: leaves the back, a little to the nose side
  const nerve = new three.Mesh(tube(three, [[0.3, -1.1, 0], [0.38, -1.6, 0], [0.45, -2.3, 0]], 0.14), k.glossy("#E9D9A2", { roughness: 0.5 }));
  k.put("optic-nerve", [0.4, -1.8, 0], [nerve]);

  const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 99); // shown whole
  return { root: k.root, base, parts: k.parts, cutPlane, planes: k.planes };
}
