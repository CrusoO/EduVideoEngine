import OBJECT_SCHEMA from "../../object-core/schema.json";
import { gridCells } from "./story-grid";
import type { StoryBox, StoryCue } from "./story";

/**
 * The `object3d` story visual (ADR 0122, contract 0.5): a 3D object from the registry of object-core, drawn live on a grid area. It is as
 * closed as the 16 object kinds of ADR 0107: the object and its camera are ids of the registry, the place is a grid area of at most three
 * columns by three rows, the things it does are cues and actions from a closed list, and there is no coordinate and no free text. A part or
 * an object the registry does not have is dropped with a note and never replaced by another one.
 */
export interface Object3dSchema {
  objects: Record<string, string[]>;
  cameras: string[];
  actions: string[];
  maxAreaColumns: number;
  maxAreaRows: number;
  maxActsPerCue: number;
}
const SCHEMA = OBJECT_SCHEMA as Object3dSchema;

/** One thing the object does at a cue: `do` is `<action>` or `<action>:<partId>`, or `flow:<partId>><partId>` (two to four parts) for a flow. */
export type Object3dAct = { at: StoryCue; do: string; atMs?: number };
export type Object3dShape = { kind: "object3d"; object: string; camera: string; box: StoryBox; acts: Object3dAct[]; labels: string[] };

export const OBJECT3D_LIMITS = { acts: 24, labels: 8 } as const;
const PART_ACTIONS_NEEDING_PART = new Set(["pulse", "glow", "focus"]);
const PART_ACTIONS_OPTIONAL_PART = new Set(["slide", "spin", "xray"]);

type Cue = (v: unknown, def: StoryCue) => StoryCue;

/** A `do` string checked against the object's own parts: the normalised string, or a reason it is not allowed. */
export function parseDo(raw: unknown, parts: readonly string[]): { ok: true; value: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") return { ok: false, reason: "an action is a string such as pulse:aorta" };
  const m = /^([a-z]+)(?::(.+))?$/.exec(raw.trim());
  if (!m) return { ok: false, reason: "an action is written <action> or <action>:<part>" };
  const kind = m[1]!, arg = m[2];
  if (!SCHEMA.actions.includes(kind)) return { ok: false, reason: `an action is one of ${SCHEMA.actions.join(", ")}` };
  if (kind === "flow") {
    const via = (arg ?? "").split(">");
    if (via.length < 2 || via.length > 4) return { ok: false, reason: "a flow names two to four parts, written flow:<part>><part>" };
    if (via.some((p) => !parts.includes(p))) return { ok: false, reason: "a flow names a part the object does not have" };
    return { ok: true, value: `flow:${via.join(">")}` };
  }
  if (arg === undefined) return PART_ACTIONS_NEEDING_PART.has(kind) ? { ok: false, reason: `${kind} needs a part, written ${kind}:<part>` } : { ok: true, value: kind };
  if (!PART_ACTIONS_NEEDING_PART.has(kind) && !PART_ACTIONS_OPTIONAL_PART.has(kind)) return { ok: false, reason: `${kind} takes no part` };
  return parts.includes(arg) ? { ok: true, value: `${kind}:${arg}` } : { ok: false, reason: "the action names a part the object does not have" };
}

const sameCue = (a: StoryCue, b: StoryCue): boolean => a.s === b.s && a.off === b.off && a.word === b.word;

/**
 * Reads one `object3d` visual (after the grid has filled `box` from the area). Returns the shape, or the reason the visual is dropped.
 * `note` receives what was dropped from inside a kept visual (an action, a label), so nothing disappears without a word.
 */
export function parseObject3d(v: Record<string, unknown>, cue: Cue, note: (m: string) => void): Object3dShape | string {
  const object = typeof v.object === "string" ? v.object : "";
  const parts = SCHEMA.objects[object];
  if (!parts) return `object3d needs an object from the registry (${Object.keys(SCHEMA.objects).join(", ")}); none is drawn in its place`;
  const camera = v.camera === undefined ? "default" : typeof v.camera === "string" && SCHEMA.cameras.includes(v.camera) ? v.camera : null;
  if (camera === null) return `object3d camera must be one of ${SCHEMA.cameras.join(", ")}`;

  // the place is a grid area, never a coordinate, and at most three columns by three rows (about half the stage)
  const named = v.area !== undefined ? v.area : v.cell;
  const cells = named === undefined ? null : gridCells(named);
  if (!cells) return "object3d needs an area of the grid such as A1:C3";
  if (cells.c1 - cells.c0 + 1 > SCHEMA.maxAreaColumns || cells.r1 - cells.r0 + 1 > SCHEMA.maxAreaRows) return `object3d area is at most ${SCHEMA.maxAreaColumns} columns by ${SCHEMA.maxAreaRows} rows (about half the stage)`;
  const b = v.box as StoryBox | undefined;
  if (!b || ![b.x, b.y, b.w, b.h].every((n) => typeof n === "number" && Number.isFinite(n))) return "object3d needs an area of the grid such as A1:C3";

  const acts: Object3dAct[] = [];
  for (const raw of (Array.isArray(v.acts) ? v.acts : []).slice(0, OBJECT3D_LIMITS.acts)) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
    const r = raw as Record<string, unknown>;
    const d = parseDo(r.do, parts);
    if (!d.ok) {
      note(`an action was dropped: ${d.reason}`);
      continue;
    }
    const at = cue(r, { s: 0, off: 0 });
    if (acts.filter((a) => sameCue(a.at, at)).length >= SCHEMA.maxActsPerCue) {
      note(`an action was dropped: at most ${SCHEMA.maxActsPerCue} actions at one cue`);
      continue;
    }
    acts.push({ at, do: d.value });
  }
  const labels: string[] = [];
  for (const l of (Array.isArray(v.labels) ? v.labels : []).slice(0, OBJECT3D_LIMITS.labels)) {
    if (typeof l === "string" && parts.includes(l) && !labels.includes(l)) labels.push(l);
    else note("a label was dropped: it names a part the object does not have");
  }
  return { kind: "object3d", object, camera, box: { x: b.x, y: b.y, w: b.w, h: b.h }, acts, labels };
}
