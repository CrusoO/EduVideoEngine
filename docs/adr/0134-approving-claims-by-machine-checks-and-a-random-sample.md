# ADR 0134: Approving claims by machine checks and a random sample

Status: Accepted, 2026-12-17: the owner asked the agent to decide ("do which I think is best") when offered accept or reject. Proposed the same day (written by an agent session on branch `feat/engine-sampled-approval`, stacked on `feat/engine-indic-numbers`; the owner said they will approve claims but that it takes too long, and asked for "a way to check this in an automated manner in a strong way"). Builds on ADR 0031 (approval records live outside the bundle, keyed to the record hash), ADR 0126 and 0133 (the closed-world check) and the content store's machine checks (`pnpm content:validate`, with the SymPy verifier). Touches no item of section 15 of the architecture and no shape of the contract.

## Context
The closed-world check accepts a sentence only if it rests on an approved claim, and no claim is approved: all 64 engine records are drafts. The engine has 23 claims today; YourTutor's store has about 17,000 draft files. A person cannot read them all one by one, and code cannot judge whether a sentence is a fair, clear and suitable thing to tell a student. The strong answer is in two layers:
1. **Code checks everything code can check, on every record:** schema, rights, hash, placeholders and personal data (`validateRecord`), and every expression and computed claim through the SymPy verifier (`checkStore`). For a computed claim, the maths is proved, not reviewed.
2. **A person reads a random sample, and the sample decides the batch.** This is acceptance sampling with a zero-failure plan. If all n sampled records pass, the share of bad records in the batch is at most p with confidence C, where n = ceil(ln(1 − C) / ln(1 − p)) (the success-run rule). At p = 5 % and C = 95 % that is 59 records, at 2 % it is 149, and at 1 % it is 299, whatever the size of the batch. One failure rejects the whole batch.

## Decision
1. **`packages/content/src/sampled-approval.ts`** (pure). `zeroFailureSampleSize`; `batchSeed` (the hash of every record id and hash of the batch); `drawSample` (the n records with the smallest hash of seed and id, so nobody chooses the sample, and any edit to any record draws another one); `reviewSheet`; `judgeSheet`; `approvalKeys`.
2. **The weakest plan accepted is 2 % at 95 %** (149 records per batch; the owner left the choice to the agent on 2026-12-17, and 2 % is the agent's pick for lessons children hear). A sheet may be stricter (for example 1 % at 95 %, 299 records), never looser. A batch smaller than the sample size is read in full, and its approval says `method: "full"`.
3. **`pnpm claims:sample [--skill <id>] [--max-defect 0.02] [--confidence 0.95]`.** It runs every machine check first and stops if one fails. It then takes every `conceptClaim` that is not approved at its current hash as the batch, and writes to `dist/review/` a review sheet (`<batchId>.json`, to fill in) and a reading list (`<batchId>.txt`). For each sampled claim the list gives its text, the numbers it holds and the statement the verifier proved.
4. **`pnpm claims:approve <sheet.json>`.** It judges the filled sheet against the store as it is now. It approves only if all of these hold:
   - the sheet names a reviewer by role (an address or a long number is refused);
   - the plan is at least as strict as the limit;
   - the seed and the rows are the ones the batch gives;
   - no record changed or vanished since the sheet was made;
   - every sampled record is marked `pass`.

   Then it writes `approvals/<batchId>.json`: an approval of every record of the batch at its hash, with the plan, the seed and the sampled verdicts. An approval file is never overwritten, and `--to <folder>` writes elsewhere for a test.
5. **The closed-world check counts these approvals.** A claim is approved when its status is `approved`, or when an approval file in `approvals/` approves it at the hash it has now. An edit after approval reopens it, as ADR 0031 requires. A file in `approvals/` that is not an approval file stops the job (`knowledge_base_invalid`).

## Limits, stated plainly
- Sampling bounds the share of bad claims, it does not find every one. A batch approved at 2 % may still hold a few bad claims; the plan says how many at most, with what confidence. For content a child will hear, the owner may prefer 2 % (149 read) or 1 % (299 read), still far fewer than every record.
- The guarantee holds only if the batch is one kind of thing made one way. A batch mixing a careful hand-written set with a rushed generated set should be split (`--skill`).
- The reviewer is the only judge of truth for grounded claims (definitions, misconceptions): code proves maths, not prose.
- The engine checks its own records only. YourTutor's records (misconceptions, items, certificates) would need the same plan on its side; the method and the sample sizes carry over unchanged.

## Consequences
- Tests: `sampled-approval.test.ts` (18 tests: sample sizes, the seed and the draw, the sheet, approval, a failed or unread record, edited, removed and swapped records, a hand-edited sheet, a looser plan, the reviewer rule, malformed sheets, and reading approval files back). In `story-closed-world.test.ts`, a record approved by file at its hash counts, and an edited one does not. Mutation score 94.51 at the 2 % floor; the survivors are comparator branches for equal keys, which sha256 never gives, and message formatting.
- End to end on the engine's store: `claims:sample` checked 63 records (0 problems) and made a sheet of 23 claims, all to read because 23 is fewer than 149. A sheet with one `fail` approved nothing. A sheet with every row passed wrote an approval of 23 claims; a second run refused to overwrite it. A closed-world story job citing an approved claim ended `done`; without the approval file it ended `qa_failed` (`unapproved_claim`); with a broken approval file it ended `knowledge_base_invalid`. These were test runs, written to a scratch folder and removed: no claim is approved in the repository.
- `docs/ENGINE_WORKFLOW.md` lists `approvals/`.

## For the owner
The plan is 2 % at 95 % (149 read per batch); ask for 1 % with `--max-defect 0.01`. For the engine's 23 claims today, any plan means reading all 23. Run `pnpm claims:sample`, read `dist/review/<batchId>.txt`, mark each row in the JSON, set `"reviewer": "owner"`, then run `pnpm claims:approve dist/review/<batchId>.json`.
