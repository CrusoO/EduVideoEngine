import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { STORY_PACK_CONTRACT, assemblePack, buildManifest, buildPack, checkPack, entryState, packHashOf, type PackInputStory, type PackManifest, type PackProblem } from "../index";

// ADR 0135. Every story package here is built inside the tests (a throw at collect time would hide mutants) and is small: the rules do not depend on the size of a page.
// Each rule is tested with a corrupted pack and the exact problem it must give (code, path and message), so a changed rule or a changed message fails a test.
const sha = (b: Uint8Array | string): string => createHash("sha256").update(b).digest("hex");
const VOICE = { id: "piper:test", status: "development-only", credit: "Voice: synthetic (piper:test, development-only)" };
const P = "stories/ohm-law";

function storyFiles(tag: string, over: { page?: string; extra?: Array<[string, string]>; totalMs?: number } = {}): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>([
    ["index.html", Buffer.from(over.page ?? `<html><head></head><body>${tag}</body></html>`)],
    ["voice.opus", Buffer.from(`opus-${tag}`)],
    ["voice.m4a", Buffer.from(`m4a-${tag}-longer`)],
    ["fonts/inter-latin-400.woff2", Buffer.from("font")],
  ]);
  for (const [p, c] of over.extra ?? []) files.set(p, Buffer.from(c));
  const manifest = buildManifest(files, { contract: "0.7", locale: "en-IN", totalMs: over.totalMs ?? 60_000, voice: VOICE });
  files.set("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n"));
  return files;
}
const input = (id: string, over: Partial<PackInputStory> = {}): PackInputStory => ({
  id,
  title: `Story ${id}`,
  curriculum: { board: "CBSE", grade: 10, subject: "physics" },
  topics: ["electricity", "ohms-law"],
  files: storyFiles(id),
  content: { checkedByPerson: false, approvedBy: null },
  ...over,
});
type Pack = { manifest: PackManifest; files: Map<string, Uint8Array> };
const withManifest = (pack: Pack): Map<string, Uint8Array> => new Map([...pack.files, ["manifest.json", Buffer.from(JSON.stringify(pack.manifest))]]);
const problems = (m: unknown, f: ReadonlyMap<string, Uint8Array>): PackProblem[] => checkPack(m, f);
const clone = (m: PackManifest): PackManifest => JSON.parse(JSON.stringify(m)) as PackManifest;
const good = (): Pack => buildPack([input("ohm-law"), input("wave-speed")]);
const HEX = "a".repeat(64);

describe("a story pack (ADR 0135)", () => {
  it("is made from story packages, passes its own check, and holds every story under its own folder", () => {
    const pack = good();
    expect(problems(pack.manifest, withManifest(pack))).toEqual([]);
    expect(pack.manifest.kind).toBe("story-pack");
    expect(pack.manifest.packVersion).toBe(1);
    expect(STORY_PACK_CONTRACT).toBe("0.13");
    expect(pack.manifest.contract).toBe("0.13");
    expect(pack.manifest.entries.map((e) => e.id)).toEqual(["ohm-law", "wave-speed"]);
    expect(pack.manifest.entries[0]).toMatchObject({ title: "Story ohm-law", path: `${P}/index.html`, locale: "en-IN", totalMs: 60_000, state: "draft", voice: VOICE, topics: ["electricity", "ohms-law"], curriculum: { board: "CBSE", grade: 10, subject: "physics" }, content: { checkedByPerson: false, approvedBy: null } });
    // every file of every story, the story's own manifest included, and nothing else
    const paths = pack.manifest.files.map((f) => f.path);
    expect(paths).toContain(`${P}/manifest.json`);
    expect(paths).toContain("stories/wave-speed/voice.opus");
    expect(paths.length).toBe(2 * 5);
    expect([...pack.files.keys()].sort()).toEqual(paths);
  });

  it("puts the entries and the files in order whatever order the stories are given in", () => {
    const pack = buildPack([input("wave-speed"), input("ohm-law"), input("abc")]);
    expect(pack.manifest.entries.map((e) => e.id)).toEqual(["abc", "ohm-law", "wave-speed"]);
    const paths = pack.manifest.files.map((f) => f.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths[0]).toBe("stories/abc/fonts/inter-latin-400.woff2");
    expect(paths[paths.length - 1]).toBe("stories/wave-speed/voice.opus");
    expect(JSON.stringify(buildPack([input("abc"), input("ohm-law"), input("wave-speed")]).manifest)).toBe(JSON.stringify(pack.manifest));
  });

  it("holds the hash of each file, the hash of each story's manifest and the hash of the pack, each worked out here", () => {
    const pack = buildPack([input("ohm-law")]);
    const f = pack.manifest.files.find((x) => x.path === `${P}/index.html`)!;
    expect(f.sha256).toBe(sha("<html><head></head><body>ohm-law</body></html>"));
    expect(f.bytes).toBe(Buffer.byteLength("<html><head></head><body>ohm-law</body></html>"));
    expect(pack.manifest.entries[0]!.manifestSha256).toBe(sha(pack.files.get(`${P}/manifest.json`)!));
    const lines = pack.manifest.files.map((x) => `${x.path} ${x.sha256}\n`).join("");
    expect(pack.manifest.packHash).toBe(sha(lines));
    expect(packHashOf(pack.manifest.files.slice().reverse())).toBe(pack.manifest.packHash);
    expect(packHashOf([{ path: "stories/b/x", sha256: "2" }, { path: "stories/a/x", sha256: "1" }, { path: "stories/c/x", sha256: "3" }])).toBe(sha("stories/a/x 1\nstories/b/x 2\nstories/c/x 3\n"));
  });

  it("is the same bytes when it is made again, and a changed byte of a story changes the pack hash", () => {
    const a = buildPack([input("ohm-law")]);
    const b = buildPack([input("ohm-law")]);
    expect(JSON.stringify(a.manifest)).toBe(JSON.stringify(b.manifest));
    const c = buildPack([input("ohm-law", { files: storyFiles("ohm-law", { page: "<html><head></head><body>changed</body></html>" }) })]);
    expect(c.manifest.packHash).not.toBe(a.manifest.packHash);
  });

  it("is a draft until a person has checked it and a person is named", () => {
    const cases: Array<[boolean, string | null, "draft" | "approved"]> = [
      [false, null, "draft"],
      [true, null, "draft"],
      [true, "", "draft"],
      [true, "   ", "draft"],
      [false, "Asha", "draft"],
      [true, "Asha", "approved"],
    ];
    for (const [checked, by, want] of cases) {
      expect(entryState({ checkedByPerson: checked, approvedBy: by }), `${checked} ${JSON.stringify(by)}`).toBe(want);
      const pack = buildPack([input("ohm-law", { content: { checkedByPerson: checked, approvedBy: by } })]);
      expect(pack.manifest.entries[0]!.state).toBe(want);
      expect(pack.manifest.entries[0]!.content).toEqual({ checkedByPerson: checked, approvedBy: by });
    }
  });
});

describe("a story pack is refused before it is made, with the reason", () => {
  const msg = (stories: PackInputStory[]): string => {
    try {
      buildPack(stories);
    } catch (e) {
      return (e as Error).message;
    }
    return "(made)";
  };
  const TOPICS_MSG = "ohm-law: topics must be 1 to 8 different labels of 2 to 40 characters (lower-case letters, digits and hyphens)";
  it("with no story", () => expect(msg([])).toBe("a pack needs at least one story"));
  it("with an id that is not 3 to 48 lower-case letters, digits and hyphens", () => {
    for (const id of ["Ohm-law", "ab", "a".repeat(49), "-ohm", "ohm law", "ohm_law", ""]) {
      expect(msg([input(id)]), JSON.stringify(id)).toBe(`${JSON.stringify(id)} is not a story id (3 to 48 characters: lower-case letters, digits and hyphens, starting with a letter or digit)`);
    }
    expect(msg([input("abc"), input("a".repeat(48))])).toBe("(made)");
    expect(msg([input("0ab")])).toBe("(made)");
  });
  it("with the same id twice", () => expect(msg([input("ohm-law"), input("ohm-law")])).toBe("the id ohm-law is used twice"));
  it("with topics that are none, more than 8, repeated, or not plain labels", () => {
    for (const topics of [[], ["a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1", "i1"], ["ohm", "ohm"], ["Ohm"], ["x"], ["a".repeat(41)], ["-ohm"], ["ohm", "Ohm"], ["ohm law"]]) {
      expect(msg([input("ohm-law", { topics })]), JSON.stringify(topics)).toBe(TOPICS_MSG);
    }
    for (const topics of [["ab"], ["a".repeat(40)], ["ab", "a".repeat(40), "a1", "b1", "c1", "d1", "e1", "f1"], ["0a"]]) expect(msg([input("ohm-law", { topics })]), JSON.stringify(topics)).toBe("(made)");
  });
  it("with an empty or a very long title", () => {
    expect(msg([input("ohm-law", { title: "  " })])).toBe("ohm-law: the title must be 1 to 120 characters");
    expect(msg([input("ohm-law", { title: "x".repeat(121) })])).toBe("ohm-law: the title must be 1 to 120 characters");
    expect(msg([input("ohm-law", { title: "x".repeat(120) })])).toBe("(made)");
    expect(msg([input("ohm-law", { title: "x" })])).toBe("(made)");
  });
  it("says every reason at once, in order, divided by a semicolon", () => {
    expect(msg([input("Ohm", { topics: [], title: "" })])).toBe(`"Ohm" is not a story id (3 to 48 characters: lower-case letters, digits and hyphens, starting with a letter or digit); Ohm: topics must be 1 to 8 different labels of 2 to 40 characters (lower-case letters, digits and hyphens); Ohm: the title must be 1 to 120 characters`);
  });
  it("with a story that has no manifest, a manifest that is not JSON, or one that is not a story package's", () => {
    const WANT = "ohm-law: the story package has no manifest.json of kind story-package";
    const none = storyFiles("a1b");
    none.delete("manifest.json");
    expect(msg([input("ohm-law", { files: none })])).toBe(WANT);
    for (const text of ["not json", "null", "5", JSON.stringify({ kind: "lesson" }), JSON.stringify({})]) {
      const other = storyFiles("a1b");
      other.set("manifest.json", Buffer.from(text));
      expect(msg([input("ohm-law", { files: other })]), text).toBe(WANT);
    }
  });
  it("with a story package that fails its own check, naming the problems", () => {
    expect(msg([input("ohm-law", { files: storyFiles("x", { page: '<html><head></head><body><img src="https://example.com/a.png"></body></html>' }) })])).toBe(
      "the pack would fail its own check: story_invalid: ohm-law: page_network: the page names an address on the network: https://example.com/a.png",
    );
    expect(msg([input("ohm-law", { files: storyFiles("x", { extra: [["request.json", "x"], [".env", "x"]] }) })])).toBe(
      `the pack would fail its own check: bad_file: ${P}/.env is not a file a story package holds; bad_file: ${P}/request.json is not a file a story package holds`,
    );
  });
});

describe("a story pack that is wrong is refused (one corrupted pack for each rule)", () => {
  it("a manifest that is not a story pack manifest of this version", () => {
    const g = good();
    const m = clone(g.manifest);
    const root = problems(null, withManifest(g));
    expect(root).toHaveLength(1);
    expect(root[0]!.code).toBe("bad_manifest");
    expect(root[0]!.message).toMatch(/^the manifest is not a story pack manifest of this version: \(root\): /);
    for (const [bad, where] of [
      [{ ...m, kind: "story-package" }, "kind"],
      [{ ...m, packVersion: 2 }, "packVersion"],
      [{ ...m, contract: "0.12" }, "contract"],
      [{ ...m, extra: 1 }, "(root)"],
      [{ ...m, packHash: "abc" }, "packHash"],
      [{ ...m, entries: [{ ...m.entries[0], state: "published" }] }, "entries.0.state"],
      [{ ...m, entries: [{ ...m.entries[0], title: "" }] }, "entries.0.title"],
      [{ ...m, files: [{ path: "x", sha256: "y", bytes: -1 }] }, "files.0.bytes"],
    ] as const) {
      const got = problems(bad, withManifest(g));
      expect(got.map((p) => p.code), where).toEqual(["bad_manifest"]);
      expect(got[0]!.message.startsWith(`the manifest is not a story pack manifest of this version: ${where}: `), `${where}: ${got[0]!.message}`).toBe(true);
    }
    // the hashes are exactly 64 lower-case hex digits
    for (const hash of ["a".repeat(63), "a".repeat(65), `x${HEX}`, `${HEX}x`, "A".repeat(64), "g".repeat(64), ""]) {
      expect(problems({ ...m, packHash: hash }, withManifest(g)).map((p) => p.code), `packHash ${hash.slice(0, 8)}`).toEqual(["bad_manifest"]);
      expect(problems({ ...m, entries: [{ ...m.entries[0], manifestSha256: hash }] }, withManifest(g)).map((p) => p.code), `manifestSha256 ${hash.slice(0, 8)}`).toEqual(["bad_manifest"]);
    }
  });
  it("a pack with no story", () => {
    const m: PackManifest = { kind: "story-pack", packVersion: 1, contract: STORY_PACK_CONTRACT, entries: [], files: [], packHash: packHashOf([]) };
    expect(problems(m, new Map([["manifest.json", Buffer.from("{}")]]))).toEqual([{ code: "no_entries", message: "the pack has no story" }]);
  });
  it("a listed file that is missing", () => {
    const g = good();
    g.files.delete(`${P}/voice.opus`);
    expect(problems(g.manifest, withManifest(g))).toEqual([{ code: "file_missing", path: `${P}/voice.opus`, message: `${P}/voice.opus is listed in the manifest but is not in the pack` }]);
  });
  it("a file that changed: the same size, then another size", () => {
    const g = good();
    g.files.set(`${P}/index.html`, Buffer.from("<html><head></head><body>ohm-lax</body></html>"));
    expect(problems(g.manifest, withManifest(g))).toEqual([{ code: "hash_mismatch", path: `${P}/index.html`, message: `${P}/index.html does not match its hash in the manifest` }]);
    g.files.set(`${P}/index.html`, Buffer.from("short"));
    expect(problems(g.manifest, withManifest(g))).toEqual([
      { code: "size_mismatch", path: `${P}/index.html`, message: `${P}/index.html is 5 bytes, the manifest says 46` },
      { code: "hash_mismatch", path: `${P}/index.html`, message: `${P}/index.html does not match its hash in the manifest` },
    ]);
  });
  it("a file that is in the folder and not in the manifest", () => {
    const g = good();
    g.files.set(`${P}/fonts/extra.woff2`, Buffer.from("x"));
    expect(problems(g.manifest, withManifest(g))).toEqual([{ code: "unlisted_file", path: `${P}/fonts/extra.woff2`, message: `${P}/fonts/extra.woff2 is in the pack but not in the manifest` }]);
  });
  it("says several unlisted files in path order, whatever order the folder gave them in", () => {
    const g = good();
    g.files.set(`${P}/fonts/z.woff2`, Buffer.from("z"));
    g.files.set(`${P}/fonts/a.woff2`, Buffer.from("a"));
    expect(problems(g.manifest, withManifest(g)).map((p) => p.path)).toEqual([`${P}/fonts/a.woff2`, `${P}/fonts/z.woff2`]);
  });
  it("a path that goes nowhere plain: outside stories/, up a folder, or with a backslash", () => {
    for (const path of ["/etc/passwd", "stories/ohm-law/../../secret", "stories/ohm-law/a\\b", "stories\\ohm-law\\x", "C:/x", "https:/x", "voice.opus", "", "story/ohm-law/x", "Stories/ohm-law/x"]) {
      const g = good();
      const m = clone(g.manifest);
      m.files.push({ path, sha256: sha("x"), bytes: 1 });
      expect(problems(m, withManifest(g)), JSON.stringify(path)).toContainEqual({ code: "bad_path", path, message: `${path} is not a plain relative path under stories/` });
    }
    // a path outside stories/ is a bad path and is not also a file of a folder that no entry names
    const outside = good();
    const om = clone(outside.manifest);
    om.files.push({ path: "voice.opus", sha256: sha("x"), bytes: 1 });
    expect(problems(om, withManifest(outside)).filter((p) => p.code === "orphan_file")).toEqual([]);
    // a path that is plain is not refused for its shape
    const g = good();
    const m = clone(g.manifest);
    m.files.push({ path: "stories/ohm-law/fonts/a.b-c_d.woff2", sha256: sha("x"), bytes: 1 });
    expect(problems(m, withManifest(g)).filter((p) => p.code === "bad_path")).toEqual([]);
  });
  it("a file listed twice", () => {
    const g = good();
    const m = clone(g.manifest);
    const first = m.files[0]!;
    m.files.push({ ...first });
    expect(problems(m, withManifest(g))).toContainEqual({ code: "duplicate_path", path: first.path, message: `${first.path} is listed twice` });
  });
  it("a file a story package never holds (a job's request, events or a secret), listed or not", () => {
    const bad = ["request.json", "events.jsonl", "state.json", ".env", "provenance.json", "fonts/a.ttf", "fonts/sub/a.woff2", "katex/x.js", "notes.txt", "xindex.html", "index.html.bak", "a/index.html", "voice.ogg", "voice.opus.txt", "xvoice.opus", "katex/katex.min.css.map", "xkatex/katex.min.css", "katex/fonts/a.ttf", "katex/fonts/a/b.woff2", "fonts/.woff2x", "fonts/a.woff2.js", "ffonts/a.woff2", "manifest.json.bak"];
    for (const name of bad) {
      const files = storyFiles("a1b", { extra: [[name, "secret"]] });
      const pack = assemblePack([input("ohm-law", { files })]);
      const found = problems(pack.manifest, withManifest(pack)).filter((p) => p.code === "bad_file");
      expect(found, name).toEqual([{ code: "bad_file", path: `${P}/${name}`, message: `${P}/${name} is not a file a story package holds` }]);
      expect(() => buildPack([input("ohm-law", { files })]), name).toThrow(/bad_file/);
      // a file that is in the folder but nobody listed is also refused
      const g = good();
      g.files.set(`${P}/${name}`, Buffer.from("x"));
      expect(problems(g.manifest, withManifest(g)).map((p) => p.code), `unlisted ${name}`).toContain("bad_file");
    }
    // the files a package does hold pass, including the KaTeX ones
    const ok = storyFiles("a1b", { extra: [["katex/katex.min.css", "css"], ["katex/fonts/KaTeX_Main-Regular.woff2", "f"], ["fonts/atkinson-hyperlegible-latin-700.woff2", "f"]] });
    expect(() => buildPack([input("ohm-law", { files: ok })])).not.toThrow();
  });
  it("a pack hash that is not the hash of the listed files", () => {
    const g = good();
    const m = clone(g.manifest);
    m.packHash = sha("something else");
    expect(problems(m, withManifest(g))).toEqual([{ code: "pack_hash_mismatch", message: "the pack hash is not the hash of the listed files" }]);
  });
  it("an entry whose story manifest is not the one it names", () => {
    const g = good();
    const m = clone(g.manifest);
    m.entries[0]!.manifestSha256 = sha("another");
    expect(problems(m, withManifest(g))).toEqual([{ code: "story_manifest_mismatch", id: "ohm-law", message: "ohm-law: the story's manifest.json is not the one the entry names" }]);
  });
  it("an entry that says something other than the story's own manifest", () => {
    for (const [field, change] of [
      ["locale", (e: PackManifest["entries"][0]) => void (e.locale = "hi-IN")],
      ["totalMs", (e: PackManifest["entries"][0]) => void (e.totalMs = 1)],
      ["downloadBytes", (e: PackManifest["entries"][0]) => void (e.downloadBytes = 1)],
      ["voice", (e: PackManifest["entries"][0]) => void (e.voice = { ...e.voice, status: "production" })],
      ["voice", (e: PackManifest["entries"][0]) => void (e.voice = { ...e.voice, id: "other" })],
      ["voice", (e: PackManifest["entries"][0]) => void (e.voice = { ...e.voice, credit: "Voice: a person" })],
    ] as const) {
      const g = good();
      const m = clone(g.manifest);
      change(m.entries[0]!);
      expect(problems(m, withManifest(g)), field).toEqual([{ code: "entry_mismatch", id: "ohm-law", message: `ohm-law: ${field} is not what the story's own manifest says` }]);
    }
  });
  it("a state that is not what the content says", () => {
    const g = good();
    const m = clone(g.manifest);
    m.entries[0]!.state = "approved"; // nobody checked it
    expect(problems(m, withManifest(g))).toEqual([{ code: "state_mismatch", id: "ohm-law", message: "ohm-law: the state is approved but the content says draft" }]);
    const n = clone(g.manifest);
    n.entries[0]!.content = { checkedByPerson: true, approvedBy: "Asha" }; // a person approved it, the entry still says draft
    expect(problems(n, withManifest(g))).toEqual([{ code: "state_mismatch", id: "ohm-law", message: "ohm-law: the state is draft but the content says approved" }]);
  });
  it("an entry whose page is not its own folder's page", () => {
    const g = good();
    const m = clone(g.manifest);
    m.entries[0]!.path = "stories/wave-speed/index.html";
    expect(problems(m, withManifest(g))).toEqual([{ code: "bad_path", id: "ohm-law", path: "stories/wave-speed/index.html", message: "ohm-law: the page must be stories/ohm-law/index.html, not stories/wave-speed/index.html" }]);
  });
  it("an id used twice, an id that is not plain", () => {
    const g = good();
    const d = clone(g.manifest);
    d.entries[1]!.id = "ohm-law";
    d.entries[1]!.path = `${P}/index.html`;
    expect(problems(d, withManifest(g))).toContainEqual({ code: "duplicate_id", id: "ohm-law", message: "the id ohm-law is used twice" });
    for (const id of ["Ohm", "ab", "a".repeat(49), "-ab"]) {
      const b = clone(g.manifest);
      b.entries[0]!.id = id;
      expect(problems(b, withManifest(g)), id).toContainEqual({ code: "bad_id", id, message: `${JSON.stringify(id)} is not a story id` });
    }
    const ok = clone(g.manifest);
    expect(problems(ok, withManifest(g)).filter((p) => p.code === "bad_id")).toEqual([]);
  });
  it("topics that are none, too many, repeated, or not plain, and the ones that are fine", () => {
    const g = good();
    const bad = (topics: string[]): PackProblem[] => {
      const t = clone(g.manifest);
      t.entries[0]!.topics = topics;
      return problems(t, withManifest(g)).filter((p) => p.code === "bad_topics");
    };
    for (const topics of [[], ["a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1", "i1"], ["ohm", "ohm"], ["Ohm"], ["x"], ["a".repeat(41)], ["ohm", "Ohm"]]) {
      expect(bad(topics), JSON.stringify(topics)).toEqual([{ code: "bad_topics", id: "ohm-law", message: "ohm-law: topics must be 1 to 8 different labels of 2 to 40 characters" }]);
    }
    for (const topics of [["ab"], ["a".repeat(40)], ["a1", "b1", "c1", "d1", "e1", "f1", "g1", "h1"]]) expect(bad(topics), JSON.stringify(topics)).toEqual([]);
  });
  it("a story package that is wrong inside: no voice file, a page that fetches", () => {
    const keep = new Map([...storyFiles("a1b")].filter(([p]) => p !== "voice.opus" && p !== "voice.m4a" && p !== "manifest.json"));
    keep.set("manifest.json", Buffer.from(JSON.stringify(buildManifest(keep, { contract: "0.7", locale: "en-IN", totalMs: 60_000, voice: VOICE }))));
    const none = assemblePack([input("ohm-law", { files: keep })]);
    expect(problems(none.manifest, withManifest(none))).toEqual([{ code: "story_invalid", id: "ohm-law", message: "ohm-law: no_audio: the package has no voice file" }]);
    const net = assemblePack([input("ohm-law", { files: storyFiles("x", { page: '<html><head></head><body><script src="http://cdn.example/x.js"></script></body></html>' }) })]);
    expect(problems(net.manifest, withManifest(net))).toEqual([{ code: "story_invalid", id: "ohm-law", path: `${P}/index.html`, message: "ohm-law: page_network: the page names an address on the network: http://cdn.example/x.js" }]);
  });
  it("a story whose manifest.json is gone, is not JSON, or is not a story package's", () => {
    const WANT = { code: "story_invalid", id: "ohm-law", message: "ohm-law: the story has no manifest.json of kind story-package" };
    const gone = good();
    gone.files.delete(`${P}/manifest.json`);
    expect(problems(gone.manifest, withManifest(gone))).toContainEqual(WANT);
    for (const text of ["not json", "null", JSON.stringify({ kind: "lesson" })]) {
      const g = good();
      g.files.set(`${P}/manifest.json`, Buffer.from(text));
      expect(problems(g.manifest, withManifest(g)), text).toContainEqual(WANT);
    }
  });
  it("a file in a folder that no entry names", () => {
    const g = good();
    const m = clone(g.manifest);
    g.files.set("stories/other/index.html", Buffer.from("x"));
    m.files.push({ path: "stories/other/index.html", sha256: sha("x"), bytes: 1 });
    m.files.sort((a, b) => (a.path < b.path ? -1 : 1));
    m.packHash = packHashOf(m.files);
    expect(problems(m, withManifest(g))).toEqual([{ code: "orphan_file", path: "stories/other/index.html", message: "stories/other/index.html is in a folder that no entry names" }]);
  });
  it("says each problem once: a changed file is a problem of the pack and is not said again for its story", () => {
    const g = good();
    g.files.set(`${P}/voice.m4a`, Buffer.from("m4a-ohm-law-longer".replace("m4a", "xxx")));
    const got = problems(g.manifest, withManifest(g));
    expect(got).toHaveLength(1);
    expect(got[0]!.code).toBe("hash_mismatch");
  });
});
