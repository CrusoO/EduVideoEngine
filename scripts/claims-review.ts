/**
 * Approval of claim records by a random sample (ADR 0134).
 *
 *   pnpm claims:sample [--skill <id>] [--max-defect 0.05] [--confidence 0.95] [--out <folder>]
 *     Runs every machine check of the content store first (schema, rights, hash, maths through the SymPy verifier, as pnpm content:validate does) and stops if
 *     one fails. Then takes every conceptClaim record that is not approved yet (at its current hash) as the batch, draws the sample the batch's own hash
 *     fixes, and writes a review sheet (<batchId>.json, to fill in) and a reading list (<batchId>.txt) to dist/review/.
 *
 *   pnpm claims:approve <sheet.json> [--date YYYY-MM-DD] [--to <folder>]
 *     Judges the filled sheet against the store as it is now. If every sampled record passed and nothing changed, writes approvals/<batchId>.json: an approval
 *     of every record of the batch at its hash. One "fail" rejects the whole batch.
 *
 * No model and no network. The closed-world check (ADR 0126) counts a record approved by such a file exactly like a record marked approved.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { approvalKeys, checkStore, judgeSheet, reviewSheet, SAMPLING_LIMITS, type ContentRecord } from "../packages/content/src";
import { claimNumbers } from "../packages/pipeline";

const REPO_ROOT = resolve(__dirname, "..");
const APPROVALS = join(REPO_ROOT, "approvals");
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

/** Every approval file in approvals/, read. */
function readApprovalFiles(dir: string = APPROVALS): Array<{ name: string; data: unknown }> {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((name) => ({ name, data: JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown }));
}

async function loadChecked(): Promise<ContentRecord[]> {
  const records: ContentRecord[] = [];
  let problems = 0;
  for (const dir of ["content", "content-generated"].map((d) => join(REPO_ROOT, d)).filter((d) => existsSync(d))) {
    const s = await checkStore(dir);
    for (const p of s.problems) console.error(`${p.recordId} ${p.path}: ${p.message}`);
    problems += s.problems.length;
    records.push(...s.records);
  }
  if (problems > 0) {
    console.error(`${problems} problem(s): the machine checks come first; fix them, then sample`);
    process.exit(1);
  }
  return records;
}

async function sample(): Promise<void> {
  const p = Number(flag("--max-defect") ?? SAMPLING_LIMITS.maxDefectRate);
  const c = Number(flag("--confidence") ?? SAMPLING_LIMITS.minConfidence);
  if (!(p > 0 && p <= SAMPLING_LIMITS.maxDefectRate) || !(c >= SAMPLING_LIMITS.minConfidence && c < 1)) {
    console.error(`the plan may be stricter than ${SAMPLING_LIMITS.maxDefectRate} bad at ${SAMPLING_LIMITS.minConfidence} confidence, never looser`);
    process.exit(2);
  }
  const skill = flag("--skill");
  const records = await loadChecked();
  const approved = approvalKeys(readApprovalFiles());
  if (approved.problems.length > 0) {
    for (const m of approved.problems) console.error(m);
    process.exit(1);
  }
  const batch = records.filter((r) => r.kind === "conceptClaim" && (skill === undefined || r.skillId === skill) && r.approvalStatus !== "approved" && !approved.keys.has(`${r.id}:${r.hash}`));
  if (batch.length === 0) {
    console.log("nothing to review: every claim is approved at its current hash");
    return;
  }
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const items = batch.map((r) => ({ id: r.id, hash: r.hash }));
  const first = reviewSheet("x", items, p, c);
  const sheet = { ...first, batchId: `claims-${date}-${first.seed.slice(0, 8)}` };
  const out = resolve(flag("--out") ?? join(REPO_ROOT, "dist", "review"));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `${sheet.batchId}.json`), JSON.stringify(sheet, null, 2) + "\n");
  const byId = new Map(batch.map((r) => [r.id, r] as const));
  const lines = sheet.rows.map((row, i) => {
    const r = byId.get(row.id)!;
    return [`${i + 1}. ${r.id}   (${r.skillId}, ${r.claimMode ?? "claim"})`, `   ${r.text}`, `   numbers it holds: ${[...new Set(claimNumbers(r))].join(", ") || "none"}`, ...(r.claim ? [`   states: ${JSON.stringify(r.claim)}`] : []), ""].join("\n");
  });
  const head = `Review sheet ${sheet.batchId}\nBatch: ${sheet.plan.batchSize} claim(s). Read ${sheet.plan.sampleSize} (plan: at most ${p * 100} % bad, ${c * 100} % confidence).\nFor each one ask: is it true, is it what a class 9 to 12 student should be told, is it clear, does it say only what its numbers and statement say?\nMark "pass" or "fail" in the JSON file, set "reviewer" to your role (for example "owner"), then run: pnpm claims:approve ${join(out, `${sheet.batchId}.json`)}\n\n`;
  writeFileSync(join(out, `${sheet.batchId}.txt`), head + lines.join("\n"));
  console.log(`batch of ${sheet.plan.batchSize} claim(s); ${sheet.plan.sampleSize} to read; sheet ${join(out, `${sheet.batchId}.json`)}; reading list ${join(out, `${sheet.batchId}.txt`)}`);
}

async function approve(): Promise<void> {
  const file = args.find((a, i) => i > 0 && !a.startsWith("--") && args[i - 1] !== "--date" && args[i - 1] !== "--to");
  if (!file || !existsSync(file)) {
    console.error("usage: pnpm claims:approve <sheet.json> [--date YYYY-MM-DD] [--to <folder>]   (--to writes elsewhere than approvals/, for a test)");
    process.exit(2);
  }
  const date = flag("--date") ?? new Date().toISOString().slice(0, 10);
  const records = await loadChecked();
  const verdict = judgeSheet(JSON.parse(readFileSync(file, "utf8")), new Map(records.map((r) => [r.id, r.hash] as const)), date);
  if (!verdict.ok) {
    for (const m of verdict.problems) console.error(`  ${m}`);
    console.error("nothing was approved");
    process.exit(1);
  }
  const to = resolve(flag("--to") ?? APPROVALS);
  mkdirSync(to, { recursive: true });
  const target = join(to, `${verdict.approval.batchId}.json`);
  if (existsSync(target)) {
    console.error(`${target} exists already; an approval file is never overwritten`);
    process.exit(1);
  }
  writeFileSync(target, JSON.stringify(verdict.approval, null, 2) + "\n");
  console.log(`approved ${verdict.approval.approvals.length} claim(s) (${verdict.approval.method}, ${verdict.approval.sampled.length} read) -> ${target}`);
}

const command = args[0];
if (command === "sample") await sample();
else if (command === "approve") await approve();
else {
  console.error("usage: claims-review.ts sample|approve ...");
  process.exit(2);
}
