import type * as T from "three";
import { FALLBACK_PALETTE, type Palette } from "./types";
import { flowAt, stateAt, type MotionLog, type SceneBeats, type ScriptedState, type V3 } from "./timeline";
import type { ProceduralDef } from "./registry";

/**
 * The render host: builds one object, frames it, and draws its scripted state at any time (ADR 0122). It is the part of the student app's
 * viewer that is the same in a video: grow-in, see-through, glow, pulse, slide, spin, flow beads, and the camera's focus and zoom, all read
 * from `stateAt` (a pure function of time), so frame N is the same whether it is drawn first or last, and on any render page. Dragging,
 * taps and the idle turn are the viewer's own and are not here. The renderer is passed in (anything with `render(scene, camera)`), so the
 * host runs in a test with no GPU; the browser bundle passes a WebGLRenderer.
 */
export interface Renderer { render(scene: T.Scene, camera: T.Camera): void }
export interface Anchor2d { x: number; y: number; behind: boolean }
export interface Host {
  readonly parts: readonly string[];
  /** Draws the state at `t` seconds. Returns it, so a caller can use the beat or the camera. */
  draw(log: MotionLog, scene: SceneBeats, t: number): ScriptedState;
  /** Where each part's anchor falls on the canvas, in pixels from its top left corner, as of the last draw. */
  anchors2d(): Record<string, Anchor2d>;
  /** Turns the object by the viewer's own hand (a drag): added to the scripted turn, so a reviewer can look all round it. Not part of a video. */
  turn(dyaw: number, dpitch: number): void;
  /** Lights these parts, whatever the script says, for a reviewer's pointer. An empty list clears it. Not part of a video. */
  setGlow(ids: readonly string[]): void;
  dispose(): void;
}

const EXTRA_ROLES: Record<string, string> = { bone: "#e8dfcc", tissue: "#e58f8f" };
const roleColor = (tone: string | undefined, palette: Palette): string => (!tone ? palette.neutral : (EXTRA_ROLES[tone] ?? (palette as Record<string, string>)[tone] ?? palette.neutral));

export function createHost(three: typeof T, renderer: Renderer, def: ProceduralDef, size: { w: number; h: number }, palette: Palette = FALLBACK_PALETTE): Host {
  const built = def.build(three, palette);
  const scene = new three.Scene();
  // a small studio: soft sky light, a warm key, a cool fill and a rim from behind
  scene.add(new three.HemisphereLight(0xffffff, 0x556070, 0.55));
  const key = new three.DirectionalLight(0xfff0e0, 1.9);
  key.position.set(4, 6, 5);
  const fill = new three.DirectionalLight(0xbfd4ff, 0.55);
  fill.position.set(-5, 1, 3);
  const rim = new three.DirectionalLight(0xffffff, 0.9);
  rim.position.set(0, 3, -5);
  scene.add(key, fill, rim);

  // the object turns about its own middle and the camera looks at that middle, so a tall or off-centre object is framed properly
  const box = new three.Box3().setFromObject(built.root);
  const centre = box.getCenter(new three.Vector3());
  const radius = box.getBoundingSphere(new three.Sphere()).radius || 3;
  built.root.position.copy(centre).negate();
  const pivot = new three.Group();
  pivot.add(built.root);
  const yaw = (def.view[0] * Math.PI) / 180, pitch = (def.view[1] * Math.PI) / 180;
  pivot.rotation.set(pitch, yaw, 0);
  scene.add(pivot);
  const camera = new three.PerspectiveCamera(40, size.w / size.h, 0.1, 200);
  camera.position.set(0, 0, (radius / Math.sin((camera.fov * Math.PI) / 360)) * 0.85);
  camera.lookAt(0, 0, 0);

  const partIds = [...built.parts.keys()];
  const rootShift = built.root.position;
  const anchorsLocal = new Map<string, V3>([...built.parts].map(([id, p]) => [id, [p.anchor.x + rootShift.x, p.anchor.y + rootShift.y, p.anchor.z + rootShift.z] as V3]));

  // flow beads: rebuilt when the beat changes, positioned from the beat's own clock
  let flowBeat = -2;
  let flows: Array<{ group: T.Group; curve: T.CatmullRomCurve3; speed: number; via: string[]; n: number }> = [];
  const clearFlows = () => {
    for (const f of flows) {
      built.root.remove(f.group);
      f.group.traverse((o) => {
        const m = o as T.Mesh;
        m.geometry?.dispose();
        (m.material as T.Material | undefined)?.dispose();
      });
    }
    flows = [];
  };
  const startFlows = (st: ScriptedState) => {
    clearFlows();
    for (const a of st.flows) {
      const pts = a.via.map((id) => built.parts.get(id)?.anchor).filter((v): v is T.Vector3 => !!v).map((v) => v.clone());
      if (pts.length < 2) continue;
      const group = new three.Group();
      const n = 12;
      const colour = new three.Color(roleColor(a.tone ?? "danger", palette));
      for (let i = 0; i < n; i++) {
        const dot = new three.Mesh(new three.SphereGeometry(radius * 0.04, 10, 8), new three.MeshBasicMaterial({ color: colour, depthTest: false, transparent: true, opacity: 0.95 }));
        dot.renderOrder = 10;
        group.add(dot);
      }
      built.root.add(group);
      flows.push({ group, curve: new three.CatmullRomCurve3(pts), speed: a.speed, via: a.via, n });
    }
  };

  const lookAt = new three.Vector3();
  let handYaw = 0, handPitch = 0;
  let glow = new Set<string>();
  let last: Record<string, Anchor2d> = {};

  return {
    parts: partIds,
    draw(log, sceneBeats, t) {
      const st = stateAt(log, sceneBeats, partIds, anchorsLocal, t);
      pivot.position.set(st.pivotLift[0] * radius, st.pivotLift[1] * radius, st.pivotLift[2] * radius);
      pivot.rotation.set(pitch + handPitch, yaw + st.spin + handYaw, 0);
      if (st.beat !== flowBeat) {
        flowBeat = st.beat;
        startFlows(st);
      }
      for (const [id, p] of built.parts) {
        const shown = st.shown.get(id) ?? 0;
        const grow = shown <= 0 ? 0.0001 : shown >= 1 ? 1 : 1 - Math.pow(1 - shown, 3);
        p.group.visible = shown > 0.001;
        p.group.scale.setScalar(Math.max(0.0001, grow * (st.grow.get(id) ?? 1)));
        p.group.position.copy(p.anchor).multiplyScalar(1 - p.group.scale.x);
        const off = st.lift.get(id);
        if (off) p.group.position.add(new three.Vector3(off[0] * radius, off[1] * radius, off[2] * radius));
        const lit = st.lit.get(id) ?? (glow.has(id) ? { tone: "info", k: 1 } : undefined);
        const see = st.see.get(id) ?? 1;
        p.group.traverse((n) => {
          const m = (n as T.Mesh).material as T.MeshStandardMaterial | undefined;
          if (!m) return;
          if (m.userData.baseOpacity === undefined) {
            m.userData.baseOpacity = m.opacity;
            m.userData.baseTransparent = m.transparent;
            m.userData.baseDepthWrite = m.depthWrite;
          }
          const fading = see < 0.995;
          if (m.transparent !== (fading || m.userData.baseTransparent)) {
            m.transparent = fading || m.userData.baseTransparent;
            m.needsUpdate = true;
          }
          m.opacity = m.userData.baseOpacity * see;
          m.depthWrite = m.userData.baseDepthWrite && see > 0.9;
          if (!("emissive" in m)) return;
          if (lit) {
            m.emissive.set(roleColor(lit.tone, palette));
            m.emissiveIntensity = 0.15 + 0.75 * lit.k;
          } else {
            m.emissive.setHex(m.userData.baseEmissive ?? 0);
            m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 1;
          }
        });
      }
      for (const f of flows) {
        const live = f.via.every((id) => (st.shown.get(id) ?? 0) >= 0.6);
        f.group.visible = live;
        if (!live) continue;
        f.group.children.forEach((dot, i) => dot.position.copy(f.curve.getPointAt(flowAt(st.local, f.speed, i, f.n))));
      }
      pivot.updateMatrixWorld(true);
      lookAt.set(st.look[0], st.look[1], st.look[2]).applyQuaternion(pivot.quaternion).multiplyScalar(0.5);
      if (camera.zoom !== st.zoom) {
        camera.zoom = st.zoom;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(lookAt);
      camera.updateMatrixWorld(true);
      renderer.render(scene, camera);
      // where each part's anchor falls on the canvas, for labels drawn by the page
      const out: Record<string, Anchor2d> = {};
      const v = new three.Vector3();
      for (const [id, p] of built.parts) {
        v.copy(p.anchor).applyMatrix4(built.root.matrixWorld).project(camera);
        out[id] = { x: (v.x * 0.5 + 0.5) * size.w, y: (-v.y * 0.5 + 0.5) * size.h, behind: v.z > 1 };
      }
      last = out;
      return st;
    },
    anchors2d: () => last,
    turn(dyaw, dpitch) {
      handYaw += dyaw;
      handPitch = Math.max(-1.4, Math.min(1.4, handPitch + dpitch));
    },
    setGlow(ids) {
      glow = new Set(ids);
    },
    dispose() {
      clearFlows();
      built.root.traverse((n) => {
        const m = n as T.Mesh;
        m.geometry?.dispose();
        const mat = m.material as T.Material | T.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    },
  };
}
