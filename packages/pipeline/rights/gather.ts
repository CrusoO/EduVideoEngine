import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FoundAssets } from "./assets";

/** The file kinds each class of asset is found by. */
const FONT_EXT = /\.(woff2?|ttf|otf)$/i;
const MODEL_EXT = /\.(onnx|bin|pt|pth|safetensors|gguf|ckpt)$/i;
const MESH_EXT = /\.(glb|gltf|obj|fbx|stl|ply|dae|usdz|3ds|blend)$/i;
const SKIP = new Set(["node_modules", ".git", "dist", ".stryker-tmp", "reports", ".claude"]);

function walk(root: string, rel = ""): string[] {
  const dir = join(root, rel);
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const r = rel === "" ? name : `${rel}/${name}`;
    if (statSync(join(root, r)).isDirectory()) out.push(...walk(root, r));
    else out.push(r);
  }
  return out;
}

const readJson = (p: string): Record<string, unknown> => JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;

/** The direct dependencies of the root and of every workspace package (not the workspace packages themselves), with the licence the installed copy declares. */
function directPackages(root: string): Array<{ name: string; licence: string }> {
  const dirs = [".", ...readdirSync(join(root, "packages")).map((d) => `packages/${d}`)];
  const found = new Map<string, string>();
  for (const d of dirs) {
    const pj = join(root, d, "package.json");
    if (!existsSync(pj)) continue;
    const j = readJson(pj);
    for (const kind of ["dependencies", "devDependencies", "optionalDependencies"]) {
      for (const [name, range] of Object.entries((j[kind] ?? {}) as Record<string, string>)) {
        if (String(range).startsWith("workspace:") || found.has(name)) continue;
        const copy = [join(root, d, "node_modules", name, "package.json"), join(root, "node_modules", name, "package.json")].find(existsSync);
        const declared = copy ? (readJson(copy).license as string | undefined) : undefined;
        found.set(name, declared ?? "UNKNOWN");
      }
    }
  }
  return [...found].map(([name, licence]) => ({ name, licence }));
}

/** Finds what the ledger must cover under `root` (the repository folder). Fonts are those the engine bundles (the fonts folder of a package), models any model file under `tools/` and the voice registry, meshes any mesh file in the tree. */
export function gatherAssets(root: string): FoundAssets {
  const files = walk(root);
  const fonts = files.filter((f) => /^packages\/[^/]+\/fonts\//.test(f) && FONT_EXT.test(f)).map((f) => f.slice(f.lastIndexOf("/") + 1));
  const models = new Set(files.filter((f) => f.startsWith("tools/") && MODEL_EXT.test(f)).map((f) => f.slice("tools/".length)));
  const registry = join(root, "config", "voices.json");
  if (existsSync(registry)) for (const v of (readJson(registry).voices ?? []) as Array<{ files?: Array<{ path: string }> }>) for (const f of v.files ?? []) if (MODEL_EXT.test(f.path)) models.add(f.path);
  const meshes = files.filter((f) => MESH_EXT.test(f));
  return { packages: directPackages(root), fonts: [...new Set(fonts)].sort(), models: [...models].sort(), meshes: meshes.sort() };
}
