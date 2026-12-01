import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import VERSIONS from "../../object-core/versions.json";
import type { PlacedStory } from "./story";

/**
 * What a story with an `object3d` visual needs from the render stage (ADR 0122). All of it is switched on by the visual and by nothing else:
 * a story without one is launched, laid out and drawn exactly as before.
 */
export const hasObject3d = (story: PlacedStory): boolean => story.scenes.some((sc) => sc.visuals.some((v) => v.kind === "object3d"));

/**
 * What goes into the build key of a story with a 3D region (ADR 0122): the object-core version and the content version of each object the story
 * uses, so a changed object builds again. A story without a 3D region adds nothing to its key (null), so every existing key is unchanged.
 */
type KeyStory = { scenes: ReadonlyArray<{ visuals: ReadonlyArray<{ kind: string; object?: string }> }> };
export function objectCoreKey(story: KeyStory): { coreVersion: string; objects: Record<string, string> } | null {
  const used = [...new Set(story.scenes.flatMap((sc) => sc.visuals.filter((v) => v.kind === "object3d" && typeof v.object === "string").map((v) => v.object as string)))].sort();
  if (used.length === 0) return null;
  const versions = (VERSIONS as { coreVersion: string; objects: Record<string, { contentVersion: string; meshHash: string }> });
  return { coreVersion: versions.coreVersion, objects: Object.fromEntries(used.map((id) => [id, `${versions.objects[id]?.contentVersion ?? "0.0.0"}:${versions.objects[id]?.meshHash.slice(7, 19) ?? ""}`])) };
}

/** Software WebGL for the render browser: no GPU is assumed, and Chromium asks for this flag by name before it allows it. */
export const OBJECT3D_LAUNCH_ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] as const;
export const launchOptionsFor = (story: PlacedStory): { args: string[] } | Record<string, never> => (hasObject3d(story) ? { args: [...OBJECT3D_LAUNCH_ARGS] } : {});

/** Software WebGL and memory pressure together are what the page-ready failures of ADR 0121 were about, so a job with a 3D region draws on two pages at most. */
export const OBJECT3D_RENDER_PAGES = 2;
export const renderPagesFor = (story: PlacedStory, normal: number): number => (hasObject3d(story) ? Math.min(OBJECT3D_RENDER_PAGES, normal) : normal);

/** The script the page loads (built by `pnpm object-core:build`). A clear message, not a blank region, when it has not been built. */
export function readObjectCoreScript(repoRoot: string): string {
  const file = join(repoRoot, "dist", "object-core", "object-core.js");
  if (!existsSync(file)) throw new Error("a story with an object3d visual needs object-core: run pnpm object-core:build first");
  return readFileSync(file, "utf8");
}
