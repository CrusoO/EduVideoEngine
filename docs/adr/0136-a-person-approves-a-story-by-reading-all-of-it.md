# ADR 0136: A person approves a story by reading all of it, and the approval is tied to the story's hash

Status: Proposed, 2026-12-21 (a draft written by an agent session on branch `docs/engine-adr-0136`, from `wp-a` at d3398bc, because the owner asked for "the ADR for approving a story"). The owner accepts, changes or rejects it. No code is written by this ADR. Builds on ADR 0116 (provenance), 0134 (approving claims by a sample), 0135 (the story pack, Proposed) and 0117 (voice clearing). It adds a contract change when it is built: 0.14, additive.

## Context
Every story is a draft, and will stay one. A story job's `provenance.json` says `checkedByPerson: false` and `approvedBy: null` (ADR 0116), and ADR 0135 copies that into the story pack, where an entry is `approved` only when a person checked the content and a person is named. Nothing in the engine lets a person do either. So the first real story in a pack, `ohm-law-series-parallel`, cannot be approved even if the owner reads every word.

ADR 0134 solved a different problem: thousands of claims, too many for a person to read, so a random sample decides a batch. A story is the opposite case. It is one item of about 100 words, and a person can read all of it in a minute or two. Sampling one item makes no sense, and the engine has no honest way to say "this story is probably fine".

Two more facts shape the choice:
- Claim approvals sit in `approvals/`, and the job runner stops with `knowledge_base_invalid` on any `.json` there that is not a claim approval (`scripts/video-job.ts`). Story approvals need their own folder.
- A label that a student sees must not claim more than happened. The owner's rule for the linear-equations chapter is that "Reviewed by a teacher" appears only when a teacher signed it.

## Decision
1. **A story is approved by one person reading every sentence of it, in the engine's own words, and the record says who by role and when.** There is no sampling for a story. One failed sentence rejects the story.
2. **The approval is tied to the story's content hash.** The key is `provenance.json` `content.sha256` (the hash of the content sent to the job), so any edit to the story, its scenes, sentences, shapes or options, makes the old approval stop applying. The language is part of the content, so a Hindi version needs its own approval by a reader of Hindi.
3. **`pnpm story:review <job folder>`** writes to `dist/review/` a reading sheet (`story-<id>.json`, to fill in) and a reading list (`story-<id>.txt`). The list gives the title, each scene's heading, each sentence numbered, every number in it, and the names of the shapes and objects drawn while it is said. The sheet has one row per sentence (`pass` or `fail`, with an optional note) and three statements the reader sets: `listened` (played the voice), `looked` (looked at the pictures), and `reviewer` (a role, see 5).
4. **`pnpm story:approve <sheet.json>`** judges the filled sheet against the job as it is now, and approves only if all of these hold:
   - the sheet's content hash, sentence count and sentence texts are those of the job (nothing changed since the sheet was made);
   - every sentence is marked `pass`, and none is left unread;
   - `listened` and `looked` are both true;
   - the reviewer is a role from the list in 5 (an address, a phone number or a long number is refused, as in ADR 0134).

   Then it writes `story-approvals/<contentSha256>.json`: `kind: "eve-story-approval"`, the hash, the title, the locale, the reviewer's role, the date, the sentence count, and the verdicts. An approval file is never overwritten. `--to <folder>` writes elsewhere for a test.
5. **Who may approve, by role:** `owner`, `teacher` and `subject-expert`. The label a student sees follows the role and is never stronger than it: only `teacher` may produce "Reviewed by a teacher", and `owner` produces "Checked by the Brownie team" (the wording is the host's; the engine only passes the role). The engine does not verify who a person is: the record is an attestation, kept so it can be traced and withdrawn.
6. **Withdrawing.** A person may withdraw an approval by writing `story-approvals/<contentSha256>.withdrawn.json` with a reason. A withdrawn story is a draft again. Approvals are otherwise never edited or deleted.
7. **The pack reads the approvals.** `pnpm story:pack` looks for `story-approvals/<content.sha256>.json` for each story. If one exists, applies to the story's current hash and is not withdrawn, the entry's `content` becomes `{ checkedByPerson: true, approvedBy: <role>, approvedOn: <date>, contentSha256: <hash> }` and `state` is `approved`. If an approval exists only for an older hash, the pack says so and the entry stays a draft. `provenance.json` is not changed: it is a fact about the build, and at build time no person had approved it.
8. **The pack check re-derives state** from `content` as ADR 0135 does, and now also refuses an entry that says `approved` without a role, a date and a hash. A host that wants more than trust in the pack can ask for the approval file; it is not copied into the pack.
9. **Approval does not clear the voice.** `voice.status` stays as it is (ADR 0117). A story can be `approved` and still be in a `development-only` voice, and the host must not call the pack production-ready until a voice is cleared.

## What a reader checks (the reading list says it at the top)
- Each sentence is true for the stated class and board, and clear to a student of that class.
- Every number agrees with the others and with the picture (the engine's machine checks do not catch a wrong number in a host story).
- Nothing can be read two ways in a way that teaches a wrong idea (for example, "the current is shared" in series).
- The voice says each sentence correctly, including numbers and units.
- The picture shows what the sentence says when it says it.

## Limits, stated plainly
- **It is attestation, not proof.** The engine cannot tell whether a person read the words. It can only refuse a sheet that is incomplete, stale or not from a named role.
- **One reader.** One reader can be wrong. The owner may require a second, independent reader for stories children will hear (a `--second` sheet, same rules, a different reviewer value); this ADR does not require it, and the pack records one.
- **No student-facing wording is decided here.** The host chooses its labels. Only the rule that a label is never stronger than the role is the engine's.
- **A reviewer of Hindi or Nepali must read it.** The role list has no language field; the locale of the story is in the record. The owner reviews Hindi and Nepali wording until a native reviewer exists (owner decision, 2026-11-11).
- **Not built:** this ADR. Also not built: signing the approval file, and a second reader.

## Consequences (when built)
- New: `packages/pipeline/job/story-approval.ts` (pure: the sheet, the judging, the file and the withdrawal), `scripts/story-review.ts`, `scripts/story-approve.ts`, a `story-approvals/` folder (committed, never edited by hand), a change to `scripts/story-pack.ts`, and a change to `checkPack`. Tests: a corrupted sheet for each refusal (an edited sentence, a sentence left unread, a `fail`, `listened` or `looked` false, an address as the reviewer, a stale hash), the pack check for an `approved` entry with a missing role, date or hash, and a withdrawn approval. `story-approval.ts` and the changed `story-pack.ts` go under mutation testing (floor 90).
- Contract 0.14, additive: the entry's `content` gains optional `approvedOn` and `contentSha256`; every other field and file is unchanged.
- `docs/ENGINE_WORKFLOW.md` lists `story-approvals/`.

## For the owner
Accept, change or reject this ADR. Four choices decide its shape:
1. **Who approves for now.** The owner alone, or a teacher as well. The ADR allows both and labels them differently.
2. **One reader or two** before a story reaches children under 18.
3. **Whether the engine passes only the role**, as written, or whether you want a signed file (more work, no real gain until there is more than one reader).
4. **The first story to approve.** `ohm-law-series-parallel` needs its "shared" sentence reworded first.
