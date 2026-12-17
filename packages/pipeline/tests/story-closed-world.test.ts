import { describe, expect, it } from "vitest";
import { CLAIM_ID_RE, MIN_CLAIM_SHARE, claimFromRecord, claimNumbers, closedWorldCheck, closedWorldDetail, closedWorldEntry, normalisePhrase, numbersIn, type ClosedWorldClaim, type ClosedWorldStory } from "../index";

// A small world of two approved claims, one unapproved claim, and three approved connector phrases.
const claims = new Map<string, ClosedWorldClaim>([
  ["pend.period", { id: "pend.period", approved: true, numbers: [2, 1] }],
  ["pend.mass", { id: "pend.mass", approved: true, numbers: [] }],
  ["pend.draft", { id: "pend.draft", approved: false, numbers: [] }],
]);
const links = new Set(["now watch this", "let's look again", "so what happens next"].map(normalisePhrase));
const story = (...sentences: Array<{ text: string; ref?: string; link?: true }>): ClosedWorldStory => ({ scenes: [{ sentences }] });
const GOOD = story(
  { text: "Now watch this.", link: true },
  { text: "A pendulum of length 1 metre swings once in 2 seconds.", ref: "pend.period" },
  { text: "Its mass does not change the swing.", ref: "pend.mass" },
);
const checks = (s: ClosedWorldStory) => closedWorldCheck(s, claims, links).failures.map((f) => f.check);

describe("the closed-world check (ADR 0126)", () => {
  it("passes a story whose every sentence rests on an approved claim or an approved connector", () => {
    const r = closedWorldCheck(GOOD, claims, links);
    expect(r).toEqual({ ok: true, failures: [], claimSentences: 2, linkSentences: 1 });
    expect(closedWorldEntry(r)).toEqual({ id: "closed_world", ok: true, message: "every sentence rests on an approved claim (2) or an approved connector (1)" });
  });

  // one corrupted story for each check; each must fail on that check alone
  it("rejects a sentence with no marker", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "Heavy things fall faster." }))).toEqual(["untagged"]);
  });
  it("rejects a sentence marked both claim and link", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "Now watch this.", ref: "pend.mass", link: true }))).toEqual(["both_tags"]);
  });
  it("rejects a claim that does not exist", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "Light things fall slower.", ref: "no.such.claim" }))).toEqual(["unknown_claim"]);
  });
  it("rejects a claim no person has approved", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "Heavy things fall faster.", ref: "pend.draft" }))).toEqual(["unapproved_claim"]);
  });
  it("rejects a number the claim does not hold, in digits or in words", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "It swings once in 3 seconds.", ref: "pend.period" }))).toEqual(["number_mismatch"]);
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "It swings once in three seconds.", ref: "pend.period" }))).toEqual(["number_mismatch"]);
  });
  it("accepts the claim's own numbers in words", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "It swings once in two seconds.", ref: "pend.period" }))).toEqual([]);
  });
  it("rejects a link whose words are not on the approved list, even when it is short and has no number", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "Heavier things fall faster.", link: true }))).toEqual(["link_not_allowed"]);
  });
  it("compares a link by its words, not by its capitals or punctuation", () => {
    expect(checks(story(...GOOD.scenes[0]!.sentences, { text: "LET’S look again!!", link: true }))).toEqual([]);
  });
  it("rejects a story made mostly of glue", () => {
    expect(checks(story({ text: "Now watch this.", link: true }, { text: "So what happens next?", link: true }, { text: "Its mass does not change the swing.", ref: "pend.mass" }))).toEqual(["claim_share"]);
  });
  it("rejects a story with no sentence at all", () => {
    expect(checks({ scenes: [] })).toEqual(["claim_share"]);
    expect(checks({ scenes: [{ sentences: [] }] })).toEqual(["claim_share"]);
  });
  it("sits exactly on the claim-share line: half of the sentences may be glue, one more may not", () => {
    expect(MIN_CLAIM_SHARE).toBe(0.5);
    expect(checks(story({ text: "Now watch this.", link: true }, { text: "Its mass does not change the swing.", ref: "pend.mass" }))).toEqual([]);
    expect(checks(story({ text: "Now watch this.", link: true }, { text: "So what happens next?", link: true }, { text: "Let's look again", link: true }, { text: "Its mass does not change the swing.", ref: "pend.mass" }))).toEqual(["claim_share"]);
  });
  it("reports each failure with its scene and sentence, and one detail line", () => {
    const r = closedWorldCheck({ scenes: [{ sentences: GOOD.scenes[0]!.sentences }, { sentences: [{ text: "Anything." }] }] }, claims, links);
    expect(r.failures[0]).toMatchObject({ check: "untagged", scene: 1, sentence: 0 });
    expect(r.failures[0]!.message).toContain("scene 2, sentence 1");
    expect(closedWorldDetail(r)).toBe("closed-world check failed: untagged (1)");
    expect(closedWorldEntry(r)).toMatchObject({ id: "closed_world", ok: false, message: "1 problem(s) found: some sentences rest on nothing a person approved" });
  });
  it("does not change the story it reads", () => {
    const before = JSON.stringify(GOOD);
    closedWorldCheck(GOOD, claims, links);
    expect(JSON.stringify(GOOD)).toBe(before);
  });
});

describe("reading numbers from a sentence", () => {
  const table: Array<[string, number[]]> = [
    ["No numbers here.", []],
    ["It swings 2 times in 1.5 seconds.", [2, 1.5]],
    ["That is 1,000 metres.", [1000]],
    ["Six plus seven is thirteen.", [6, 7, 13]],
    ["Twenty-five and twenty five and twenty.", [25, 25, 20]],
    ["Twenty one balls, then twenty-one more.", [21, 21]],
    ["Two hundred and one hundred.", [200, 100]],
    ["One of the balls falls first.", []],
    ["The constructor and toString words are not numbers.", []],
    ["Zero is a number, nineteen too.", [0, 19]],
    ["Ninety nine, then ninety.", [99, 90]],
    ["Fifty-one", [51]],
  ];
  for (const [text, want] of table) it(`reads ${JSON.stringify(text)}`, () => expect(numbersIn(text)).toEqual(want));
});

describe("claims from content records", () => {
  it("counts every number in the text and in the expressions, and only an approved record as approved", () => {
    const rec = { id: "q.claim", approvalStatus: "approved", text: "Factorising x squared gives 2 roots.", expressions: { a: { op: "add", a: { op: "num", n: 5 }, b: { op: "mul", a: { op: "sym", name: "x" }, b: { op: "num", n: 6 } } } } };
    expect(claimNumbers(rec).sort()).toEqual([2, 5, 6]);
    expect(claimFromRecord(rec)).toEqual({ id: "q.claim", approved: true, numbers: [2, 5, 6] });
    expect(claimFromRecord({ ...rec, approvalStatus: "reviewed" }).approved).toBe(false);
    expect(claimFromRecord({ ...rec, approvalStatus: "draft" }).approved).toBe(false);
  });
  it("counts a record approved by an approval file at its current hash, and only at that hash (ADR 0134)", () => {
    const rec = { id: "q.claim", approvalStatus: "draft", hash: "a".repeat(64), text: "Two roots." };
    expect(claimFromRecord(rec).approved).toBe(false);
    expect(claimFromRecord(rec, new Set([`q.claim:${"a".repeat(64)}`])).approved).toBe(true);
    expect(claimFromRecord(rec, new Set([`q.claim:${"b".repeat(64)}`])).approved).toBe(false); // edited after approval: reopened
    expect(claimFromRecord(rec, new Set([`other:${"a".repeat(64)}`])).approved).toBe(false);
    const { hash: _h, ...noHash } = rec;
    void _h;
    expect(claimFromRecord(noHash, new Set(["q.claim:undefined"])).approved).toBe(false);
    expect(claimFromRecord({ ...rec, approvalStatus: "approved" }, new Set()).approved).toBe(true);
  });
  it("ignores a number node that is not a finite number", () => {
    expect(claimNumbers({ expressions: [{ op: "num", n: "7" }, { op: "num", n: Infinity }, { op: "num", n: 4 }] })).toEqual([4]);
  });
  it("accepts a plain claim id and refuses a messy one", () => {
    for (const ok of ["a", "quad.factorise.claim", "pend-1_x"]) expect(CLAIM_ID_RE.test(ok)).toBe(true);
    for (const bad of ["", ".a", "a b", "a]", "a/b", "x".repeat(81)]) expect(CLAIM_ID_RE.test(bad)).toBe(false);
  });
});

describe("number reader, edge cases", () => {
  const table: Array<[string, number[]]> = [
    ["Use 1,000 or 12,345.5 or 1,00.", [1000, 12345.5, 1, 0]],
    ["A 3.5 and a 3. 5", [3.5, 3, 5]],
    ["One hundred, then one more.", [100]],
    ["A hundred is read alone.", [100]],
    ["Twenty ten", [20, 10]],
    ["Twenty hundred", [2000]],
    ["Twenty zero", [20, 0]],
    ["Twenty-nine and thirty-one", [29, 31]],
    ["Seven hundred and twelve", [700, 12]],
    ["Ten hundred", [1000]],
    ["Twenty, five", [20, 5]],
    ["Twenty 5", [20, 5]],
    ["Two. Hundred", [2, 100]],
    ["Eighty - two", [82]],
    ["5 hundred", [500]],
    ["TWENTY ONE and Eleven", [21, 11]],
    ["Eight", [8]],
    ["nine", [9]],
    ["twenty one hundred", [2100]],
  ];
  for (const [text, want] of table) it(`reads ${JSON.stringify(text)}`, () => expect(numbersIn(text)).toEqual(want));
});

describe("claim numbers, edge cases", () => {
  it("finds numbers in nested arrays and objects, and only on num nodes", () => {
    expect(claimNumbers({ expressions: [[{ op: "num", n: 3 }], { k: [[{ op: "num", n: 8 }]] }] }).sort()).toEqual([3, 8]);
    expect(claimNumbers({ expressions: { a: { op: "sym", n: 9 }, b: { op: "add", n: 7 }, c: { n: 5 } } })).toEqual([]);
    expect(claimNumbers({ expressions: { a: { op: "num", n: null }, b: { op: "num" }, c: { op: "num", n: NaN } } })).toEqual([]);
    expect(claimNumbers({ expressions: null })).toEqual([]);
    expect(claimNumbers({ expressions: 5 })).toEqual([]);
  });
});

describe("failure details", () => {
  const run = (...s: Array<{ text: string; ref?: string; link?: true }>) => closedWorldCheck(story(...s), claims, links);
  const pad = [{ text: "Its mass does not change the swing.", ref: "pend.mass" }, { text: "Its mass does not change the swing.", ref: "pend.mass" }];

  it("reports each failure with its place and exact words", () => {
    const f = (r: ReturnType<typeof run>) => r.failures.filter((x) => x.check !== "claim_share");
    expect(f(run(...pad, { text: "x" }))).toEqual([{ check: "untagged", scene: 0, sentence: 2, message: "scene 1, sentence 3 has no [claim id] or [link] marker, so nothing says what it rests on" }]);
    expect(f(run(...pad, { text: "x", ref: "pend.mass", link: true }))).toEqual([{ check: "both_tags", scene: 0, sentence: 2, message: "scene 1, sentence 3 is marked both [claim] and [link]; it must be one or the other" }]);
    expect(f(run(...pad, { text: "Buy now.", link: true }))).toEqual([{ check: "link_not_allowed", scene: 0, sentence: 2, message: "scene 1, sentence 3 is marked [link] but its words are not on the list of approved connector phrases" }]);
    expect(f(run(...pad, { text: "x", ref: "no.such" }))).toEqual([{ check: "unknown_claim", scene: 0, sentence: 2, message: 'scene 1, sentence 3 cites claim "no.such", which does not exist' }]);
    expect(f(run(...pad, { text: "x", ref: "pend.draft" }))).toEqual([{ check: "unapproved_claim", scene: 0, sentence: 2, message: 'scene 1, sentence 3 cites claim "pend.draft", which no person has approved' }]);
    expect(f(run(...pad, { text: "It takes 7 and 9 and 7 seconds.", ref: "pend.period" }))).toEqual([{ check: "number_mismatch", scene: 0, sentence: 2, message: 'scene 1, sentence 3 says 7, 9, which claim "pend.period" does not hold' }]);
  });
  it("counts scenes from 1 in the message and from 0 in the field", () => {
    const r = closedWorldCheck({ scenes: [{ sentences: [{ text: "a", ref: "pend.mass" }] }, { sentences: [{ text: "b" }] }] }, claims, links);
    expect(r.failures[0]).toMatchObject({ check: "untagged", scene: 1, sentence: 0 });
    expect(r.failures[0]!.message).toContain("scene 2, sentence 1");
  });
  it("accepts a number held by the claim and refuses one that is only close", () => {
    expect(run(...pad, { text: "It takes 2 seconds.", ref: "pend.period" }).ok).toBe(true);
    expect(checks(story(...pad, { text: "It takes 2.0000000001 seconds.", ref: "pend.period" }))).toEqual(["number_mismatch"]);
  });
  it("needs half the sentences to carry an approved claim, and says so", () => {
    const half = run({ text: "Now watch this.", link: true }, { text: "Its mass does not change the swing.", ref: "pend.mass" });
    expect(half.ok).toBe(true);
    const under = run({ text: "Now watch this.", link: true }, { text: "Now watch this.", link: true }, { text: "Its mass does not change the swing.", ref: "pend.mass" });
    expect(under.failures).toEqual([{ check: "claim_share", scene: -1, message: "1 of 3 sentence(s) carry an approved claim; at least 50 percent must" }]);
    expect(MIN_CLAIM_SHARE).toBe(0.5);
  });
  it("refuses an empty story", () => {
    const r = closedWorldCheck({ scenes: [] }, claims, links);
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual([{ check: "claim_share", scene: -1, message: "0 of 0 sentence(s) carry an approved claim; at least 50 percent must" }]);
    expect(closedWorldCheck({ scenes: [{ sentences: [] }] }, claims, links).ok).toBe(false);
  });
  it("puts the failures and a count in the qa.json entry, and joins the kinds in the detail", () => {
    const r = run({ text: "x" }, { text: "y", ref: "no.such" }, { text: "z", ref: "no.such" });
    expect(closedWorldEntry(r)).toEqual({ id: "closed_world", ok: false, message: `${r.failures.length} problem(s) found: some sentences rest on nothing a person approved`, failures: r.failures });
    expect(closedWorldDetail(r)).toBe("closed-world check failed: untagged (1), unknown_claim (2), claim_share (1)");
  });
});
