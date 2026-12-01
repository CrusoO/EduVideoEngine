import type { Action } from "./types";

/**
 * The scripted motion of a 3D scene as a PURE function of time.
 *
 * The host (the app's viewer today, the video engine's page later) only records what happened and when: a beat started, a part's cue
 * appeared or went away. `stateAt(log, scene, t)` then gives the whole scripted state at any moment t, from that log alone: how far each part
 * has grown in, how see-through it is, where the camera looks, how far a spin has turned, the phase of every pulse and flow. Nothing is
 * added up frame by frame, so the result does not depend on the frame rate, on a slow frame, or on whether anyone watched the moments in
 * between: seeking to t gives exactly what playing up to t gives. Randomness is not used at all.
 *
 * Not scripted, and kept out of here on purpose: dragging the object, the idle turn, taps. They are the viewer's own input; a video has none.
 */

export const SPEED = { slow: 0.6, normal: 1, fast: 1.7 } as const;
export const AMOUNT = { small: 0.04, normal: 0.09, large: 0.17 } as const;
export const DIRS = { up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0] } as const;
/** 0 to 1 and back, smooth. */
export const swing = (x: number) => 0.5 - 0.5 * Math.cos(x * Math.PI * 2);

/** How quickly things settle (per second). */
export const REVEAL_SPEED = 2.4; // a part grows in over about 0.4 s, in a straight line
export const SEE_RATE = 6;
export const LOOK_RATE = 3;
export const SPIN_RATE = 0.9;
export const XRAY_SEE = 0.24;
export const FOCUS_OTHERS_SEE = 0.3;
export const FOCUS_ZOOM = 1.4;

export type V3 = [number, number, number];
/** At time t (seconds) the target becomes v; `snap` puts the value there at once instead of moving toward it. */
export interface Ev<T = number> { t: number; v: T; snap?: boolean }

/** Moving toward a target at a rate proportional to the distance (exponential settling), evaluated in closed form. */
export function approachExp(events: Ev[], initial: number, rate: number, t: number): number {
  let value = initial;
  let target = initial;
  let last = events.length ? events[0].t : 0;
  for (const e of events) {
    if (e.t > t) break;
    value = target + (value - target) * Math.exp(-rate * (e.t - last));
    last = e.t;
    target = e.v;
    if (e.snap) value = e.v;
  }
  return target + (value - target) * Math.exp(-rate * Math.max(0, t - last));
}

/** Moving toward a target at a steady speed (units per second), evaluated in closed form. */
export function approachLinear(events: Ev[], initial: number, speed: number, t: number): number {
  let value = initial;
  let target = initial;
  let last = events.length ? events[0].t : 0;
  const step = (to: number) => {
    const d = target - value;
    value += Math.sign(d) * Math.min(Math.abs(d), speed * Math.max(0, to - last));
  };
  for (const e of events) {
    if (e.t > t) break;
    step(e.t);
    last = e.t;
    target = e.v;
    if (e.snap) value = e.v;
  }
  step(t);
  return value;
}

/** The total of a rate that changes at the events: for a spin, the angle turned by time t. */
export function integrate(events: Ev[], t: number): number {
  let total = 0;
  for (let i = 0; i < events.length; i++) {
    const from = events[i].t;
    if (from >= t) break;
    const to = i + 1 < events.length ? Math.min(events[i + 1].t, t) : t;
    total += events[i].v * (to - from);
  }
  return total;
}

export function approachExpVec(events: Ev<V3>[], initial: V3, rate: number, t: number): V3 {
  return [0, 1, 2].map((i) => approachExp(events.map((e) => ({ t: e.t, v: e.v[i], snap: e.snap })), initial[i], rate, t)) as V3;
}

/** What the host saw happen. Append-only; the state at any time comes from this alone. */
export interface MotionLog {
  /** The beat being spoken, from time t until the next entry (-1: none yet). */
  beats: Array<{ t: number; beat: number }>;
  /** Per part: whether its cue is on (1) or off (0) from time t. A snap restarts the reveal. */
  want: Map<string, Ev[]>;
  /** Reduced motion: no scripted actions, parts appear at once. */
  reduced: boolean;
}

export const newLog = (): MotionLog => ({ beats: [], want: new Map(), reduced: false });

export function noteBeat(log: MotionLog, t: number, beat: number): void {
  const last = log.beats[log.beats.length - 1];
  if (!last || last.beat !== beat) log.beats.push({ t, beat });
}

export function noteWant(log: MotionLog, t: number, id: string, on: boolean, snap = false): void {
  const list = log.want.get(id) ?? [];
  const last = list[list.length - 1];
  const v = on ? 1 : 0;
  if (!last || last.v !== v || snap) list.push({ t, v, snap });
  log.want.set(id, list);
}

export interface SceneBeats { beats: Array<{ acts?: Action[] }> }

export interface ScriptedState {
  beat: number;
  /** Seconds since the current beat started: the clock every pulse, glow, slide and flow runs on. */
  local: number;
  shown: Map<string, number>;
  see: Map<string, number>;
  /** Extra scale from a pulse (1 when none). */
  grow: Map<string, number>;
  lit: Map<string, { k: number; tone: string }>;
  /** How far a part slides, as a multiple of the object's radius, along a direction. */
  lift: Map<string, V3>;
  /** The whole object sliding, in multiples of the object's radius. */
  pivotLift: V3;
  /** Radians turned by scripted spins so far. */
  spin: number;
  /** Where the camera looks, in the object's own frame (relative to its middle), and the zoom. */
  look: V3;
  zoom: number;
  flows: Array<{ via: string[]; speed: number; tone?: string }>;
}

const actsOf = (scene: SceneBeats, log: MotionLog, beat: number): Action[] => (log.reduced ? [] : (scene.beats[beat]?.acts ?? []));

/** How see-through a part is meant to be while a beat's actions run. */
function wantSee(acts: Action[], id: string): number {
  let all = false;
  let focus: string | null = null;
  const parts = new Set<string>();
  for (const a of acts) {
    if (a.kind === "xray") (a.part ? parts.add(a.part) : (all = true));
    else if (a.kind === "focus" && a.part) focus = a.part;
  }
  return all || parts.has(id) ? XRAY_SEE : focus && focus !== id ? FOCUS_OTHERS_SEE : 1;
}

/**
 * The scripted state at time t (seconds). `anchors` are the parts' anchors in the object's own frame relative to its middle; `ids` are the
 * parts the object has.
 */
export function stateAt(log: MotionLog, scene: SceneBeats, ids: string[], anchors: Map<string, V3>, t: number): ScriptedState {
  const upto = log.beats.filter((b) => b.t <= t);
  const cur = upto[upto.length - 1];
  const beat = cur ? cur.beat : -1;
  const local = cur ? Math.max(0, t - cur.t) : 0;
  const acts = actsOf(scene, log, beat);

  const shown = new Map<string, number>();
  const see = new Map<string, number>();
  for (const id of ids) {
    const want = log.want.get(id) ?? [];
    shown.set(id, log.reduced ? (approachLinear(want, 0, 1e9, t) >= 0.5 ? 1 : 0) : approachLinear(want, 0, REVEAL_SPEED, t));
    see.set(id, approachExp(log.beats.map((b) => ({ t: b.t, v: wantSee(actsOf(scene, log, b.beat), id) })), 1, SEE_RATE, t));
  }

  const grow = new Map<string, number>();
  const lit = new Map<string, { k: number; tone: string }>();
  const lift = new Map<string, V3>();
  let pivotLift: V3 = [0, 0, 0];
  for (const a of acts) {
    const sp = SPEED[a.speed ?? "normal"];
    const amt = AMOUNT[a.amount ?? "normal"];
    if (a.kind === "pulse" && a.part) grow.set(a.part, 1 + amt * swing(local * 1.1 * sp));
    else if (a.kind === "glow" && a.part) lit.set(a.part, { k: 0.35 + 0.65 * swing(local * 0.7 * sp), tone: a.tone ?? "warning" });
    else if (a.kind === "slide") {
      const d = DIRS[a.dir ?? "up"];
      const phase = (local * 0.3 * sp) % 1;
      const dist = amt * 5 * (a.repeat === "restart" ? phase * phase * 3.2 : swing(local * 0.35 * sp)); // a launch speeds up, then starts again
      const v: V3 = [d[0] * dist, d[1] * dist, d[2] * dist];
      if (a.part) lift.set(a.part, v);
      else pivotLift = v;
    }
  }

  const spin = integrate(
    log.beats.map((b) => ({ t: b.t, v: actsOf(scene, log, b.beat).reduce((m, a) => (a.kind === "spin" ? SPIN_RATE * SPEED[a.speed ?? "normal"] : m), 0) })),
    t,
  );

  const focusOf = (b: number): string | null => actsOf(scene, log, b).find((a) => a.kind === "focus" && a.part)?.part ?? null;
  const lookEv: Ev<V3>[] = log.beats.map((b) => {
    const f = focusOf(b.beat);
    const a = f ? anchors.get(f) : undefined;
    return { t: b.t, v: a ? ([a[0], a[1], a[2]] as V3) : ([0, 0, 0] as V3) };
  });
  const look = approachExpVec(lookEv, [0, 0, 0], LOOK_RATE, t);
  const zoom = approachExp(log.beats.map((b) => ({ t: b.t, v: focusOf(b.beat) ? FOCUS_ZOOM : 1 })), 1, LOOK_RATE, t);

  const flows = acts.filter((a) => a.kind === "flow" && a.via && a.via.length >= 2).map((a) => ({ via: a.via as string[], speed: SPEED[a.speed ?? "normal"], tone: a.tone }));
  return { beat, local, shown, see, grow, lit, lift, pivotLift, spin, look, zoom, flows };
}

/** Where a flow bead is along its path, 0 to 1. */
export const flowAt = (local: number, speed: number, index: number, count: number): number => (local * 0.22 * speed + index / count) % 1;
