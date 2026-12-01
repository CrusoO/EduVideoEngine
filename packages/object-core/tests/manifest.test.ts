import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as three from "three";
import { describe, expect, it } from "vitest";
import { ACTION_KINDS, CAMERAS, CORE_VERSION, PROCEDURAL, buildManifest, currentHashes, type VersionsFile } from "../src";

const versions = JSON.parse(readFileSync(join(import.meta.dirname, "..", "versions.json"), "utf8")) as VersionsFile;

describe("the registry the contract states", () => {
  it("lists every object with its parts, a semver content version and its current mesh hash, and the closed lists", () => {
    const m = buildManifest(three, versions);
    expect(m.coreVersion).toBe(CORE_VERSION);
    expect(m.objects.map((o) => o.id)).toEqual(PROCEDURAL.map((p) => p.id));
    for (const o of m.objects) {
      expect(o.contentVersion, o.id).toMatch(/^\d+\.\d+\.\d+$/);
      expect(o.meshHash, o.id).toMatch(/^sha256-[0-9a-f]{64}$/);
      expect(o.parts.length, o.id).toBeGreaterThanOrEqual(2);
    }
    expect([...m.actions]).toEqual([...ACTION_KINDS]);
    expect([...m.cameras]).toEqual([...CAMERAS]);
    expect(m.determinism.mesh).toBe("exact");
  });

  it("a published object cannot change silently: its mesh hash is the one committed in versions.json", () => {
    const now = currentHashes(three);
    expect(Object.keys(versions.objects).sort(), "versions.json must list exactly the registry's objects").toEqual(PROCEDURAL.map((p) => p.id).sort());
    for (const [id, hash] of Object.entries(now))
      expect(hash, `${id}: its mesh changed. If that was meant, bump its contentVersion and run "pnpm object-core:build --write"`).toBe(versions.objects[id]!.meshHash);
  });

  it("the schema the story parser reads (schema.json, committed) is the registry's own closed lists", () => {
    const schema = JSON.parse(readFileSync(join(import.meta.dirname, "..", "schema.json"), "utf8")) as { objects: Record<string, string[]>; actions: string[]; cameras: string[]; maxAreaColumns: number; maxAreaRows: number; maxActsPerCue: number };
    expect(schema.objects, 'schema.json is stale: run "pnpm object-core:build"').toEqual(Object.fromEntries(PROCEDURAL.map((p) => [p.id, [...p.parts]])));
    expect(schema.actions).toEqual([...ACTION_KINDS]);
    expect(schema.cameras).toEqual([...CAMERAS]);
    expect([schema.maxAreaColumns, schema.maxAreaRows, schema.maxActsPerCue]).toEqual([3, 3, 3]);
  });
});
