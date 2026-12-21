/**
 * Makes or checks a story pack (ADR 0135).
 *   pnpm story:pack <input.json> [--out <folder>]   make a pack from finished story jobs (default folder: dist/story-pack)
 *   pnpm story:pack --check <folder>                check a pack on disk, the way a host checks what it copied
 * The input file is {"stories":[{"job":"<job folder>","topics":["electricity","ohms-law"],"id":"optional-id"}]}. Each job must be done and must have a story-package folder
 * (a story job run with options.storyPackage "only" or true). Only that folder is copied, never the job folder. No server, no model, no network.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { z } from "zod";
import { LessonRequest, buildPack, checkPack, type PackInputStory } from "../packages/pipeline";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** Every file under a folder, as a map from the path relative to it (with forward slashes) to its bytes. */
function readTree(root: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.set(relative(root, full).split("\\").join("/"), readFileSync(full));
    }
  };
  walk(root);
  return out;
}
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (args.includes("--check")) {
  const dir = resolve(flag("--check") ?? "");
  if (!existsSync(join(dir, "manifest.json"))) fail(`usage: story-pack.ts --check <pack folder>   (${dir} has no manifest.json)`);
  const files = readTree(dir);
  let manifest: unknown;
  try {
    manifest = JSON.parse(Buffer.from(files.get("manifest.json")!).toString("utf8"));
  } catch {
    fail("manifest.json is not JSON");
  }
  const problems = checkPack(manifest, files);
  if (problems.length > 0) {
    for (const p of problems) console.error(`  ${p.code}: ${p.message}`);
    fail(`the pack is not valid: ${problems.length} problem(s)`);
  }
  const m = manifest as { entries: unknown[]; files: unknown[]; packHash: string };
  console.log(`ok: ${m.entries.length} story(ies), ${m.files.length} files, pack hash ${m.packHash}`);
  process.exit(0);
}

const Input = z.object({ stories: z.array(z.object({ job: z.string().min(1), topics: z.array(z.string()), id: z.string().optional() }).strict()).min(1) }).strict();
const inputPath = resolve(args.find((a) => !a.startsWith("--") && a !== flag("--out")) ?? "");
if (!existsSync(inputPath) || !statSync(inputPath).isFile()) fail("usage: story-pack.ts <input.json> [--out <folder>]   |   story-pack.ts --check <folder>");
const parsed = Input.safeParse(JSON.parse(readFileSync(inputPath, "utf8")));
if (!parsed.success) fail(`the input file is not {"stories":[{"job","topics","id"?}]}: ${parsed.error.issues[0]!.path.join(".")}: ${parsed.error.issues[0]!.message}`);

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const stories: PackInputStory[] = [];
for (const s of parsed.success ? parsed.data.stories : []) {
  const job = resolve(s.job);
  const pkg = join(job, "story-package");
  if (!existsSync(pkg)) fail(`${s.job}: no story-package folder (run the job with options.storyPackage "only" or true first)`);
  const result = JSON.parse(readFileSync(join(job, "result.json"), "utf8")) as { status?: string };
  if (result.status !== "done") fail(`${s.job}: the job's status is ${result.status ?? "unknown"}, not done`);
  const request = LessonRequest.parse(JSON.parse(readFileSync(join(job, "request.json"), "utf8")));
  const title = (request.story as { title?: unknown } | undefined)?.title;
  if (typeof title !== "string") fail(`${s.job}: the job is not a story job (its request has no story title)`);
  const provenance = JSON.parse(readFileSync(join(job, "provenance.json"), "utf8")) as { content?: { checkedByPerson?: boolean; approvedBy?: string | null } };
  stories.push({
    id: s.id ?? slug(request.requestId),
    title: title as string,
    curriculum: { board: request.curriculum.board, grade: request.curriculum.grade, subject: request.curriculum.subject },
    topics: s.topics,
    files: readTree(pkg),
    content: { checkedByPerson: provenance.content?.checkedByPerson === true, approvedBy: provenance.content?.approvedBy ?? null },
  });
}

const out = resolve(flag("--out") ?? "dist/story-pack");
// an existing folder is replaced only if it is empty or is an earlier story pack
if (existsSync(out)) {
  const earlier = existsSync(join(out, "manifest.json")) && (JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { kind?: string }).kind === "story-pack";
  if (!earlier && readdirSync(out).length > 0) fail(`${out} exists and is not a story pack: choose another folder with --out`);
}
let pack;
try {
  pack = buildPack(stories);
} catch (e) {
  fail(`no pack was made: ${(e as Error).message}`);
}
rmSync(out, { recursive: true, force: true });
for (const [path, bytes] of pack!.files) {
  mkdirSync(dirname(join(out, path)), { recursive: true });
  writeFileSync(join(out, path), bytes);
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(pack!.manifest, null, 2) + "\n");
for (const e of pack!.manifest.entries) console.log(`  ${e.id}: ${e.title} | ${e.locale} | ${(e.totalMs / 1000).toFixed(1)} s | ${e.downloadBytes} bytes | ${e.state} | voice ${e.voice.status}`);
console.log(`story pack: ${pack!.manifest.entries.length} story(ies), ${pack!.manifest.files.length} files, pack hash ${pack!.manifest.packHash}`);
console.log(`written to ${out}`);
