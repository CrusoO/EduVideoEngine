import { describe, expect, it } from "vitest";
import {
  FOCUS_ZOOM, approachExp, approachLinear, flowAt, integrate, newLog, noteBeat, noteWant, stateAt, swing,
  type MotionLog, type SceneBeats, type V3,
} from "../src/timeline";
import type { Action } from "../src/types";

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThan(eps);

describe("settling and turning in closed form", () => {
  it("moving toward a target is the textbook curve, and an earlier answer never depends on later events", () => {
    const ev = [{ t: 1, v: 0.24 }];
    close(approachExp(ev, 1, 6, 1), 1);
    close(approachExp(ev, 1, 6, 1.5), 0.24 + (1 - 0.24) * Math.exp(-6 * 0.5));
    close(approachExp(ev, 1, 6, 0.2), 1); // before the event: unchanged
    const later = [...ev, { t: 3, v: 1 }];
    close(approachExp(later, 1, 6, 2), approachExp(ev, 1, 6, 2)); // an event at t=3 cannot change the value at t=2
  });

  it("a steady-speed move arrives in distance over speed and then stays put; a snap jumps at once", () => {
    const ev = [{ t: 0, v: 1 }];
    close(approachLinear(ev, 0, 2.4, 0.25), 0.6);
    close(approachLinear(ev, 0, 2.4, 0.5), 1);
    close(approachLinear(ev, 0, 2.4, 9), 1);
    const back = [{ t: 0, v: 1 }, { t: 1, v: 0, snap: true }];
    close(approachLinear(back, 0, 2.4, 1.001), 0);
    // turning around part-way continues from where it had got to
    const turn = [{ t: 0, v: 1 }, { t: 0.1, v: 0 }];
    close(approachLinear(turn, 0, 2, 0.1), 0.2);
    close(approachLinear(turn, 0, 2, 0.15), 0.1);
  });

  it("an angle turned is the rate times the time, piece by piece", () => {
    const ev = [{ t: 1, v: 2 }, { t: 3, v: 0 }, { t: 5, v: 1 }];
    close(integrate(ev, 0.5), 0);
    close(integrate(ev, 2), 2);
    close(integrate(ev, 4), 4);
    close(integrate(ev, 6), 5);
  });
});

function lesson(): { scene: SceneBeats; ids: string[]; anchors: Map<string, V3> } {
  const beats: SceneBeats["beats"] = [
    { acts: [{ kind: "xray" }, { kind: "flow", via: ["a", "b"], tone: "info" }, { kind: "pulse", part: "a" }] },
    { acts: [{ kind: "focus", part: "b" }, { kind: "glow", part: "b", tone: "danger" }] },
    { acts: [{ kind: "spin", speed: "fast" }, { kind: "slide", dir: "up", repeat: "restart" }] },
    { acts: [] },
  ];
  return { scene: { beats }, ids: ["a", "b"], anchors: new Map<string, V3>([["a", [1, 0, 0]], ["b", [0, 2, 0]]]) };
}

/** A viewer that notes things as they happen, sampled at a given frame rate. */
function play(fps: number, end: number, lessonData = lesson()): MotionLog {
  const log = newLog();
  const beatAt = (t: number) => (t < 1 ? 0 : t < 3 ? 1 : t < 6 ? 2 : 3);
  let lastBeat = -9;
  for (let i = 0; i <= end * fps; i++) {
    const t = i / fps;
    const b = beatAt(t);
    if (b !== lastBeat) { noteBeat(log, t, b); lastBeat = b; }
    for (const id of lessonData.ids) noteWant(log, t, id, id === "a" || t >= 2);
  }
  return log;
}

describe("the state at a moment depends only on the log and the moment", () => {
  it("asking in any order, any number of times, gives the same answer", () => {
    const L = lesson();
    const log = play(60, 8);
    const at = (t: number) => JSON.stringify(Array.from(Object.entries(stateAt(log, L.scene, L.ids, L.anchors, t))).map(([k, v]) => [k, v instanceof Map ? [...v] : v]));
    const forward = [0, 0.4, 1.2, 2.5, 4, 7].map(at);
    const backward = [7, 4, 2.5, 1.2, 0.4, 0].map(at).reverse();
    expect(backward).toEqual(forward);
    expect([0, 0.4, 1.2, 2.5, 4, 7].map(at)).toEqual(forward);
  });

  it("a state in the past does not change when the lesson goes on", () => {
    const L = lesson();
    const short = play(30, 4);
    const long = play(30, 8);
    for (const t of [0.3, 1.1, 2.9, 3.5]) {
      const a = stateAt(short, L.scene, L.ids, L.anchors, t);
      const b = stateAt(long, L.scene, L.ids, L.anchors, t);
      expect(b.spin).toBe(a.spin);
      expect(b.zoom).toBe(a.zoom);
      expect(b.look).toEqual(a.look);
      expect([...b.see]).toEqual([...a.see]);
      expect([...b.shown]).toEqual([...a.shown]);
    }
  });

  it("the frame rate the viewer happened to run at makes no visible difference", () => {
    const L = lesson();
    const slow = play(7, 8), fast = play(120, 8);
    for (const t of [1.5, 2.2, 3.4, 4.8, 6.5]) {
      const a = stateAt(slow, L.scene, L.ids, L.anchors, t);
      const b = stateAt(fast, L.scene, L.ids, L.anchors, t);
      // beats were noted on the first frame at or after each beat start, so they differ by at most one slow frame; the maths between is exact
      expect(Math.abs(a.spin - b.spin)).toBeLessThan(0.9 * 1.7 * (1 / 7) + 1e-9);
      expect(Math.abs(a.zoom - b.zoom)).toBeLessThan(0.5);
      expect(a.beat).toBe(b.beat);
    }
  });
});

describe("what the script does to the object", () => {
  const L = lesson();
  const log = play(60, 8);
  const S = (t: number) => stateAt(log, L.scene, L.ids, L.anchors, t);

  it("x-ray fades every part toward see-through and the parts come back afterwards", () => {
    expect(S(0).see.get("a")).toBe(1); // the instant the x-ray beat starts nothing has faded yet
    const early = S(0.2);
    expect(early.see.get("a")).toBeLessThan(0.6); // ... and 0.2 s later it is well on its way
    close(early.see.get("a")!, 0.24 + (1 - 0.24) * Math.exp(-6 * 0.2), 1e-9);
    const mid = S(1 + 1.5);
    expect(mid.beat).toBe(1);
    const xrayed = S(1 + 0.8); // in beat 1 (focus), part a is faded to the "others" level
    close(xrayed.see.get("a")!, 0.3 + (1 - 0.3) * 0, 0.2);
    const settled = S(2.9);
    expect(settled.see.get("a")!).toBeLessThan(0.45);
    expect(S(7).see.get("a")).toBeGreaterThan(0.99);
  });

  it("focus moves the look toward the part and zooms in, then comes back", () => {
    const f = S(2.9);
    expect(f.zoom).toBeGreaterThan(1.3);
    expect(f.zoom).toBeLessThanOrEqual(FOCUS_ZOOM + 1e-9);
    expect(f.look[1]).toBeGreaterThan(1.6);
    expect(S(7).zoom).toBeLessThan(1.02);
  });

  it("spin turns only while its beat is on, and a pulse, a glow and a flow run on the beat's own clock", () => {
    close(S(3).spin, 0);
    expect(S(5).spin).toBeGreaterThan(S(4).spin);
    close(S(7).spin, S(8).spin);
    const a = S(0.5);
    close(a.grow.get("a")!, 1 + 0.09 * swing(0.5 * 1.1) - 0 * 0, 1e-12);
    const g = S(1.5);
    close(g.lit.get("b")!.k, 0.35 + 0.65 * swing(0.5 * 0.7), 1e-12);
    close(flowAt(0.5, 1, 3, 12), (0.5 * 0.22 + 3 / 12) % 1, 1e-12);
    expect(S(0.5).flows).toHaveLength(1);
    expect(S(7).flows).toHaveLength(0);
  });

  it("parts grow in at a steady speed once their cue appears, and reduced motion shows them at once with no actions", () => {
    expect(S(1.9).shown.get("b")).toBe(0);
    const grown = S(2 + 0.2).shown.get("b")!;
    expect(grown).toBeGreaterThan(0.3);
    expect(grown).toBeLessThan(0.7);
    expect(S(3).shown.get("b")).toBe(1);
    const reduced = play(60, 8);
    reduced.reduced = true;
    const r = stateAt(reduced, L.scene, L.ids, L.anchors, 2.01);
    expect(r.shown.get("b")).toBe(1);
    expect(r.flows).toHaveLength(0);
    expect(r.spin).toBe(0);
    expect(r.zoom).toBe(1);
  });

  it("restarting the reveal snaps parts away at once", () => {
    const l = play(30, 3);
    noteWant(l, 3.2, "a", false, true);
    expect(stateAt(l, L.scene, L.ids, L.anchors, 3.21).shown.get("a")).toBe(0);
  });
});
