import type * as T from "three";

/**
 * The few types every object builder and the motion function share. Copied in shape from the student app, where these objects were first
 * built (ADR 0122): a built object is a group of tagged parts, each with an anchor a label or a flow can point at.
 */
export const ACTION_KINDS = ["pulse", "glow", "flow", "slide", "spin", "xray", "focus"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const ACTION_SPEEDS = ["slow", "normal", "fast"] as const;
export const ACTION_AMOUNTS = ["small", "normal", "large"] as const;
export const ACTION_DIRS = ["up", "down", "left", "right"] as const;
export const ACTION_REPEATS = ["bounce", "restart"] as const;
export const ACTION_TONES = ["accent", "warning", "teal", "info", "danger", "neutral", "metal", "glass", "bone", "tissue"] as const;

export interface Action {
  kind: ActionKind;
  /** The part it acts on. Left out for slide, spin and xray it means the whole object. Needed by pulse, glow and focus. Not used by flow. */
  part?: string;
  /** flow only: the parts the particles pass through, in order (2 to 4). */
  via?: string[];
  speed?: (typeof ACTION_SPEEDS)[number];
  amount?: (typeof ACTION_AMOUNTS)[number];
  dir?: (typeof ACTION_DIRS)[number];
  /** slide only: "bounce" goes out and comes back; "restart" speeds up and starts again. */
  repeat?: (typeof ACTION_REPEATS)[number];
  /** flow and glow: the colour of the particles or the light. */
  tone?: (typeof ACTION_TONES)[number];
}

export type Tone = "accent" | "warning" | "teal" | "info" | "danger" | "neutral" | "metal" | "glass";
export type Palette = Record<Tone, string>;

export const FALLBACK_PALETTE: Palette = {
  accent: "#3aa0ff",
  warning: "#f2b705",
  teal: "#2fb9a5",
  info: "#6aa6e8",
  danger: "#e0613f",
  neutral: "#8d94a3",
  metal: "#b8bec9",
  glass: "#cfe9ff",
};

export interface BuiltObject {
  root: T.Group;
  base: T.Group;
  parts: Map<string, { group: T.Group; anchor: T.Vector3 }>;
  /** The plane that "cut it open" uses. Put it in `planes` to cut, empty `planes` to close. */
  cutPlane: T.Plane;
  planes: T.Plane[];
}

/** Frees everything an object holds on the GPU. */
export function disposeObject(obj: BuiltObject): void {
  obj.root.traverse((node) => {
    const mesh = node as T.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as T.Material | T.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}
/** The package version; kept here so the browser bundles can read it without the node-only hash code. */
export const CORE_VERSION = "0.1.0";
