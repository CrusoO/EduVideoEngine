/**
 * Object-core's build step (ADR 0122).
 *   pnpm object-core:build            writes dist/object-core/objects.json (the registry) and schema.json (the closed lists a request is checked against)
 *   pnpm object-core:build --write    also refreshes packages/object-core/versions.json from the objects as they are now; do this only on purpose,
 *                                     after bumping an object's contentVersion for a change you meant to make
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as three from "three";
import { ACTION_KINDS, CAMERAS, CORE_VERSION, buildManifest, currentHashes, type VersionsFile } from "./src";

const pkg = import.meta.dirname; // packages/object-core
const root = join(pkg, "..", "..");
const versionsPath = join(pkg, "versions.json");
const write = process.argv.includes("--write");
const old: VersionsFile = existsSync(versionsPath) ? (JSON.parse(readFileSync(versionsPath, "utf8")) as VersionsFile) : { coreVersion: CORE_VERSION, objects: {} };

if (write) {
  const hashes = currentHashes(three);
  const next: VersionsFile = { coreVersion: CORE_VERSION, objects: {} };
  for (const [id, meshHash] of Object.entries(hashes)) next.objects[id] = { contentVersion: old.objects[id]?.contentVersion ?? "1.0.0", meshHash };
  writeFileSync(versionsPath, JSON.stringify(next, null, 2) + "\n");
  console.log(`versions.json written for ${Object.keys(next.objects).length} objects`);
}
const versions: VersionsFile = JSON.parse(readFileSync(versionsPath, "utf8")) as VersionsFile;
const manifest = buildManifest(three, versions);
const out = join(root, "dist", "object-core");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "objects.json"), JSON.stringify(manifest, null, 2) + "\n");
const schema = { actions: [...ACTION_KINDS], cameras: [...CAMERAS], objects: Object.fromEntries(manifest.objects.map((o) => [o.id, o.parts])), maxAreaColumns: 3, maxAreaRows: 3, maxActsPerCue: 3 };
writeFileSync(join(out, "schema.json"), JSON.stringify(schema, null, 2) + "\n");
writeFileSync(join(pkg, "schema.json"), JSON.stringify(schema, null, 2) + "\n"); // committed: the pipeline reads it, and a test keeps it equal to the registry
const hash = (f: string) => createHash("sha256").update(readFileSync(join(out, f))).digest("hex");
console.log(`object-core ${CORE_VERSION}: ${manifest.objects.length} objects; objects.json sha256 ${hash("objects.json").slice(0, 12)}, schema.json sha256 ${hash("schema.json").slice(0, 12)}`);
