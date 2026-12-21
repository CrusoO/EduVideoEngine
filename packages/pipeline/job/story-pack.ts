import { z } from "zod";
import { checkPackage, packageSha256, type PackageManifest } from "./story-package";

/**
 * The story pack (ADR 0135): one folder of finished story packages (ADR 0127) and a manifest that says which story is for which topic and lists every file with its hash.
 * A host copies the folder, runs checkPack on it, and plays an entry's page in a frame. Everything here is pure: no file is read or written (scripts/story-pack.ts does that),
 * no clock is read (the manifest holds no date), and nothing about a student is known.
 */

export const STORY_PACK_VERSION = 1;
export const STORY_PACK_CONTRACT = "0.13";
const ID = /^[a-z0-9][a-z0-9-]{2,47}$/;
const TOPIC = /^[a-z0-9][a-z0-9-]{1,39}$/;
/** The only files a story package holds (ADR 0127). A pack refuses any other file, so a job's request, events, state or a stray secret cannot ride along. */
const STORY_FILE = /^(index\.html|manifest\.json|voice\.(opus|m4a)|fonts\/[A-Za-z0-9._-]+\.woff2|katex\/katex\.min\.css|katex\/fonts\/[A-Za-z0-9._-]+\.woff2)$/;

export type PackContent = { checkedByPerson: boolean; approvedBy: string | null };
export type PackEntry = {
  id: string;
  title: string;
  locale: string;
  curriculum: { board: string; grade: number; subject: string };
  topics: string[];
  /** the story's page inside the pack */
  path: string;
  totalMs: number;
  downloadBytes: number;
  /** the sha256 of the story's own manifest.json */
  manifestSha256: string;
  voice: { id: string; status: string; credit: string };
  content: PackContent;
  state: "draft" | "approved";
};
export type PackManifest = {
  kind: "story-pack";
  packVersion: number;
  contract: string;
  entries: PackEntry[];
  files: Array<{ path: string; sha256: string; bytes: number }>;
  packHash: string;
};
export type PackInputStory = {
  id: string;
  title: string;
  curriculum: { board: string; grade: number; subject: string };
  topics: string[];
  /** the files of the story package folder, paths relative to it, manifest.json included */
  files: ReadonlyMap<string, Uint8Array>;
  content: PackContent;
};
export type PackProblem = {
  code: "bad_manifest" | "no_entries" | "bad_id" | "duplicate_id" | "bad_topics" | "bad_path" | "duplicate_path" | "file_missing" | "size_mismatch" | "hash_mismatch" | "unlisted_file" | "orphan_file" | "story_invalid" | "bad_file" | "story_manifest_mismatch" | "entry_mismatch" | "state_mismatch" | "pack_hash_mismatch";
  id?: string;
  path?: string;
  message: string;
};

const Voice = z.object({ id: z.string(), status: z.string(), credit: z.string() }).strict();
const Entry = z
  .object({
    id: z.string(),
    title: z.string().min(1).max(120),
    locale: z.string().min(2),
    curriculum: z.object({ board: z.string().min(1), grade: z.number().int(), subject: z.string().min(1) }).strict(),
    topics: z.array(z.string()),
    path: z.string(),
    totalMs: z.number().nonnegative(),
    downloadBytes: z.number().nonnegative(),
    manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
    voice: Voice,
    content: z.object({ checkedByPerson: z.boolean(), approvedBy: z.string().nullable() }).strict(),
    state: z.enum(["draft", "approved"]),
  })
  .strict();
const Manifest = z
  .object({
    kind: z.literal("story-pack"),
    packVersion: z.literal(STORY_PACK_VERSION),
    contract: z.literal(STORY_PACK_CONTRACT),
    entries: z.array(Entry),
    files: z.array(z.object({ path: z.string(), sha256: z.string(), bytes: z.number().int().nonnegative() }).strict()),
    packHash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

/** A story is approved only when a person has checked it and a person is named; every other case is a draft. */
export const entryState = (c: PackContent): "draft" | "approved" => (c.checkedByPerson && typeof c.approvedBy === "string" && c.approvedBy.trim() !== "" ? "approved" : "draft");

const byPath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
/** The hash of the pack: the lines "<path> <sha256>" of the files in path order. The root manifest is not in it, so the hash can be written in the manifest. */
export const packHashOf = (files: Array<{ path: string; sha256: string }>): string => packageSha256([...files].sort(byPath).map((f) => `${f.path} ${f.sha256}\n`).join(""));

/** A path inside a story folder of the pack: it starts with stories/ (so it is relative and has no drive or address in front), and it goes nowhere else (no "..", no backslash). */
const inStories = (p: string): boolean => p.startsWith("stories/") && !p.includes("..") && !p.includes("\\");
type Parsed = { ok: true; value: unknown } | { ok: false };
const parseJson = (b: Uint8Array | undefined): Parsed => {
  try {
    return { ok: true, value: JSON.parse(Buffer.from(b as Uint8Array).toString("utf8")) };
  } catch {
    return { ok: false };
  }
};
/** The manifest of a story package from the bytes of its manifest.json, or nothing if the bytes are not one. */
const storyManifest = (b: Uint8Array | undefined): PackageManifest | undefined => {
  const j = parseJson(b);
  return j.ok && typeof j.value === "object" && j.value !== null && (j.value as { kind?: unknown }).kind === "story-package" ? (j.value as PackageManifest) : undefined;
};

/** Every way an input story can be wrong before a pack is made. */
function checkInput(stories: readonly PackInputStory[]): string[] {
  const out: string[] = [];
  if (stories.length === 0) out.push("a pack needs at least one story");
  const seen = new Set<string>();
  for (const s of stories) {
    if (!ID.test(s.id)) out.push(`${JSON.stringify(s.id)} is not a story id (3 to 48 characters: lower-case letters, digits and hyphens, starting with a letter or digit)`);
    if (seen.has(s.id)) out.push(`the id ${s.id} is used twice`);
    seen.add(s.id);
    if (s.topics.length < 1 || s.topics.length > 8 || new Set(s.topics).size !== s.topics.length || s.topics.some((t) => !TOPIC.test(t))) out.push(`${s.id}: topics must be 1 to 8 different labels of 2 to 40 characters (lower-case letters, digits and hyphens)`);
    if (s.title.trim() === "" || s.title.length > 120) out.push(`${s.id}: the title must be 1 to 120 characters`);
  }
  return out;
}

/** The pack of the given stories, made without the final check. Tests use it to make a pack that is consistent but wrong; a caller that ships a pack uses buildPack. */
export function assemblePack(stories: readonly PackInputStory[]): { manifest: PackManifest; files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  const entries: PackEntry[] = [];
  for (const s of [...stories].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const raw = s.files.get("manifest.json");
    const sm = storyManifest(raw);
    if (!sm) throw new Error(`${s.id}: the story package has no manifest.json of kind story-package`);
    for (const [p, b] of s.files) files.set(`stories/${s.id}/${p}`, b);
    entries.push({
      id: s.id,
      title: s.title,
      locale: sm.locale,
      curriculum: { ...s.curriculum },
      topics: [...s.topics],
      path: `stories/${s.id}/index.html`,
      totalMs: sm.totalMs,
      downloadBytes: sm.downloadBytes,
      manifestSha256: packageSha256(raw!),
      voice: { ...sm.voice },
      content: { ...s.content },
      state: entryState(s.content),
    });
  }
  const list = [...files].map(([path, b]) => ({ path, sha256: packageSha256(b), bytes: b.byteLength })).sort(byPath);
  return { manifest: { kind: "story-pack", packVersion: STORY_PACK_VERSION, contract: STORY_PACK_CONTRACT, entries, files: list, packHash: packHashOf(list) }, files };
}

/** A pack from finished story packages. Throws if an input is wrong or if the pack it made would fail its own check, so a pack that leaves here is a pack that passes. */
export function buildPack(stories: readonly PackInputStory[]): { manifest: PackManifest; files: Map<string, Uint8Array> } {
  const bad = checkInput(stories);
  if (bad.length > 0) throw new Error(bad.join("; "));
  const pack = assemblePack(stories);
  const problems = checkPack(pack.manifest, new Map([...pack.files, ["manifest.json", Buffer.from(JSON.stringify(pack.manifest))]]));
  if (problems.length > 0) throw new Error(`the pack would fail its own check: ${problems.map((p) => `${p.code}: ${p.message}`).join("; ")}`);
  return pack;
}

/** Every way a pack can be wrong, found by looking at its files alone. `files` holds every file of the folder, paths relative to it, the root manifest.json included. */
export function checkPack(manifestIn: unknown, files: ReadonlyMap<string, Uint8Array>): PackProblem[] {
  const parsed = Manifest.safeParse(manifestIn);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    return [{ code: "bad_manifest", message: `the manifest is not a story pack manifest of this version: ${i.path.join(".") || "(root)"}: ${i.message}` }];
  }
  const m = parsed.data;
  const problems: PackProblem[] = [];
  if (m.entries.length === 0) problems.push({ code: "no_entries", message: "the pack has no story" });

  // the files: each one listed once, present, the size and the hash the manifest says, and none that is not listed
  const listed = new Set<string>();
  for (const f of m.files) {
    if (!inStories(f.path)) problems.push({ code: "bad_path", path: f.path, message: `${f.path} is not a plain relative path under stories/` });
    if (listed.has(f.path)) problems.push({ code: "duplicate_path", path: f.path, message: `${f.path} is listed twice` });
    listed.add(f.path);
    const b = files.get(f.path);
    if (!b) problems.push({ code: "file_missing", path: f.path, message: `${f.path} is listed in the manifest but is not in the pack` });
    else {
      if (b.byteLength !== f.bytes) problems.push({ code: "size_mismatch", path: f.path, message: `${f.path} is ${b.byteLength} bytes, the manifest says ${f.bytes}` });
      if (packageSha256(b) !== f.sha256) problems.push({ code: "hash_mismatch", path: f.path, message: `${f.path} does not match its hash in the manifest` });
    }
  }
  for (const p of [...files.keys()].sort()) if (p !== "manifest.json" && !listed.has(p)) problems.push({ code: "unlisted_file", path: p, message: `${p} is in the pack but not in the manifest` });
  for (const p of [...new Set([...files.keys(), ...listed])].sort()) if (p.startsWith("stories/") && !STORY_FILE.test(p.split("/").slice(2).join("/"))) problems.push({ code: "bad_file", path: p, message: `${p} is not a file a story package holds` });
  if (packHashOf(m.files) !== m.packHash) problems.push({ code: "pack_hash_mismatch", message: "the pack hash is not the hash of the listed files" });

  // the entries: one folder each, and what each says is what the story's own manifest says
  const ids = new Set<string>();
  for (const e of m.entries) {
    if (!ID.test(e.id)) problems.push({ code: "bad_id", id: e.id, message: `${JSON.stringify(e.id)} is not a story id` });
    if (ids.has(e.id)) problems.push({ code: "duplicate_id", id: e.id, message: `the id ${e.id} is used twice` });
    ids.add(e.id);
    if (e.topics.length < 1 || e.topics.length > 8 || new Set(e.topics).size !== e.topics.length || e.topics.some((t) => !TOPIC.test(t))) problems.push({ code: "bad_topics", id: e.id, message: `${e.id}: topics must be 1 to 8 different labels of 2 to 40 characters` });
    if (e.path !== `stories/${e.id}/index.html`) problems.push({ code: "bad_path", id: e.id, path: e.path, message: `${e.id}: the page must be stories/${e.id}/index.html, not ${e.path}` });
    if (e.state !== entryState(e.content)) problems.push({ code: "state_mismatch", id: e.id, message: `${e.id}: the state is ${e.state} but the content says ${entryState(e.content)}` });

    const prefix = `stories/${e.id}/`;
    const own = new Map<string, Uint8Array>();
    for (const [p, b] of files) if (p.startsWith(prefix)) own.set(p.slice(prefix.length), b);
    const raw = own.get("manifest.json");
    const sm = storyManifest(raw);
    if (!sm) {
      problems.push({ code: "story_invalid", id: e.id, message: `${e.id}: the story has no manifest.json of kind story-package` });
      continue;
    }
    if (packageSha256(raw!) !== e.manifestSha256) problems.push({ code: "story_manifest_mismatch", id: e.id, message: `${e.id}: the story's manifest.json is not the one the entry names` });
    // a file problem the pack has already reported at the file's full path is not said a second time
    const said = new Set(problems.filter((x) => x.path !== undefined).map((x) => `${x.code}|${x.path}`));
    for (const p of checkPackage(sm, own)) if (!(p.path && said.has(`${p.code}|${prefix}${p.path}`))) problems.push({ code: "story_invalid", id: e.id, ...(p.path ? { path: `${prefix}${p.path}` } : {}), message: `${e.id}: ${p.code}: ${p.message}` });
    const same: Array<[string, boolean]> = [
      ["locale", e.locale === sm.locale],
      ["totalMs", e.totalMs === sm.totalMs],
      ["downloadBytes", e.downloadBytes === sm.downloadBytes],
      ["voice", e.voice.id === sm.voice.id && e.voice.status === sm.voice.status && e.voice.credit === sm.voice.credit],
    ];
    for (const [field, ok] of same) if (!ok) problems.push({ code: "entry_mismatch", id: e.id, message: `${e.id}: ${field} is not what the story's own manifest says` });
  }
  // a file in a folder that no entry names is not part of any story
  for (const f of m.files) {
    if (f.path.startsWith("stories/") && !ids.has(f.path.split("/")[1]!)) problems.push({ code: "orphan_file", path: f.path, message: `${f.path} is in a folder that no entry names` });
  }
  return problems;
}
