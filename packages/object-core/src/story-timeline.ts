import type { Action } from "./types";
import { newLog, noteBeat, noteWant, type MotionLog, type SceneBeats } from "./timeline";

/**
 * Turns the actions of an `object3d` story visual into the motion log and the beats the host draws from (ADR 0122). The visual's own time
 * starts when it appears (`inMs`); every part grows in then; each distinct cue time is a beat that starts its actions. The strings are
 * the ones the story parser has already checked (`pipeline/job/story-object3d.ts`), so this only reads them.
 */
export interface StoryAct { atMs: number; do: string }

export function actionOf(raw: string): Action | null {
  const [kind, arg] = raw.split(":") as [string, string | undefined];
  if (kind === "flow") return arg ? { kind: "flow", via: arg.split(">") } : null;
  if (kind === "pulse" || kind === "glow" || kind === "focus") return arg ? { kind, part: arg } : null;
  if (kind === "slide" || kind === "spin" || kind === "xray") return arg ? { kind, part: arg } : { kind };
  return null;
}

export function storyTimeline(acts: readonly StoryAct[], inMs: number, parts: readonly string[]): { log: MotionLog; scene: SceneBeats } {
  const log = newLog();
  for (const id of parts) noteWant(log, 0, id, true);
  const times = [...new Set(acts.map((a) => a.atMs))].sort((a, b) => a - b);
  const beats: SceneBeats["beats"] = [];
  times.forEach((atMs, i) => {
    beats.push({ acts: acts.filter((a) => a.atMs === atMs).map((a) => actionOf(a.do)).filter((a): a is Action => a !== null) });
    noteBeat(log, Math.max(0, (atMs - inMs) / 1000), i);
  });
  return { log, scene: { beats } };
}

/** The time on the visual's own clock for a time in the video, in seconds, never before it appeared. */
export const localSeconds = (T: number, inMs: number): number => Math.max(0, (T - inMs) / 1000);
