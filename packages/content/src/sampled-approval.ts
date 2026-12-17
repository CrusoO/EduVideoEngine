import { z } from "zod";
import { sha256Hex } from "@eve/schema";

/**
 * Approval of content records by a random sample (ADR 0134). Pure: no file, no clock (the date is given), no model.
 *
 * A person cannot read thousands of records one by one, but code can check what code can check (the record's schema, rights, hash, maths and numbers), and a person
 * can then read a random sample. With a zero-failure plan, if every record of a sample of n passes, the share of bad records in the batch is at most p with
 * confidence C, where n = ceil(ln(1 - C) / ln(1 - p)) (the success-run rule: 149 records for p = 2 % at C = 95 %). One failed record rejects the whole batch.
 *
 * Nobody chooses the sample: it is fixed by a hash of every record id and record hash of the batch, so it cannot be picked to avoid a weak record, and any
 * edit to any record of the batch draws another sample. An approval is tied to each record's hash (ADR 0031), so an edit after approval reopens that record.
 */

/** The weakest plan the engine accepts: at most 2 % bad records, at 95 % confidence (the owner's choice, 2026-12-17, ADR 0134). A plan may be stricter, never looser. */
export const SAMPLING_LIMITS = { maxDefectRate: 0.02, minConfidence: 0.95 } as const;

/** The number of records to read so that a sample with no failure shows, with confidence `confidence`, that at most `maxDefectRate` of the batch is bad. */
export function zeroFailureSampleSize(maxDefectRate: number, confidence: number): number {
  if (!(maxDefectRate > 0 && maxDefectRate < 1) || !(confidence > 0 && confidence < 1)) throw new Error("the defect rate and the confidence must lie strictly between 0 and 1");
  return Math.ceil(Math.log(1 - confidence) / Math.log(1 - maxDefectRate) - 1e-9);
}

export type BatchItem = { id: string; hash: string };

/** The seed of a batch: the hash of every "id:hash" line, in id order. The same records give the same seed; any change gives another. */
export function batchSeed(items: readonly BatchItem[]): string {
  return sha256Hex(
    [...items]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((i) => `${i.id}:${i.hash}\n`)
      .join(""),
  );
}

/** The sample: the `n` records whose hash of seed and id is smallest, in that order. All of them when `n` is at least the batch size. */
export function drawSample(items: readonly BatchItem[], n: number, seed: string): BatchItem[] {
  return items
    .map((i) => ({ i, k: sha256Hex(`${seed}:${i.id}`) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .slice(0, Math.max(0, n))
    .map((x) => x.i);
}

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const Item = z.object({ id: z.string().min(1), hash: hex64 }).strict();
const Plan = z.object({ maxDefectRate: z.number(), confidence: z.number(), batchSize: z.number().int(), sampleSize: z.number().int() }).strict();

/** A review sheet: the batch, the plan, the sample, and a verdict per sampled record that the person fills in. */
export function reviewSheetSchema() {
  return z
    .object({
      kind: z.literal("eve-review-sheet"),
      batchId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/),
      seed: hex64,
      plan: Plan,
      batch: z.array(Item).min(1),
      /** Who reviewed: a role ("owner", "reviewer-1"), never a name or an address. */
      reviewer: z.string().max(40),
      rows: z.array(z.object({ id: z.string().min(1), hash: hex64, verdict: z.enum(["", "pass", "fail"]), note: z.string().max(500).optional() }).strict()),
    })
    .strict();
}
export type ReviewSheet = z.infer<ReturnType<typeof reviewSheetSchema>>;

export type ApprovalFile = {
  kind: "eve-approvals";
  batchId: string;
  method: "full" | "sampled";
  reviewer: string;
  date: string;
  plan: ReviewSheet["plan"];
  seed: string;
  sampled: Array<{ id: string; hash: string; verdict: "pass" }>;
  approvals: Array<{ recordId: string; recordHash: string }>;
};

/** A new review sheet for a batch: the sample is drawn here, every verdict is empty. */
export function reviewSheet(batchId: string, items: readonly BatchItem[], maxDefectRate: number = SAMPLING_LIMITS.maxDefectRate, confidence: number = SAMPLING_LIMITS.minConfidence): ReviewSheet {
  const seed = batchSeed(items);
  const sampleSize = Math.min(items.length, zeroFailureSampleSize(maxDefectRate, confidence));
  return {
    kind: "eve-review-sheet",
    batchId,
    seed,
    plan: { maxDefectRate, confidence, batchSize: items.length, sampleSize },
    batch: [...items],
    reviewer: "",
    rows: drawSample(items, sampleSize, seed).map((i) => ({ id: i.id, hash: i.hash, verdict: "" as const })),
  };
}

/**
 * Judges a filled sheet against the records as they are now (`current`: id to hash). It approves the batch only if: the sheet is well formed and names a reviewer;
 * the plan is at least as strict as SAMPLING_LIMITS and its sample size follows from it; the seed and the sample are the ones the batch gives; no record of the
 * batch changed or vanished; and every sampled record is marked "pass". Anything else approves nothing.
 */
export function judgeSheet(input: unknown, current: ReadonlyMap<string, string>, date: string): { ok: true; approval: ApprovalFile } | { ok: false; problems: string[] } {
  const parsed = reviewSheetSchema().safeParse(input);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((i) => `sheet ${i.path.join(".") || "(root)"}: ${i.message}`) };
  const s = parsed.data;
  const problems: string[] = [];
  if (s.reviewer.trim() === "") problems.push("the sheet names no reviewer");
  if (/@|\d{6,}/.test(s.reviewer)) problems.push("the reviewer must be a role such as owner, never an address or a number");
  const { maxDefectRate: p, confidence: c, batchSize, sampleSize } = s.plan;
  if (!(p > 0 && p <= SAMPLING_LIMITS.maxDefectRate)) problems.push(`the plan allows ${p} bad records; at most ${SAMPLING_LIMITS.maxDefectRate} is accepted`);
  if (!(c >= SAMPLING_LIMITS.minConfidence && c < 1)) problems.push(`the plan's confidence is ${c}; at least ${SAMPLING_LIMITS.minConfidence} is required`);
  if (batchSize !== s.batch.length) problems.push(`the plan says ${batchSize} records but the batch lists ${s.batch.length}`);
  if (problems.length === 0 && sampleSize !== Math.min(s.batch.length, zeroFailureSampleSize(p, c))) problems.push(`the plan's sample size ${sampleSize} does not follow from its defect rate and confidence`);
  if (new Set(s.batch.map((i) => i.id)).size !== s.batch.length) problems.push("the batch lists a record twice");
  if (s.seed !== batchSeed(s.batch)) problems.push("the seed is not the one the batch gives: the batch was edited after the sheet was made");
  for (const i of s.batch) {
    const now = current.get(i.id);
    if (now === undefined) problems.push(`${i.id} is no longer in the content store`);
    else if (now !== i.hash) problems.push(`${i.id} changed after the sample was drawn: make a new sheet`);
  }
  const want = drawSample(s.batch, sampleSize, s.seed);
  const rows = new Map(s.rows.map((r) => [r.id, r] as const));
  if (s.rows.length !== want.length || want.some((w) => rows.get(w.id)?.hash !== w.hash)) problems.push("the sampled records are not the ones the seed draws: rows were added, removed or swapped");
  if (problems.length > 0) return { ok: false, problems };
  const failed = s.rows.filter((r) => r.verdict === "fail");
  const open = s.rows.filter((r) => r.verdict === "");
  if (failed.length > 0) return { ok: false, problems: [`${failed.length} sampled record(s) failed (${failed.map((r) => r.id).join(", ")}): the whole batch is rejected; fix the cause, then make a new sheet`] };
  if (open.length > 0) return { ok: false, problems: [`${open.length} sampled record(s) have no verdict yet`] };
  return {
    ok: true,
    approval: {
      kind: "eve-approvals",
      batchId: s.batchId,
      method: sampleSize === s.batch.length ? "full" : "sampled",
      reviewer: s.reviewer.trim(),
      date,
      plan: s.plan,
      seed: s.seed,
      sampled: s.rows.map((r) => ({ id: r.id, hash: r.hash, verdict: "pass" as const })),
      approvals: s.batch.map((i) => ({ recordId: i.id, recordHash: i.hash })),
    },
  };
}

/** Every approval of a set of approval files, as "id:hash" keys, with a problem for each file that is not one. A record is approved by a file only at the hash it had. */
export function approvalKeys(files: ReadonlyArray<{ name: string; data: unknown }>): { keys: Set<string>; problems: string[] } {
  const schema = z.object({ kind: z.literal("eve-approvals"), approvals: z.array(z.object({ recordId: z.string().min(1), recordHash: hex64 }).strict()) }).passthrough();
  const keys = new Set<string>();
  const problems: string[] = [];
  for (const f of files) {
    const p = schema.safeParse(f.data);
    if (!p.success) {
      problems.push(`${f.name} is not an approvals file`);
      continue;
    }
    for (const a of p.data.approvals) keys.add(`${a.recordId}:${a.recordHash}`);
  }
  return { keys, problems };
}
