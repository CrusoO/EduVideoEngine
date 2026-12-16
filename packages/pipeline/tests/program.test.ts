import { beforeEach, describe, expect, it } from "vitest";
import { quadraticRootsV1, referenceLesson } from "@eve/schema";
import { DEFAULT_PATH, PROGRAM_LESSON_BUDGET_BYTES, Program, checkProgram, choosePath, type ProgramLesson } from "../index";

// Two real, valid lessons of the same skill stand in for the two paths of a program on the sum of the roots of a quadratic. (A real program needs lessons written for its misconceptions; this is a test of the checker.)
const A = quadraticRootsV1 as unknown as { bundleId: string; hashes: { bundle: string } };
const B = referenceLesson as unknown as { bundleId: string; hashes: { bundle: string } };
const lessons = (): Map<string, ProgramLesson> =>
  new Map([
    [A.bundleId, { bundle: structuredClone(quadraticRootsV1), report: { assurance: { passes: true, verified: true } }, bytes: 90_000 }],
    [B.bundleId, { bundle: structuredClone(referenceLesson), report: { assurance: { passes: true, verified: null } }, bytes: 120_000 }],
  ]);
const clean = (): Program => ({
  kind: "program",
  version: 1,
  id: "sum-of-roots",
  topic: "The sum of the roots of a quadratic",
  locales: ["en-IN"],
  diagnosis: [
    { id: "q1", question: "For x squared minus 5x plus 6 equals 0, what is the sum of the roots?", options: [{ id: "a", text: "5", correct: true }, { id: "b", text: "minus 5", correct: false, misconceptionId: "sign-of-b" }, { id: "c", text: "6", correct: false, misconceptionId: "product-for-sum" }] },
    { id: "q2", question: "For x squared plus 7x plus 10 equals 0, what is the sum of the roots?", options: [{ id: "a", text: "minus 7", correct: true }, { id: "b", text: "7", correct: false, misconceptionId: "sign-of-b" }, { id: "c", text: "10", correct: false, misconceptionId: "product-for-sum" }] },
  ],
  paths: [
    { misconceptionId: "sign-of-b", lessons: { "en-IN": { bundleId: B.bundleId, bundleHash: B.hashes.bundle } }, rungs: ["Look at the sign of the middle number first."] },
    { misconceptionId: "product-for-sum", lessons: { "en-IN": { bundleId: A.bundleId, bundleHash: A.hashes.bundle } } },
    { misconceptionId: DEFAULT_PATH, lessons: { "en-IN": { bundleId: A.bundleId, bundleHash: A.hashes.bundle } } },
  ],
});
const codes = (p: unknown, l = lessons()) => checkProgram(p, l).map((x) => x.code);

describe("a program of lessons chosen by diagnosis (ADR 0128)", () => {
  it("accepts a program whose diagnosis, paths and lessons all agree", () => {
    expect(checkProgram(clean(), lessons())).toEqual([]);
  });

  // one corrupted program for each way a program can be wrong; each must be refused for that reason alone
  it("rejects a program that does not fit the schema, with the place", () => {
    const p = { ...clean(), version: 2 };
    expect(checkProgram(p, lessons())).toEqual([{ code: "schema", path: "version", message: expect.any(String) }]);
    expect(codes({ ...clean(), extra: 1 })).toEqual(["schema"]);
    expect(codes({ ...clean(), diagnosis: [] })).toEqual(["schema"]);
    expect(codes(null)).toEqual(["schema"]);
  });
  it("rejects a question with no right answer, or two", () => {
    const none = clean();
    none.diagnosis[0]!.options[0]!.correct = false;
    none.diagnosis[0]!.options[0]!.misconceptionId = "sign-of-b";
    expect(codes(none)).toEqual(["no_correct_option"]);
    const two = clean();
    two.diagnosis[0]!.options[1]!.correct = true;
    delete two.diagnosis[0]!.options[1]!.misconceptionId;
    expect(codes(two)).toEqual(["many_correct_options"]);
  });
  it("rejects a wrong answer that names no misconception, and a right answer that names one", () => {
    const a = clean();
    delete a.diagnosis[0]!.options[2]!.misconceptionId;
    expect(checkProgram(a, lessons())).toEqual([{ code: "wrong_option_untagged", path: "diagnosis.q1.c", message: "the wrong answer c of question q1 names no misconception" }]);
    const b = clean();
    b.diagnosis[0]!.options[0]!.misconceptionId = "sign-of-b";
    expect(codes(b)).toEqual(["correct_option_tagged"]);
  });
  it("rejects a repeated question or option id", () => {
    const q = clean();
    q.diagnosis[1]!.id = "q1";
    expect(codes(q)).toEqual(["duplicate_id"]);
    const o = clean();
    o.diagnosis[0]!.options[1]!.id = "a";
    expect(codes(o)).toEqual(["duplicate_id"]);
  });
  it("rejects a misconception with no path, a path no answer can reach, and a missing or doubled default", () => {
    const none = clean();
    none.paths = none.paths.filter((x) => x.misconceptionId !== "product-for-sum");
    expect(checkProgram(none, lessons())).toEqual([{ code: "no_path", path: "paths.product-for-sum", message: "no path for the misconception product-for-sum" }]);
    const orphan = clean();
    orphan.paths.push({ misconceptionId: "never-shown", lessons: { "en-IN": { bundleId: A.bundleId, bundleHash: A.hashes.bundle } } });
    expect(checkProgram(orphan, lessons())).toEqual([{ code: "orphan_path", path: "paths.never-shown", message: "the path for never-shown can never be chosen: no answer shows it" }]);
    const nodef = clean();
    nodef.paths = nodef.paths.filter((x) => x.misconceptionId !== DEFAULT_PATH);
    expect(checkProgram(nodef, lessons())).toEqual([{ code: "no_default_path", path: "paths.default", message: "there is no default path" }]);
    const twice = clean();
    twice.paths.push({ ...twice.paths[0]! });
    expect(codes(twice)).toEqual(["duplicate_path"]);
  });
  it("rejects a path with no lesson in a language of the program, or a lesson in a language the program does not have", () => {
    const m = clean();
    m.locales = ["en-IN", "hi-IN"];
    expect(codes(m)).toEqual(["missing_locale", "missing_locale", "missing_locale"]);
    const u = clean();
    u.paths[0]!.lessons["hi-IN"] = { bundleId: A.bundleId, bundleHash: A.hashes.bundle };
    expect(codes(u)).toEqual(["unknown_locale"]);
  });
  it("rejects a lesson that was not given, one that is not a valid bundle, one whose hash is not the named one, and one in another language", () => {
    const l = lessons();
    l.delete(B.bundleId);
    expect(codes(clean(), l)).toEqual(["lesson_missing"]);
    const bad = lessons();
    bad.get(B.bundleId)!.bundle = { not: "a bundle" };
    expect(codes(clean(), bad)).toEqual(["lesson_invalid"]);
    const h = clean();
    h.paths[0]!.lessons["en-IN"]!.bundleHash = "0".repeat(64);
    expect(codes(h)).toEqual(["hash_mismatch"]);
    const loc = clean();
    loc.locales = ["en-GB"];
    loc.paths.forEach((x) => (x.lessons = { "en-GB": x.lessons["en-IN"]! }));
    expect(codes(loc)).toEqual(["locale_mismatch", "locale_mismatch", "locale_mismatch"]);
  });
  it("rejects a lesson with no passing build report, or one the verifier did not accept", () => {
    const none = lessons();
    delete none.get(B.bundleId)!.report;
    expect(codes(clean(), none)).toEqual(["gates_not_passed"]);
    const failed = lessons();
    failed.get(B.bundleId)!.report = { assurance: { passes: false } };
    expect(codes(clean(), failed)).toEqual(["gates_not_passed"]);
    const unverified = lessons();
    unverified.get(B.bundleId)!.report = { assurance: { passes: true, verified: false } };
    expect(codes(clean(), unverified)).toEqual(["gates_not_passed"]);
  });
  it("rejects a lesson over the size budget, and only over", () => {
    const l = lessons();
    l.get(B.bundleId)!.bytes = PROGRAM_LESSON_BUDGET_BYTES;
    expect(codes(clean(), l)).toEqual([]);
    l.get(B.bundleId)!.bytes = PROGRAM_LESSON_BUDGET_BYTES + 1;
    expect(checkProgram(clean(), l)).toEqual([{ code: "over_budget", path: "paths.sign-of-b.en-IN", message: `the lesson ${B.bundleId} is ${PROGRAM_LESSON_BUDGET_BYTES + 1} bytes; the budget is ${PROGRAM_LESSON_BUDGET_BYTES}` }]);
    expect(checkProgram(clean(), l, PROGRAM_LESSON_BUDGET_BYTES + 1)).toEqual([]);
  });
  it("rejects personal data or a secret in anything a learner is shown", () => {
    const e = clean();
    e.topic = "Ask me at someone@example.com";
    expect(checkProgram(e, lessons())).toEqual([{ code: "personal_data", message: "the program text holds a email address" }]);
    const r = clean();
    r.paths[0]!.rungs = ["Call 9876543210 now"];
    expect(codes(r)).toEqual(["personal_data"]);
  });
  it("does not change what it is given", () => {
    const p = clean();
    const l = lessons();
    const before = JSON.stringify([p, [...l]]);
    checkProgram(p, l);
    expect(JSON.stringify([p, [...l]])).toBe(before);
  });
});

describe("choosing the path from the answers", () => {
  // built before each test, not when the file is read: a program that fails to parse must fail a test, not the whole file
  let p: Program;
  beforeEach(() => {
    p = Program.parse(clean());
  });
  it("plays the default path when every answer is right or nothing was answered", () => {
    expect(choosePath(p, { q1: "a", q2: "a" })).toEqual({ path: "default", reason: "all_correct" });
    expect(choosePath(p, {})).toEqual({ path: "default", reason: "all_correct" });
  });
  it("plays the path of the misconception a wrong answer shows", () => {
    expect(choosePath(p, { q1: "b", q2: "a" })).toEqual({ path: "sign-of-b", reason: "misconception" });
    expect(choosePath(p, { q1: "a", q2: "c" })).toEqual({ path: "product-for-sum", reason: "misconception" });
  });
  it("takes the most shown misconception, and the first shown on a tie", () => {
    const three = Program.parse({ ...clean(), diagnosis: [...clean().diagnosis, { id: "q3", question: "Another one?", options: [{ id: "a", text: "yes", correct: true }, { id: "b", text: "no", correct: false, misconceptionId: "product-for-sum" }] }] });
    expect(choosePath(three, { q1: "b", q2: "c", q3: "b" })).toEqual({ path: "product-for-sum", reason: "misconception" });
    expect(choosePath(three, { q1: "b", q2: "c", q3: "a" })).toEqual({ path: "sign-of-b", reason: "misconception" });
    expect(choosePath(three, { q1: "c", q2: "b", q3: "a" })).toEqual({ path: "product-for-sum", reason: "misconception" });
  });
  it("ignores an answer that is not an option, and says so when that is all there is", () => {
    expect(choosePath(p, { q1: "zzz", q2: "a" })).toEqual({ path: "default", reason: "unknown_answer" });
    expect(choosePath(p, { q1: "zzz", q2: "b" })).toEqual({ path: "sign-of-b", reason: "misconception" });
    expect(choosePath(p, { nope: "a" })).toEqual({ path: "default", reason: "all_correct" });
  });
});

// ---- the edges of the schema and the exact words of every problem ----
import { validateBundle } from "@eve/schema";

describe("the program schema, at its edges", () => {
  const ok = (p: unknown): boolean => Program.safeParse(p).success;
  const withId = (v: string): unknown => ({ ...clean(), id: v });
  it("takes an id of letters, digits and _ . - up to 64 characters, starting with a letter or digit", () => {
    for (const v of ["a", "A9._-z", "9", "x".repeat(64)]) expect(ok(withId(v)), v).toBe(true);
    for (const v of ["", "-a", ".a", "_a", "a b", "a/b", "x".repeat(65), "a\n", "é"]) expect(ok(withId(v)), JSON.stringify(v)).toBe(false);
    const q = clean();
    q.diagnosis[0]!.id = "bad id";
    expect(ok(q)).toBe(false);
    const o = clean();
    o.diagnosis[0]!.options[0]!.misconceptionId = "bad id";
    expect(ok(o)).toBe(false);
    const p = clean();
    p.paths[0]!.misconceptionId = "bad id";
    expect(ok(p)).toBe(false);
    const r = clean();
    r.paths[0]!.lessons["en-IN"]!.bundleId = "bad id";
    expect(ok(r)).toBe(false);
  });
  it("takes a hash of exactly 64 lower-case hexadecimal characters", () => {
    const withHash = (h: string): unknown => {
      const p = clean();
      p.paths[0]!.lessons["en-IN"]!.bundleHash = h;
      return p;
    };
    expect(ok(withHash("a1".repeat(32)))).toBe(true);
    for (const h of ["a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "x" + "a".repeat(64), "a".repeat(64) + "x", "a".repeat(64) + "\n", ""]) expect(ok(withHash(h)), h).toBe(false);
  });
  it("takes a language like en-IN or eng-IN and nothing else", () => {
    const withLocale = (l: string): unknown => {
      const p = clean();
      p.locales = [l];
      p.paths.forEach((x) => (x.lessons = { [l]: x.lessons["en-IN"]! }));
      return p;
    };
    for (const l of ["en-IN", "eng-IN", "hi-IN"]) expect(ok(withLocale(l)), l).toBe(true);
    for (const l of ["e-IN", "engl-IN", "en-in", "en-I", "en-INX", "EN-IN", " en-IN", "en-IN ", "en_IN", "1n-IN", "en-1N"]) expect(ok(withLocale(l)), l).toBe(false);
  });
  it("limits the length of every text a learner is shown, and refuses an empty one", () => {
    const set = (f: (p: Program, v: string) => void, max: number): void => {
      for (const [len, want] of [[max, true], [max + 1, false], [0, false]] as const) {
        const p = clean();
        f(p, "x".repeat(len));
        expect(ok(p), `${max}: ${len}`).toBe(want);
      }
    };
    set((p, v) => (p.topic = v), 120);
    set((p, v) => (p.diagnosis[0]!.question = v), 280);
    set((p, v) => (p.diagnosis[0]!.options[0]!.text = v), 160);
    set((p, v) => (p.paths[0]!.rungs = [v]), 200);
  });
  it("limits how many of each there may be", () => {
    const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));
    const opt = (i: number) => ({ id: `o${i}`, text: "t", correct: i === 0, ...(i === 0 ? {} : { misconceptionId: "sign-of-b" }) });
    const check = (f: (p: Program, n: number) => void, good: number[], badN: number[], name: string): void => {
      for (const n of good) {
        const p = clean();
        f(p, n);
        expect(ok(p), `${name} ${n}`).toBe(true);
      }
      for (const n of badN) {
        const p = clean();
        f(p, n);
        expect(ok(p), `${name} ${n}`).toBe(false);
      }
    };
    check((p, n) => (p.locales = many(n, () => "en-IN")), [1, 8], [0, 9], "locales");
    check((p, n) => (p.diagnosis = many(n, (i) => ({ id: `q${i}`, question: "q", options: many(2, opt) }))), [1, 5], [0, 6], "questions");
    check((p, n) => (p.diagnosis[0]!.options = many(n, opt)), [2, 6], [1, 7], "options");
    check((p, n) => (p.paths = many(n, (i) => ({ misconceptionId: `m${i}`, lessons: p.paths[0]!.lessons }))), [1, 12], [0, 13], "paths");
    check((p, n) => (p.paths[0]!.rungs = many(n, () => "hint")), [0, 5], [6], "rungs");
  });
  it("refuses a field it does not know at every level, and the wrong kind or version", () => {
    const at: Array<(p: Program) => void> = [(p) => ((p as unknown as Record<string, unknown>).x = 1), (p) => ((p.diagnosis[0] as unknown as Record<string, unknown>).x = 1), (p) => ((p.diagnosis[0]!.options[0] as unknown as Record<string, unknown>).x = 1), (p) => ((p.paths[0] as unknown as Record<string, unknown>).x = 1), (p) => ((p.paths[0]!.lessons["en-IN"] as unknown as Record<string, unknown>).x = 1)];
    for (const f of at) {
      const p = clean();
      f(p);
      expect(ok(p)).toBe(false);
    }
    expect(ok({ ...clean(), kind: "lesson" })).toBe(false);
    expect(ok({ ...clean(), version: 2 })).toBe(false);
    const d = clean();
    d.paths[2]!.misconceptionId = "default";
    expect(ok(d)).toBe(true);
  });
});

describe("the exact words of every problem", () => {
  const one = (p: unknown, l = lessons()) => checkProgram(p, l);
  it("says what is wrong and where, for the diagnosis", () => {
    const a = clean();
    a.diagnosis[0]!.options[0]!.correct = false;
    a.diagnosis[0]!.options[0]!.misconceptionId = "sign-of-b";
    expect(one(a)).toStrictEqual([{ code: "no_correct_option", path: "diagnosis.q1", message: "question q1 has no right answer" }]);
    const b = clean();
    b.diagnosis[0]!.options[1]!.correct = true;
    delete b.diagnosis[0]!.options[1]!.misconceptionId;
    expect(one(b)).toStrictEqual([{ code: "many_correct_options", path: "diagnosis.q1", message: "question q1 has 2 right answers" }]);
    const c = clean();
    c.diagnosis[1]!.id = "q1";
    expect(one(c)).toStrictEqual([{ code: "duplicate_id", path: "diagnosis.q1", message: "question q1 appears twice" }]);
    const d = clean();
    d.diagnosis[0]!.options[1]!.id = "a";
    expect(one(d)).toStrictEqual([{ code: "duplicate_id", path: "diagnosis.q1.a", message: "option a appears twice in question q1" }]);
    const e = clean();
    e.diagnosis[0]!.options[0]!.misconceptionId = "sign-of-b";
    expect(one(e)).toStrictEqual([{ code: "correct_option_tagged", path: "diagnosis.q1.a", message: "the right answer a of question q1 names a misconception" }]);
  });
  it("lists the misconceptions with no path in order, and gives each path a place", () => {
    const p = clean();
    p.diagnosis[1]!.options[1]!.misconceptionId = "zeta";
    p.diagnosis[1]!.options[2]!.misconceptionId = "alpha";
    p.paths = [p.paths[2]!];
    expect(one(p).map((x) => x.path)).toEqual(["paths.alpha", "paths.product-for-sum", "paths.sign-of-b", "paths.zeta"]);
    expect(one(p)[0]).toStrictEqual({ code: "no_path", path: "paths.alpha", message: "no path for the misconception alpha" });
  });
  it("says which language, path and lesson", () => {
    const m = clean();
    m.locales = ["en-IN", "hi-IN"];
    expect(one(m)[0]).toStrictEqual({ code: "missing_locale", path: "paths.sign-of-b.hi-IN", message: "path sign-of-b has no lesson in hi-IN" });
    const u = clean();
    u.paths[0]!.lessons["hi-IN"] = { ...u.paths[0]!.lessons["en-IN"]! };
    expect(one(u)).toStrictEqual([{ code: "unknown_locale", path: "paths.sign-of-b.hi-IN", message: "path sign-of-b names a lesson in hi-IN, which is not a language of the program" }]);
    const l = lessons();
    l.delete(B.bundleId);
    expect(one(clean(), l)).toStrictEqual([{ code: "lesson_missing", path: "paths.sign-of-b.en-IN", message: `path sign-of-b names the lesson ${B.bundleId}, which was not given` }]);
    const h = clean();
    h.paths[0]!.lessons["en-IN"]!.bundleHash = "0".repeat(64);
    expect(one(h)).toStrictEqual([{ code: "hash_mismatch", path: "paths.sign-of-b.en-IN", message: `the lesson ${B.bundleId} is not the one the program names (its hash differs)` }]);
    const lo = clean();
    lo.locales = ["en-GB"];
    lo.paths.forEach((x) => (x.lessons = { "en-GB": x.lessons["en-IN"]! }));
    expect(one(lo)[0]).toStrictEqual({ code: "locale_mismatch", path: "paths.sign-of-b.en-GB", message: `the lesson ${B.bundleId} is in en-IN, the path says en-GB` });
    const g = lessons();
    g.get(B.bundleId)!.report = { assurance: { passes: false } };
    expect(one(clean(), g)).toStrictEqual([{ code: "gates_not_passed", path: "paths.sign-of-b.en-IN", message: `the lesson ${B.bundleId} has no build report that says it passed the gates` }]);
  });
  it("gives the first fault of a lesson that is not a bundle, in the validator's own words", () => {
    const bad = lessons();
    bad.get(B.bundleId)!.bundle = { not: "a bundle" };
    const v = validateBundle({ not: "a bundle" });
    expect(v.ok).toBe(false);
    const first = (v as { issues: Array<{ path: string; message: string }> }).issues[0]!;
    expect(one(clean(), bad)).toStrictEqual([{ code: "lesson_invalid", path: "paths.sign-of-b.en-IN", message: `the lesson ${B.bundleId} is not a valid bundle: ${first.path} ${first.message}` }]);
  });
  it("treats a report with no assurance as not passed, and a lesson with no known size as within budget", () => {
    const r = lessons();
    r.get(B.bundleId)!.report = {};
    expect(one(clean(), r).map((x) => x.code)).toEqual(["gates_not_passed"]);
    const s = lessons();
    delete s.get(B.bundleId)!.bytes;
    expect(one(clean(), s)).toEqual([]);
  });
  it("finds personal data in any one text and does not join two texts into one number", () => {
    for (const set of [(p: Program) => (p.diagnosis[0]!.question = "Mail a@b.co"), (p: Program) => (p.diagnosis[0]!.options[1]!.text = "Mail a@b.co"), (p: Program) => (p.paths[0]!.rungs = ["Mail a@b.co"])]) {
      const p = clean();
      set(p);
      expect(one(p).map((x) => x.code)).toEqual(["personal_data"]);
    }
    const apart = clean();
    apart.topic = "98765";
    apart.diagnosis[0]!.question = "43210";
    expect(one(apart)).toEqual([]);
    const secret = clean();
    secret.topic = "key sk-ant-api03-" + "A".repeat(40);
    expect(one(secret).map((x) => x.code)).toEqual(["personal_data"]);
    expect(one(secret)[0]!.message).toMatch(/^the program text holds a /);
  });
  it("does not count a right answer that carries a misconception as showing it", () => {
    const odd = Program.parse(clean());
    odd.diagnosis[0]!.options[0]!.misconceptionId = "sign-of-b";
    expect(choosePath(odd, { q1: "a", q2: "a" })).toEqual({ path: "default", reason: "all_correct" });
  });
});
