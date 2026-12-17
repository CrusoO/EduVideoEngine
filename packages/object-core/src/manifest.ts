import type * as T from "three";
import { ACTION_KINDS } from "./types";
import { FALLBACK_PALETTE } from "./types";
import { objectMeshHash } from "./hash";
import { PROCEDURAL } from "./registry";

/**
 * The registry as the contract states it (ADR 0122): every object id with its part ids, its content version and the hash of its mesh, the
 * closed lists a request is checked against, and the core version. `versions.json` holds the committed content versions and hashes; changing
 * an object's mesh without updating that file (and bumping its version) fails the tests, so a published object cannot change silently.
 */
import { CORE_VERSION } from "./types";
export { CORE_VERSION };
export const CAMERAS = ["default"] as const;

export interface ObjectEntry { id: string; parts: string[]; contentVersion: string; meshHash: string }
export interface Manifest {
  name: "object-core";
  coreVersion: string;
  objects: ObjectEntry[];
  actions: readonly string[];
  cameras: readonly string[];
  determinism: { mesh: "exact"; state: "exact"; pixels: string };
}
export type VersionsFile = { coreVersion: string; objects: Record<string, { contentVersion: string; meshHash: string }> };

/** Every object's current mesh hash, built now. */
export function currentHashes(three: typeof T): Record<string, string> {
  return Object.fromEntries(PROCEDURAL.map((d) => [d.id, objectMeshHash(three, d.build(three, FALLBACK_PALETTE), d.parts)]));
}

export function buildManifest(three: typeof T, versions: VersionsFile): Manifest {
  const hashes = currentHashes(three);
  return {
    name: "object-core",
    coreVersion: CORE_VERSION,
    objects: PROCEDURAL.map((d) => ({ id: d.id, parts: [...d.parts], contentVersion: versions.objects[d.id]?.contentVersion ?? "0.0.0", meshHash: hashes[d.id]! })),
    actions: ACTION_KINDS,
    cameras: CAMERAS,
    determinism: { mesh: "exact", state: "exact", pixels: "byte-identical only on one pinned software renderer (browser build and CPU family)" },
  };
}
