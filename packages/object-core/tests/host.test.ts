import * as three from "three";
import { describe, expect, it } from "vitest";
import { actionOf, createHost, localSeconds, proceduralById, storyTimeline, type Host } from "../src";

/**
 * The render host with no GPU: a renderer that only remembers what it was asked to draw. What is checked is the state the host puts on the
 * meshes and the camera for a time, which is what decides the picture (ADR 0122).
 */
const SIZE = { w: 773, h: 344 };
function make(objectId = "heart"): { host: Host; scene: () => three.Scene; camera: () => three.PerspectiveCamera } {
  let sc: three.Scene | null = null;
  let cam: three.PerspectiveCamera | null = null;
  const host = createHost(three, { render: (s, c) => ((sc = s), (cam = c as three.PerspectiveCamera)) }, proceduralById(objectId)!, SIZE);
  return { host, scene: () => sc!, camera: () => cam! };
}
const meshesOf = (scene: three.Scene, part: string): three.Mesh[] => {
  const out: three.Mesh[] = [];
  scene.traverse((n) => {
    const m = n as three.Mesh;
    if (m.isMesh && m.userData.partId === part) out.push(m);
  });
  return out;
};
const standard = (m: three.Mesh) => m.material as three.MeshStandardMaterial;
const snapshot = (scene: three.Scene, host: Host) =>
  JSON.stringify({
    anchors: host.anchors2d(),
    parts: host.parts.map((p) => meshesOf(scene, p).map((m) => [m.parent?.visible, m.parent?.scale.x, m.parent?.position.toArray(), standard(m).opacity ?? null, standard(m).emissiveIntensity ?? null])),
  });

describe("drawing an object at a time", () => {
  it("shows nothing before a part has grown in, and every part once it has", () => {
    const { host, scene } = make();
    const none = { log: storyTimeline([], 0, host.parts).log, scene: { beats: [] } };
    host.draw(none.log, none.scene, 0);
    for (const p of host.parts) expect(meshesOf(scene(), p)[0]!.parent!.visible, p).toBe(false);
    host.draw(none.log, none.scene, 1);
    for (const p of host.parts) {
      expect(meshesOf(scene(), p)[0]!.parent!.visible, p).toBe(true);
      expect(meshesOf(scene(), p)[0]!.parent!.scale.x, p).toBeCloseTo(1, 5);
    }
  });

  it("reports where every part's label point falls on the canvas, finite and mostly inside it", () => {
    const { host } = make();
    const { log, scene: beats } = storyTimeline([], 0, host.parts);
    host.draw(log, beats, 2);
    const a = host.anchors2d();
    expect(Object.keys(a).sort()).toEqual([...host.parts].sort());
    let inside = 0;
    for (const [id, p] of Object.entries(a)) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y), id).toBe(true);
      if (p.x >= 0 && p.x <= SIZE.w && p.y >= 0 && p.y <= SIZE.h) inside++;
    }
    expect(inside).toBeGreaterThanOrEqual(Math.ceil(host.parts.length * 0.8));
  });

  it("gives the same picture for the same time, in any order and any number of times (frame-exact seeking)", () => {
    const { host, scene } = make();
    const { log, scene: beats } = storyTimeline(
      [{ atMs: 500, do: "xray" }, { atMs: 500, do: "flow:vena-cava>right-atrium>right-ventricle" }, { atMs: 2500, do: "focus:aorta" }, { atMs: 4000, do: "spin" }, { atMs: 4000, do: "pulse:left-ventricle" }],
      0,
      host.parts,
    );
    const at = (t: number) => (host.draw(log, beats, t), snapshot(scene(), host));
    const forward = [0.2, 1.2, 2.8, 3.5, 5.1].map(at);
    const backward = [5.1, 3.5, 2.8, 1.2, 0.2].map(at).reverse();
    expect(backward).toEqual(forward);
    expect([0.2, 1.2, 2.8, 3.5, 5.1].map(at)).toEqual(forward);
  });

  it("glows a part, makes the whole object see-through for x-ray, and zooms the camera in for focus", () => {
    const { host, scene, camera } = make();
    const { log, scene: beats } = storyTimeline([{ atMs: 0, do: "glow:aorta" }, { atMs: 3000, do: "xray" }, { atMs: 3000, do: "focus:aorta" }], 0, host.parts);
    host.draw(log, beats, 1.5);
    const before = standard(meshesOf(scene(), "aorta")[0]!);
    expect(before.emissiveIntensity).toBeGreaterThan(0.15);
    expect(camera().zoom).toBeCloseTo(1, 5);
    host.draw(log, beats, 6.5); // well after the x-ray and focus began
    const lung = standard(meshesOf(scene(), "left-ventricle")[0]!);
    expect(lung.opacity).toBeLessThan((lung.userData.baseOpacity as number) * 0.6);
    expect(camera().zoom).toBeGreaterThan(1.3);
  });

  it("draws flow beads only on the beat that names the flow, along the parts it names", () => {
    const { host, scene } = make();
    const { log, scene: beats } = storyTimeline([{ atMs: 1000, do: "flow:vena-cava>right-atrium" }], 0, host.parts);
    const beads = () => {
      let n = 0;
      scene().traverse((o) => {
        const m = o as three.Mesh;
        if (m.isMesh && m.renderOrder === 10 && m.parent!.visible) n++;
      });
      return n;
    };
    host.draw(log, beats, 0.5);
    expect(beads()).toBe(0);
    host.draw(log, beats, 2);
    expect(beads()).toBe(12);
    host.draw(log, beats, 2.4);
    expect(beads()).toBe(12);
  });

  it("works for every kind of object: a molecule, a solid, a cell", () => {
    for (const id of ["water-molecule", "cube", "animal-cell"]) {
      const { host } = make(id);
      const { log, scene: beats } = storyTimeline([{ atMs: 0, do: "spin" }], 0, host.parts);
      host.draw(log, beats, 1.5);
      expect(Object.values(host.anchors2d()).every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), id).toBe(true);
      host.dispose();
    }
  });
});

describe("turning a story visual's actions into a timeline", () => {
  it("reads the action strings, one beat per distinct cue time, in order, on the visual's own clock", () => {
    const { log, scene } = storyTimeline([{ atMs: 3000, do: "spin" }, { atMs: 1500, do: "glow:aorta" }, { atMs: 1500, do: "xray" }], 1000, ["aorta", "vena-cava"]);
    expect(log.beats).toEqual([{ t: 0.5, beat: 0 }, { t: 2, beat: 1 }]);
    expect(scene.beats[0]!.acts).toEqual([{ kind: "glow", part: "aorta" }, { kind: "xray" }]);
    expect(scene.beats[1]!.acts).toEqual([{ kind: "spin" }]);
    expect(log.want.get("aorta")).toEqual([{ t: 0, v: 1, snap: false }]);
  });

  it("reads each action word, and refuses what it cannot read", () => {
    expect(actionOf("pulse:aorta")).toEqual({ kind: "pulse", part: "aorta" });
    expect(actionOf("flow:a>b>c")).toEqual({ kind: "flow", via: ["a", "b", "c"] });
    expect(actionOf("slide")).toEqual({ kind: "slide" });
    for (const bad of ["pulse", "flow", "dance:aorta", ""]) expect(actionOf(bad), bad).toBeNull();
  });

  it("a time before the visual appears is its first moment", () => {
    expect(localSeconds(500, 1000)).toBe(0);
    expect(localSeconds(3500, 1000)).toBe(2.5);
  });
});
