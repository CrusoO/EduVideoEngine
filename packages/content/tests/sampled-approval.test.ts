import { describe, expect, it } from "vitest";
import { sha256Hex } from "@eve/schema";
import { SAMPLING_LIMITS, approvalKeys, batchSeed, drawSample, judgeSheet, reviewSheet, zeroFailureSampleSize, type BatchItem } from "../src/sampled-approval";

// ADR 0134. Everything is built inside the tests (a throw at collect time would hide mutants).
const items = (n: number): BatchItem[] => Array.from({ length: n }, (_, i) => ({ id: `rec.${String(i).padStart(3, "0")}`, hash: sha256Hex(`record ${i}`) }));
const current = (b: readonly BatchItem[]): Map<string, string> => new Map(b.map((i) => [i.id, i.hash] as const));
const filled = (b: BatchItem[], verdict: "pass" | "fail" | "" = "pass", p?: number, c?: number) => {
  const s = reviewSheet("claims-test-1", b, p, c);
  return { ...s, reviewer: "owner", rows: s.rows.map((r) => ({ ...r, verdict })) };
};
const DAY = "2026-12-17";

describe("the sample size (success-run rule)", () => {
  it("is 59 for 5 % at 95 %, 149 for 2 %, 299 for 1 %, and 45 for 5 % at 90 %", () => {
    expect(zeroFailureSampleSize(0.05, 0.95)).toBe(59);
    expect(zeroFailureSampleSize(0.02, 0.95)).toBe(149);
    expect(zeroFailureSampleSize(0.01, 0.95)).toBe(299);
    expect(zeroFailureSampleSize(0.05, 0.9)).toBe(45);
    expect(zeroFailureSampleSize(0.01, 0.99)).toBe(459);
  });
  it("is exact when the ratio is a whole number (no rounding up past it)", () => {
    expect(zeroFailureSampleSize(0.5, 0.75)).toBe(2);
    expect(zeroFailureSampleSize(0.5, 0.875)).toBe(3);
  });
  it("refuses a rate or confidence that is not strictly between 0 and 1", () => {
    for (const [p, c] of [[0, 0.95], [1, 0.95], [0.05, 0], [0.05, 1], [-0.1, 0.9], [0.05, 1.2], [Number.NaN, 0.9], [0.05, Number.NaN]] as const) expect(() => zeroFailureSampleSize(p, c), `${p} ${c}`).toThrow(/strictly between 0 and 1/);
  });
  it("the limits are 2 % at 95 %", () => {
    expect(SAMPLING_LIMITS).toEqual({ maxDefectRate: 0.02, minConfidence: 0.95 });
  });
});

describe("the seed and the sample", () => {
  it("the seed depends on every id and hash, not on their order", () => {
    const b = items(10);
    expect(batchSeed([...b].reverse())).toBe(batchSeed(b));
    expect(batchSeed(b)).toBe(sha256Hex(b.map((i) => `${i.id}:${i.hash}\n`).join("")));
    const edited = b.map((i, k) => (k === 4 ? { ...i, hash: sha256Hex("edited") } : i));
    expect(batchSeed(edited)).not.toBe(batchSeed(b));
    expect(batchSeed(b.slice(1))).not.toBe(batchSeed(b));
  });
  it("draws n records by the hash of seed and id: fixed, without repeats, and all of them when n is large", () => {
    const b = items(100);
    const seed = batchSeed(b);
    const s = drawSample(b, 10, seed);
    expect(s).toHaveLength(10);
    expect(new Set(s.map((i) => i.id)).size).toBe(10);
    expect(drawSample([...b].reverse(), 10, seed)).toEqual(s);
    const keys = s.map((i) => sha256Hex(`${seed}:${i.id}`));
    expect([...keys].sort()).toEqual(keys);
    const rest = b.filter((i) => !s.includes(i)).map((i) => sha256Hex(`${seed}:${i.id}`));
    expect(rest.every((k) => k > keys[keys.length - 1]!)).toBe(true);
    expect(drawSample(b, 10, "another seed")).not.toEqual(s);
    expect(drawSample(b, 500, seed)).toHaveLength(100);
    expect(drawSample(b, 0, seed)).toEqual([]);
    expect(drawSample(b, -3, seed)).toEqual([]);
  });
  it("a new sheet holds the batch, the plan, the drawn sample and no verdict", () => {
    const b = items(200);
    const s = reviewSheet("claims-x", b);
    expect(s.kind).toBe("eve-review-sheet");
    expect(s.plan).toEqual({ maxDefectRate: 0.02, confidence: 0.95, batchSize: 200, sampleSize: 149 });
    expect(s.seed).toBe(batchSeed(b));
    expect(s.rows.map((r) => r.id)).toEqual(drawSample(b, 149, s.seed).map((i) => i.id));
    expect(s.rows.every((r) => r.verdict === "")).toBe(true);
    expect(s.reviewer).toBe("");
    expect(reviewSheet("claims-x", items(20)).plan.sampleSize).toBe(20); // a small batch is read in full
    expect(reviewSheet("claims-x", items(400), 0.01, 0.95).plan.sampleSize).toBe(299);
  });
});

describe("judging a sheet", () => {
  it("approves the whole batch when every sampled record passed and nothing changed", () => {
    const b = items(200);
    const r = judgeSheet(filled(b), current(b), DAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.approval).toMatchObject({ kind: "eve-approvals", batchId: "claims-test-1", method: "sampled", reviewer: "owner", date: DAY, seed: batchSeed(b) });
    expect(r.approval.approvals).toHaveLength(200);
    expect(r.approval.approvals[0]).toEqual({ recordId: b[0]!.id, recordHash: b[0]!.hash });
    expect(r.approval.sampled).toHaveLength(149);
    expect(r.approval.sampled.every((s) => s.verdict === "pass")).toBe(true);
  });
  it("calls a batch read in full a full review, and trims the reviewer", () => {
    const b = items(12);
    const r = judgeSheet({ ...filled(b), reviewer: "  owner  " }, current(b), DAY);
    expect(r.ok && r.approval.method).toBe("full");
    expect(r.ok && r.approval.reviewer).toBe("owner");
  });
  it("one failed record rejects the whole batch, and names it", () => {
    const b = items(200);
    const s = filled(b);
    s.rows[7] = { ...s.rows[7]!, verdict: "fail" };
    const r = judgeSheet(s, current(b), DAY);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]).toBe(`1 sampled record(s) failed (${s.rows[7]!.id}): the whole batch is rejected; fix the cause, then make a new sheet`);
  });
  it("an unread record approves nothing", () => {
    const b = items(80);
    const s = filled(b);
    s.rows[0] = { ...s.rows[0]!, verdict: "" };
    s.rows[1] = { ...s.rows[1]!, verdict: "" };
    expect(judgeSheet(s, current(b), DAY)).toEqual({ ok: false, problems: ["2 sampled record(s) have no verdict yet"] });
  });
  it("a record edited, removed or swapped after the sheet was made approves nothing", () => {
    const b = items(80);
    const s = filled(b);
    const edited = current(b);
    edited.set(b[3]!.id, sha256Hex("edited"));
    expect(judgeSheet(s, edited, DAY)).toEqual({ ok: false, problems: [`${b[3]!.id} changed after the sample was drawn: make a new sheet`] });
    const gone = current(b);
    gone.delete(b[5]!.id);
    expect(judgeSheet(s, gone, DAY)).toEqual({ ok: false, problems: [`${b[5]!.id} is no longer in the content store`] });
  });
  it("a sheet whose batch, seed or rows were changed by hand approves nothing", () => {
    const b = items(200);
    const s = filled(b);
    const notDrawn = b.find((i) => !s.rows.some((r) => r.id === i.id))!;
    const swapped = { ...s, rows: [...s.rows.slice(1), { id: notDrawn.id, hash: notDrawn.hash, verdict: "pass" as const }] };
    expect(judgeSheet(swapped, current(b), DAY)).toEqual({ ok: false, problems: ["the sampled records are not the ones the seed draws: rows were added, removed or swapped"] });
    expect(judgeSheet({ ...s, rows: s.rows.slice(1) }, current(b), DAY)).toEqual({ ok: false, problems: ["the sampled records are not the ones the seed draws: rows were added, removed or swapped"] });
    const extra = { ...s, rows: [...s.rows, { id: notDrawn.id, hash: notDrawn.hash, verdict: "pass" as const }] };
    expect(judgeSheet(extra, current(b), DAY)).toEqual({ ok: false, problems: ["the sampled records are not the ones the seed draws: rows were added, removed or swapped"] });
    const noted = { ...s, rows: s.rows.map((r, i) => (i === 0 ? { ...r, note: "n".repeat(500) } : r)) };
    expect(judgeSheet(noted, current(b), DAY).ok).toBe(true);
    expect(judgeSheet({ ...noted, rows: noted.rows.map((r, i) => (i === 0 ? { ...r, note: "n".repeat(501) } : r)) }, current(b), DAY).ok).toBe(false);
    const wrongHash = { ...s, rows: s.rows.map((r, i) => (i === 0 ? { ...r, hash: sha256Hex("x") } : r)) };
    expect(judgeSheet(wrongHash, current(b), DAY)).toEqual({ ok: false, problems: ["the sampled records are not the ones the seed draws: rows were added, removed or swapped"] });
    const smaller = b.slice(1);
    const r = judgeSheet({ ...s, batch: smaller, plan: { ...s.plan, batchSize: smaller.length } }, current(b), DAY);
    expect(!r.ok && r.problems).toContain("the seed is not the one the batch gives: the batch was edited after the sheet was made");
    expect(judgeSheet({ ...s, batch: [...b, b[0]!], plan: { ...s.plan, batchSize: 201 } }, current(b), DAY)).toMatchObject({ ok: false, problems: expect.arrayContaining(["the batch lists a record twice"]) });
  });
  it("a looser plan, or a sample size that does not follow from the plan, approves nothing", () => {
    const b = items(200);
    const loose = filled(b);
    expect(judgeSheet({ ...loose, plan: { ...loose.plan, maxDefectRate: 0.05 } }, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan allows 0.05 bad records; at most 0.02 is accepted"] });
    expect(judgeSheet({ ...loose, plan: { ...loose.plan, maxDefectRate: 0 } }, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan allows 0 bad records; at most 0.02 is accepted"] });
    expect(judgeSheet({ ...loose, plan: { ...loose.plan, confidence: 0.9 } }, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan's confidence is 0.9; at least 0.95 is required"] });
    expect(judgeSheet({ ...loose, plan: { ...loose.plan, confidence: 1 } }, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan's confidence is 1; at least 0.95 is required"] });
    expect(judgeSheet({ ...loose, plan: { ...loose.plan, batchSize: 199 } }, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan says 199 records but the batch lists 200"] });
    const fewer = { ...loose, plan: { ...loose.plan, sampleSize: 30 }, rows: loose.rows.slice(0, 30) };
    expect(judgeSheet(fewer, current(b), DAY)).toMatchObject({ ok: false, problems: ["the plan's sample size 30 does not follow from its defect rate and confidence"] });
    // stricter is fine: 1 % at 95 % reads 299, so all 200 here
    const strict = filled(b, "pass", 0.01, 0.95);
    expect(judgeSheet(strict, current(b), DAY).ok).toBe(true);
    // at the limits exactly is fine
    expect(judgeSheet(filled(b, "pass", 0.02, 0.95), current(b), DAY).ok).toBe(true);
  });
  it("needs a reviewer named by a role, never an address or a number", () => {
    const b = items(30);
    expect(judgeSheet({ ...filled(b), reviewer: "   " }, current(b), DAY)).toEqual({ ok: false, problems: ["the sheet names no reviewer"] });
    for (const who of ["a@b.in", "9876543210"]) expect(judgeSheet({ ...filled(b), reviewer: who }, current(b), DAY), who).toEqual({ ok: false, problems: ["the reviewer must be a role such as owner, never an address or a number"] });
    expect(judgeSheet({ ...filled(b), reviewer: "reviewer-12345" }, current(b), DAY).ok).toBe(true);
  });
  it("a file that is not a sheet approves nothing and says where it is wrong", () => {
    const b = items(30);
    expect(judgeSheet(null, current(b), DAY)).toMatchObject({ ok: false, problems: [expect.stringMatching(/^sheet \(root\): /)] });
    expect(judgeSheet({ ...filled(b), kind: "other" }, current(b), DAY)).toMatchObject({ ok: false, problems: [expect.stringMatching(/^sheet kind: /)] });
    expect(judgeSheet({ ...filled(b), extra: 1 }, current(b), DAY).ok).toBe(false);
    expect(judgeSheet({ ...filled(b), batchId: "bad id" }, current(b), DAY).ok).toBe(false);
    expect(judgeSheet({ ...filled(b), rows: [{ id: "x", hash: "nothex", verdict: "pass" }] }, current(b), DAY).ok).toBe(false);
    expect(judgeSheet({ ...filled(b), rows: filled(b).rows.map((r) => ({ ...r, verdict: "ok" })) }, current(b), DAY).ok).toBe(false);
    expect(judgeSheet({ ...filled(b), reviewer: "x".repeat(41) }, current(b), DAY).ok).toBe(false);
    expect(judgeSheet({ ...filled(b), batch: [] , plan: { ...filled(b).plan, batchSize: 0 } }, current(b), DAY).ok).toBe(false);
  });
});

describe("approval keys", () => {
  it("collects id:hash of every approval file and names a file that is not one", () => {
    const h1 = sha256Hex("1");
    const h2 = sha256Hex("2");
    const r = approvalKeys([
      { name: "a.json", data: { kind: "eve-approvals", batchId: "b", approvals: [{ recordId: "x", recordHash: h1 }] } },
      { name: "b.json", data: { kind: "eve-approvals", approvals: [{ recordId: "y", recordHash: h2 }, { recordId: "x", recordHash: h2 }] } },
      { name: "c.json", data: { kind: "other", approvals: [] } },
      { name: "d.json", data: { kind: "eve-approvals", approvals: [{ recordId: "z", recordHash: "short" }] } },
      { name: "e.json", data: null },
    ]);
    expect([...r.keys].sort()).toEqual([`x:${h1}`, `x:${h2}`, `y:${h2}`].sort());
    expect(r.problems).toEqual(["c.json is not an approvals file", "d.json is not an approvals file", "e.json is not an approvals file"]);
  });
  it("an approval file made by judgeSheet is read back", () => {
    const b = items(10);
    const r = judgeSheet(filled(b), current(b), DAY);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const k = approvalKeys([{ name: "x.json", data: JSON.parse(JSON.stringify(r.approval)) }]);
    expect(k.problems).toEqual([]);
    expect(k.keys.size).toBe(10);
    expect(k.keys.has(`${b[0]!.id}:${b[0]!.hash}`)).toBe(true);
  });
});
