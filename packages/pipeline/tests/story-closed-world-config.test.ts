import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LessonRequest, linkPhrasesFor, normalisePhrase, numbersIn, stageKey, storyOutputOptions } from "../index";

const config = JSON.parse(readFileSync(join(resolve(__dirname, "..", "..", ".."), "config", "story-links.json"), "utf8")) as Record<string, unknown>;

describe("the connector phrase list (ADR 0126)", () => {
  it("reads the phrases of a locale, normalised, and nothing for a locale it does not have", () => {
    const cfg = { "en-IN": ["Now watch this.", "  LET’S try it!! ", "", 7, null], "hi-IN": [] };
    expect([...linkPhrasesFor(cfg, "en-IN")].sort()).toEqual(["let's try it", "now watch this"]);
    expect(linkPhrasesFor(cfg, "hi-IN").size).toBe(0);
    expect(linkPhrasesFor(cfg, "ne-NP").size).toBe(0);
  });
  it("does not read a prototype property as a locale, and is not fooled by a config that is not an object", () => {
    expect(linkPhrasesFor({}, "constructor").size).toBe(0);
    expect(linkPhrasesFor({}, "__proto__").size).toBe(0);
    for (const bad of [null, undefined, "en-IN", 3, ["x"]]) expect(linkPhrasesFor(bad, "en-IN").size).toBe(0);
    expect(linkPhrasesFor({ "en-IN": "Now watch this." }, "en-IN").size).toBe(0);
  });
  it("normalises the way the gate compares", () => {
    expect(normalisePhrase("  Let’s LOOK again!! ")).toBe("let's look again");
    expect(normalisePhrase("Now,  watch... this?")).toBe("now watch this");
  });

  // a guard on the shipped list itself: an edit that slips a fact or a number in must fail here
  const shipped = config["en-IN"] as string[];
  it("holds only short phrases with no number in them, each once", () => {
    expect(shipped.length).toBeGreaterThan(0);
    for (const p of shipped) {
      expect(numbersIn(p), p).toEqual([]);
      expect(/\d/.test(p), p).toBe(false);
      expect(normalisePhrase(p).split(" ").length, p).toBeLessThanOrEqual(8);
    }
    expect(new Set(shipped.map(normalisePhrase)).size).toBe(shipped.length);
  });
  it("is empty for Hindi and Nepali until a native reviewer approves a list", () => {
    expect(config["hi-IN"]).toEqual([]);
    expect(config["ne-NP"]).toEqual([]);
  });
});

describe("options.closedWorld is read and keyed as a request without it (ADR 0126)", () => {
  const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
  const raw = { requestId: "guard-request-1", idempotencyKey: "guard-key-0001", curriculum: { board: "CBSE", grade: 8, subject: "maths" }, story: { title: "A title", scenes: [{ heading: "h", sentences: ["One sentence here."], visuals: [] }] } };
  const KEY = "18805a56762bccc4246d9d343c00e1df583a8e678c629a2144e36fb8798dfa9b"; // the build key of this request before the option existed (see story-gates.test.ts)
  it("a request without it has no closedWorld field and the same hashes as before", () => {
    const req = LessonRequest.parse(raw);
    expect("closedWorld" in req.options).toBe(false);
    expect(sha(JSON.stringify(req))).toBe("fd2cb3b84ab1226d6e310717849f2c987a66ec4eb6d97acf288d90bc79611ef2");
    expect(stageKey("build", { options: storyOutputOptions(req.options) })).toBe(KEY);
  });
  it("true is accepted and leaves the build key alone; any other value is refused", () => {
    const on = LessonRequest.parse({ ...raw, options: { closedWorld: true } });
    expect(on.options.closedWorld).toBe(true);
    expect(stageKey("build", { options: storyOutputOptions(on.options) })).toBe(KEY);
    for (const bad of [false, "true", 1, null]) expect(LessonRequest.safeParse({ ...raw, options: { closedWorld: bad } }).success, String(bad)).toBe(false);
  });
  it("strict and closedWorld can be set together", () => {
    const both = LessonRequest.parse({ ...raw, options: { qa: "strict", closedWorld: true } });
    expect([both.options.qa, both.options.closedWorld]).toEqual(["strict", true]);
    expect(stageKey("build", { options: storyOutputOptions(both.options) })).toBe(KEY);
  });
});

describe("options.storyPackage is read and keyed as a request without it (ADR 0130)", () => {
  const raw = { requestId: "guard-request-1", idempotencyKey: "guard-key-0001", curriculum: { board: "CBSE", grade: 8, subject: "maths" }, story: { title: "A title", scenes: [{ heading: "h", sentences: ["One sentence here."], visuals: [] }] } };
  it("a request without it has no storyPackage field", () => {
    const req = LessonRequest.parse(raw);
    expect("storyPackage" in req.options).toBe(false);
  });
  it("true is accepted and leaves the build key alone; any other value is refused", () => {
    const on = LessonRequest.parse({ ...raw, options: { storyPackage: true } });
    expect(on.options.storyPackage).toBe(true);
    expect(stageKey("build", { options: storyOutputOptions(on.options) })).toBe(stageKey("build", { options: storyOutputOptions(LessonRequest.parse(raw).options) }));
    for (const bad of [false, "true", 1, null]) expect(LessonRequest.safeParse({ ...raw, options: { storyPackage: bad } }).success, String(bad)).toBe(false);
  });
  it("can be set with the closed-world check and strict QA", () => {
    const all = LessonRequest.parse({ ...raw, options: { qa: "strict", closedWorld: true, storyPackage: true } });
    expect([all.options.qa, all.options.closedWorld, all.options.storyPackage]).toEqual(["strict", true, true]);
  });
  it('"only" (ADR 0131) is accepted, keeps the build key, and its near misses are refused', () => {
    const only = LessonRequest.parse({ ...raw, options: { storyPackage: "only", closedWorld: true } });
    expect(only.options.storyPackage).toBe("only");
    // the same build key as true and as no option: a later request without "only" reuses the build and only renders
    expect(stageKey("build", { options: storyOutputOptions(only.options) })).toBe(stageKey("build", { options: storyOutputOptions(LessonRequest.parse(raw).options) }));
    for (const bad of ["Only", "ONLY", "only ", "package", "video", ["only"]]) expect(LessonRequest.safeParse({ ...raw, options: { storyPackage: bad } }).success, JSON.stringify(bad)).toBe(false);
  });
});
