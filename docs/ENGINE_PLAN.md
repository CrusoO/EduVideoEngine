# Engine plan

Status as of 2026-10-20, plus the 2026-11-10 entries in section 1 (the job runner, the stories and ADR 0086 to 0102, written from the ADR files and the git log of the `wp-a` branch). This is the only plan file: it replaces `docs/ROADMAP.md`. One phase numbering. The agent updates the status column and section 1 at every stop. Decisions themselves live in `docs/adr/`; this file points to them and does not restate their reasoning.

## 1. Where we are

- Phase 0 (spine) is closed with exceptions (tag `phase-0`).
- Branch `co-2` holds the pedagogy-layer work. WP0, WP1a, WP1b, WP2a, the conformance report, WP2b (gates G1 to G7, synthetic fixture, 28 corrupted copies (21 pedagogy, 7 maths), each rejected by the gate named for it; 32 since WP2c part a) and hardening H1 to H4 are done and committed. The WP2b stop report was reviewed on 2026-10-15. At that report: 1,244 TypeScript tests and 73 Python tests pass, the type check and secrets scan are clean, Stryker overall 94.80 with all 26 files at or above 90, and no live model call has been made. WP3 is built and committed (the reference lesson rebuilt natively in spec 2.0.0: six beats, 30 sentences, 9 claims, 138.1 s, 28 of 28 corruptions rejected, Stryker overall 94.83, 1,281 TypeScript tests and 73 Python tests). The local tag `co-2-wp2b` marks WP2b. Nothing is merged to main.
- Spec 2.0.0 exists; the legacy fixture is pinned to 1.0.0 and still validates. Spec 2.1.0 (additive, ADR 0053) is built in WP2c part a; the reference lesson stays at 2.0.0 until part b.
- WP2c part a is built: claim kinds `satisfied-by` and `product-of-roots`, step role `check`, `answerKind`, verifier handlers, a linear chain (3x + 5 = 20) as a test fixture that passes the full verifier, G5(d) (ADR 0054, no sentence of the reference lesson flagged), 32 corruptions (22 pedagogy, 10 maths), and `lessonMinStagePx` (the reference lesson needs 370 px). The audio policy is ADR 0052 and the chrome decision ADR 0051.
- Prompt 4 follow-ups are done: the stale-server hazard is fixed and proved (a port derived from the folder, no server reuse, a served-hash check), the sentences and beat table were printed for review, and `docs:check` was repaired (it had parsed zero rows). The player is 32.1 KB for the core and 37.9 KB with every chunk.
- The provider comparison (probes on prompt v1, planner on the byte-identical v2 request) has not been run. Only the reference-model recordings and one Gemini smoke fixture exist.
- Provider work package A, run on 2026-10-20 through OpenRouter's free models (50 requests a day without credit; ADR 0060): `google/gemma-4-31b-it:free` returned upstream 429 and `nvidia/nemotron-3-super-120b-a12b:free` upstream 404, 0 of 8 probes each. `minimax/minimax-m3.1-flash:free` passed probes 1 to 8 on prompt v1 and probes 9 to 13 (5 of 5), and is the default model for OpenRouter. The planner comparison on the v2 request and the three-run planner gate were not run: planner.v4 replaced them, and the models are compared by whether a generated lesson passes the gates.
- WP4 and WP5 built and run without the owner stops (ADR 0060, 0061): the arc planner (`planner.v4`), the scriptwriter (`scriptwriter.v1`), the composer as code, the assembler, the voice step, the assurance report and `pnpm lesson:build`. Recorded on MiniMax: the planner (repaired once), the scriptwriter (repaired once). The lesson built from those answers has 6 beats, 25 sentences, 9 claims and lasts about 129 s; it passes the validator, G1 to G7 with Piper durations, the resolver, the layout checks and the SymPy verifier (`packages/pipeline/tests/recorded.test.ts` replays it). It is not publishable: two grounded claims (`quad.sum.claim.root`, `quad.sum.claim.mistake`) have no approval, and a person has not read the sentences. 1,490 TypeScript tests and 132 Python tests pass. The pattern library has nine patterns (ADR 0062: the statement card).
- Not done: a second and third generated lesson (the Phase 1 exit needs three; new algebra content records are paused, section 9), sentence-level approval (APR), a real-device run, a listening test, Hindi voice, the mutation floor for four pipeline files and the four `build/*` files (waived until 2026-11-30, ADR 0064; six other pipeline files meet it), a run of the three-lesson set on a paid or second free model.
- 2026-10-22: OpenRouter retired `minimax/minimax-m3.1-flash:free` (HTTP 404, "the free launch period ended"; the paid `minimax/minimax-m3.1-flash` is $0.15 per million input tokens and $0.60 per million output tokens). Replay of every recorded answer still works; no new answer can be recorded under the old model id. Until a model is chosen the scriptwriter's answer for the current lesson is an authored stand-in written by Claude Code (ADR 0075), marked `authored-standin` in its fixture. The options are in ADR 0075; the owner chooses (a paid model needs the owner's word, ADR 0060 rule: no paid service).
- 2026-10-23: the first lesson outside algebra, "how a neuron adds up its inputs" (`MATH.ML.NEURON.WEIGHTED_SUM`, ADR 0076): the `table` component, three patterns, ten records and a `value` answer kind; planner and script are authored stand-ins, the lesson builds in replay with 0 requests, passes every gate and SymPy, and is `publishable: no` until four grounded claims are approved. What it could not do (no exponential in the expression language, so no sigmoid; no network diagram or bar chart; four terms do not fit one line of a phone) is in ADR 0076.
- 2026-11-04: story video render speed (ADR 0103, accepted in part on 2026-11-10): measured on the development laptop, a 105 s animated story takes about 257 s to build and render (voice synthesis 37%, frames 21%, encode 15%, voice finish 10%); the build phases print their time. Built: `pnpm voice:bench` (measure only) and a content-keyed sentence audio cache (off by default for `video:job`, opt in with `--sentence-cache`; a second build of a 14-sentence story took the voice phase from 80.4 s to 2.8 s with identical audio). Worker and thread tuning was measured and dropped.
- 2026-11-11: owner decision, recorded in ADR 0105: Claude (Anthropic) is the only live LLM provider. The Anthropic adapter is built and tested against a fake HTTP client (no live call made yet); the Gemini, Groq and OpenRouter adapters, keys and tests are removed. Earlier recordings still replay. The older provider notes in this plan (Gemini primary, Groq, OpenRouter free models) are history.
- 2026-11-10, status refresh (facts from the ADR files and `git log`; the work-package table and the phase table below are unchanged):
  - The video job runner exists (ADR 0086, built 2026-10-23 and 2026-10-24): `pnpm video:job <request.json>` takes one request file and writes `dist/jobs/<requestId>/` (events, state, result, sources, QA, the mp4); contract in `docs/ENGINE_INTERFACE.md` section 10. It came with the curriculum map of the CBSE maths books, book pointers on claims, the job watch page and an optional `trace` field. The request id is capped at 48 characters so a job path stays under the Windows limit.
  - Narration and scripts: the per-beat scriptwriter and a model bake-off judged by the engine's own rules (ADR 0087); plans and drafts written in code with a model only polishing (ADR 0088).
  - What a job can start from (ADR 0089, 0090, 0091): a prompt (a lesson from whatever the knowledge base holds), a draft explainer from text the host supplies (`source`), and an animated story from a drawing language (`story`, with two visual styles). Exactly one of `curriculum.nodeId`, `prompt`, `source` or `story` is given.
  - Story quality: ADR 0092 (3Blue1Brown-quality improvements, accepted), ADR 0096 (flood reveal, shared outline style, pause markers), ADR 0097 (spoken delivery: pronunciation, loudness, pacing, captions), ADR 0098 (drawn props that grow, a readable font), ADR 0099 (every animated video follows one explainer pattern), ADR 0101 (cues that name a word), ADR 0102 (a placement grid, more props, fixable notes). ADR 0096 to 0099 were accepted by the owner on 2026-11-03 and ADR 0101 and 0102 on 2026-11-04.
  - Job safety (ADR 0093, built 2026-10-29 to 2026-11-04): per-stage time limits, a crash answer instead of a job that looks running, job slots, and `pnpm jobs:gc`.
  - Patterns and tests: the `balanceScale` component and the `balance-scale-worked` pattern (ADR 0094; the pattern library now holds eighteen patterns) and the renewed mutation waiver (ADR 0095).
  - Not built: the verified figure layer (ADR 0100 is a proposal).
  - Several of these ADRs still carry a `proposed` Status line although their code is merged (0086 to 0091 and 0093). The Status lines were left as written; the owner decides when to mark them accepted.
  - Tests: `pnpm test` is run with `LLM_MODE=replay`. On 2026-11-10 the suite had nine failing tests on `wp-a`: three for the neuron lesson (a recorded fixture for a retired model), one for the player core size (36.7 KB against a 36 KB ceiling), and five that were stale or read the environment; the last five are fixed in the branch `chore/engine-hermetic-tests`. The job-runner tests now run in a temporary folder (`VIDEO_JOBS_DIR`) and no longer touch `dist/jobs`.
- 2026-11-27: scene templates, slice 1 of more kinds of story video (ADR 0119, Proposed; branch `feat/scene-templates`, not merged): an optional scene field `template` with eight closed kinds (checklist, table, comparison, steps, quiz, bars, definition, endcard) that code lays out and cues on the sentences with no model and no host coordinates; contract 0.2, additive. One fixture each in `fixtures/templates/`, all passing the strict gates; the checks run and the frames looked at are in the pull request. No person has reviewed the pictures; Devanagari in a template was kept as given but not rendered. The owner accepts the ADR.
- 2026-11-27: voice registry and a development path for Hindi and Nepali (ADR 0120, Proposed; branch `feat/voice-registry`, not merged): `config/voices.json` lists the 14 voices the engine speaks with (all `development-only`, none cleared, licence statements as the cards give them), `options.voiceName` is checked per locale, a Hindi or Nepali story job renders end to end (Kokoro `hf_alpha` and Piper priyamvada for Hindi, Piper chitwan for Nepali) with the engine's own Devanagari font, and three engineer-drafted sample videos are ready for native listeners (not committed). Kokoro Hindi is graded C, Nepali is unchecked, no listening test is done; contract 0.3, additive.
- 2026-11-27: opt-in render profiles and a page-ready timeout (ADR 0121, Proposed; branch `feat/render-profiles`, not merged): request option `options.render` with `profile` `standard` (default, output and keys unchanged) or `fast` (1280 by 720, x264 veryfast crf 23, frames piped to the encoder) and `pageReadyTimeoutMs` (30000 to 180000, in no key; also `VIDEO_PAGE_READY_TIMEOUT_MS`), and a failure message that says it was a page-ready timeout and what to do; contract 0.4, additive. `portrait` is not built (it needs a portrait scene-layout design). Measured on two jobs on a machine short of memory (see the ADR): 20 to 24 percent smaller file, equal duration and frame count; standard output proved byte-identical to unmodified wp-a on one job; no speed-up is claimed.
- 2026-12-01: object-core and a live 3D region in a story video (ADR 0122, Proposed; branch `feat/object-core`, not merged): a package of 3D objects built from maths (shared with the student app, which takes a built copy), a pure motion function of time, and an optional story visual `object3d` on a grid area of at most three by three that the page draws from the registry with software WebGL and labels with the engine's own text; contract 0.5, additive, nothing changes for a story without it. A spike on the development machine measured about 100 ms a frame for 100,000 triangles at 960 by 540 and about 170 ms at 1920 by 1080 (see the ADR). The owner accepts the ADR; every object is unreviewed. A single-file offline reviewer page and a merge script (branch `feat/reviewer-page`) let volunteers check each object's written facts; two different reviewers marking every fact Right gives `community-reviewed`.
- 2026-12-01: what the primary voice cards say and what clearing each voice needs (ADR 0123, Proposed; branch `feat/voice-clearing`, not merged): the four model pages were read; the registry already states them correctly (Piper Hindi is CC BY-NC-SA, not usable in a shipped product; Piper Nepali's dataset is CC0, so an outside report that said OpenSLR CC BY-SA was wrong); no voice is cleared or removed or registered; a guard test keeps a non-commercial voice from ever being made eligible; the steps each voice still needs (listening test, counsel, the owner's record; for Indic Parler-TTS the gated conditions, an adapter and counsel on one dataset licence) are listed. The owner accepts the ADR.
- 2026-12-17: baseline repaired and a closed-world check for story videos (ADR 0126, accepted by the owner 2026-12-17; built on branch `feat/engine-closed-world` from `fix/engine-baseline`, merged locally into `fix/engine-baseline`, not pushed). The baseline had one red test, a pinned story-page hash that had drifted because the page embeds `scripts/story-runtime.js` (commit 9d2711f, ADR 0122) and two page changes (41be0f6, 4c08cef); re-pinned with the cause measured in the test; the full suite was 184 files, 6175 passed, 1 failed, 1 skipped before the repair. New: sentence markers `[claim id]` and `[link]`, request option `options.closedWorld`, `config/story-links.json`, contract 0.6, additive. No claim record is `approved` yet, so a story that cites a claim is refused until a person approves some; the connector list is engineer-written and not reviewed. Uncommitted work from 8 and 9 December in the main engine folder (ADR 0124, 0125 and 12 files) was left alone.
- 2026-12-17: a story package and player (ADR 0127, accepted by the owner 2026-12-17; built on branch `feat/engine-frame-equality`, stacked on `feat/engine-closed-world`, merged locally into `fix/engine-baseline`, not pushed). E2: a frame of a story depends on its time alone (three stories, ten times, byte-identical, in any order and on a fresh page). E3: `pnpm story:package` makes a folder of static files (page, player, Opus and AAC voice, fonts, manifest) that plays on a device with the video's own frames; contract 0.7, additive; no job option writes it yet. Measured on this laptop only: a frame draws in a median of 3.3 ms with the CPU slowed six times. Not done: a real phone, portrait layout, reduced motion, playback speed, the engine package (INT).
- 2026-12-17: programs (ADR 0128, accepted by the owner 2026-12-17; built on branch `feat/engine-programs`, stacked, merged locally into `fix/engine-baseline`, not pushed). A `program.json` maps a short diagnosis to ordinary lessons by hash; `pnpm program:check` refuses a program whose lessons are missing, invalid, changed, in another language, ungated or too big, or whose diagnosis is malformed; contract 0.8, additive. Tested on two existing lessons as stand-ins; no real program exists (it needs lessons written for the misconceptions). Not done: the manifest entry (INT), approval records, a diagnosis that adapts.
- 2026-12-17: asset licence ledger (ADR 0129, accepted by the owner 2026-12-17; built on branch `feat/engine-asset-ledger`, stacked, merged locally into `fix/engine-baseline`, not pushed). `config/asset-licences.json` and `pnpm assets:check`; the suite fails on an unlisted package, font, model or mesh, a changed licence, or a copyleft package that ships. Direct dependencies only; the licences are as declared, not read by counsel.
- 2026-12-17: `options.storyPackage` (ADR 0130, accepted by the owner 2026-12-17; built on branch `feat/engine-package-option`, stacked, merged locally into `fix/engine-baseline`, not pushed): a story job can also write the story package of ADR 0127; contract 0.9, additive. Run once end to end (job done, 174 KB to download). The package is still made after the render, so a host cannot yet ask for it without the video.
- 2026-12-17: a package without the video (ADR 0131, Proposed; branch `feat/engine-package-only` from `fix/engine-baseline`, not merged): `options.storyPackage: "only"` skips the render and the MP4 checks; the same request with `true` later reuses the build and only renders; contract 0.10, additive. Run end to end (package only in 16 s; the later video skipped the build). Fixed on the way: a repeated finished job lost its `storyPackage` field.
- 2026-12-17: player modes and a phone test (ADR 0132, Proposed; branch `feat/engine-player-modes`, stacked on `feat/engine-package-only`, not merged): still pictures for reduced motion, a portrait layout with the sentence below the frame, a measure panel, and `pnpm story:serve` for a phone on the same Wi-Fi; contract 0.11, additive. The owner will lend a phone; the test steps are in the ADR. The owner accepted the declared licence stance of ADR 0129 for now (not read by counsel).
- 2026-12-17: the closed-world check reads Hindi and Nepali numbers (ADR 0133, Proposed; branch `feat/engine-indic-numbers`, stacked on `feat/engine-player-modes`, not merged): Devanagari digits, the Indian grouping, Hindi and Nepali number words from the spoken-maths lexicon, and scale words in every language; a round trip of the spoken-maths speaker and the reader agrees on every sampled number in five voice modes; contract 0.12 (stricter). Owner decision pending: an offline speech recogniser for a voice round trip.
- 2026-12-17: approving claims by machine checks and a random sample (ADR 0134, Proposed; branch `feat/engine-sampled-approval`, stacked on `feat/engine-indic-numbers`, not merged): `pnpm claims:sample` and `pnpm claims:approve`, a zero-failure plan of at least 2 % at 95 % (149 read per batch), approvals in `approvals/` keyed to record hashes and counted by the closed-world check. Run end to end on scratch copies; no claim is approved in the repository. Owner task: choose the plan and review the 23 engine claims.
- 2026-12-17: measure mode no longer counts the voice's start-up as a stall (a correction to the stall definition in ADR 0132, found in a first browser test of the package; branch `fix/engine-measure-start-stall`, not merged). The browser's voice sits at time 0 for about 0.3 s after Play (the output device starts), and the panel counted that as "stalls 1". Now a stall is counted only after the voice has moved since the last Play or jump; the start-up is shown on its own as `voice start N ms` (and as `voiceStartMs` in `StoryPlayer.getStats()`). A voice that freezes for more than 250 ms mid-play still counts. Three browser tests with a fake voice clock (the late-start and jump tests fail on the old player). Player script only; no contract change.
- Open items that cost nothing to carry: Groq blocked from Node by a network filter (do not bypass). The mutation waiver (ADR 0045) is closed by ADR 0048.

## 2. Phases and exits

| Phase | Scope | Exit gate | State |
| --- | --- | --- | --- |
| 0 Spine | Contract, resolver, player, verifier, layout, stage look, one hand-written lesson | Sync within 200 ms, corrupted lessons rejected, Devanagari renders | Closed with exceptions (below) |
| 1 Compile | Track A: providers. Track B: CO-2 pedagogy layer. Then scriptwriter, composer, end-to-end | Reference lesson plus 3 generated algebra lessons (sum of the roots, linear equations, one more) pass every gate, with no hand-edited JSON | In progress: one generated lesson passes every gate; two more need new algebra content (paused, section 9) |
| 2 Platform | The engine package and the YourTutor integration (work package INT, `docs/ENGINE_INTERFACE.md`), real Android and Bluetooth runs, production voice and licence, cold-start offline, MP4 export in two profiles (portrait 1080 by 1920, landscape 1920 by 1080), playback rate, Hindi then Nepali for maths behind native review | Hindi maths read-aloud 100% correct; Nepali listening gate passed; each device test recorded | Not started |
| 3 Learning | Pause-and-ask beats, per-claim analytics, study against a text-only control with recall and reasoning scored separately | A measurable gain in reasoning scores | Not started |
| 4 to 6 | Numerical physics then chemistry; one grounded subject as a pilot; languages by subject, teacher tools, offline packs | Subject entry gate per subject (docs/ENGINE_ARCHITECTURE.md section 13) | Gated: nothing starts unless Phase 3 shows a reasoning gain |

Phase 0 exceptions still open: no real Android phone run, no Bluetooth test, no listening test, no Hindi voice, mutation tests missing for the voice code and the interruption code (the Python step handlers are covered by Cosmic Ray, ADR 0047), lazy loading in YourTutor unconfirmed, no cold-start offline, no playback rate, no production voice licence.

Phase 1 is algebra and English only. Geometry and trigonometry wait for ADR 0044 (new node types: square root, pi, sin, cos, tan). The 10-lesson target waits until author minutes per lesson are measured.

## 3. Work packages

Stops mean the agent stops and shows a report; nothing continues until the owner says go.

| ID | Scope | State | Depends on | Gate |
| --- | --- | --- | --- | --- |
| WP0 | ADRs for the amendments, naming, docs | Done (ADR 0027 to 0041) | none | Owner approved |
| WP1a | Spec 2.0.0, new fields, canonical hashing, explicit idempotent migration, versioned validators, `approvalStatus` rename | Done | WP0 | Hash tests pass; legacy fixture validates |
| WP1b | Claim graph derived from step links; closed step kinds with one verifier handler each | Done | WP1a | Each handler has a rejecting test |
| WP2a | Arcs, slot table, patterns 7 and 8, skill, conceptClaim and practiceQuestion records, prerequisite check, seed records | Done, accepted with conditions | WP1a | Patterns instantiate; records validate |
| C0 | Conformance report: the build against CO-2 and AM-1 to AM-21 | Done (committed) | none | `docs/gate-reports/co-2-conformance.md`; differences that touch a hash, a gate or a decision wait for the owner |
| WP2b | Synthetic compliant fixture; gates G1 to G7; 28 corrupted copies in `verify:gate` with `--list` | Done (committed; stop report reviewed) | C0, WP1b, WP2a | Clean fixture passes; all 28 rejected by the gate named for each |
| H1 to H4 | Two Stryker configs, harden env, limiter and arcs, refactor secrets scan, Python mutation tool or recorded gap | Done (Cosmic Ray runs on the Python handlers: 79.75%, ADR 0047) | none | Main run at or above 90 per file; waiver files listed; expiry test |
| A | Providers: Gemini limits verified, smoke, diagnosis of the 503 and 429, probes 1 to 8 on prompt v1, planner on the v2 request, request-size check, decision gate | Done on OpenRouter free models (ADR 0060; owner to confirm MiniMax); one plan run, not three | none | A provider qualifies: fits its token limit, 7 of 8 probes, valid plan with at most one repair in 3 runs |
| WP3 | Retrofit the reference lesson to problem_first with the derived claim graph and real roles; real audio, golden frames, sync re-measured; length reported against the caps | Built and committed (3d82c1e); stop report under review; ADR 0049 accepted, ADR 0050 proposed until the sentences are read | WP2b | Passes every gate, G2 as a failure |
| WP2c | Part a: spec 2.1.0 (additive): claim kind `satisfied-by`, step role `check`, explicit recall `answerKind`, `exprRefs` on grounded claims; verifier handlers and maths corruptions M8 to M10; a deterministic number-word check in G5; the lesson's minimum stage height reported. Part b: a hook that poses the problem through a second recall practice question; the misconception beat bound to a claim; the reference lesson rebuilt with those and its sentence fixes | Part a done; part b paused pending December (see section 9) | WP3 | A linear chain passes the full verifier; every new rule has a rejecting corruption; the Python ratchet is raised |
| WP2d | `balanceScale` component with its verify hook, height cost and golden frames, and a picture pattern for linear equations so the variety rule can hold | Paused pending December (see section 9) | WP2c | A linear-equation lesson passes the variety rule |
| WP2e | Responsive scenes: patterns declare a wide (two-column) arrangement with the existing solver rule; golden frames at 768 and 1920; the player specs pass on Chromium, Firefox and WebKit at phone, tablet and desktop sizes | Paused pending December (see section 9) | WP2d | The reference lesson passes the layout checks and frames at phone, tablet and desktop widths |
| WP4 | Pedagogy rules in the planner prompt (planner.v4): arc, slots, learning goals, claim order, prerequisites, variety rule; probes 9 to 13; re-run the size check; re-record only changed fixtures | Done (2026-10-20): planner.v4 recorded, probes 9 to 13 5 of 5, size check noted in `prompts/VERSIONS.md`; stop waived (ADR 0060) | A, WP2b | Probes pass on the chosen provider |
| WP5 | Scriptwriter (claims-first, roles, link sentences), composer, end-to-end command | Built (2026-10-20), stop waived (ADR 0060): one generated lesson passes every gate; not yet publishable (approvals) | WP4 | A generated lesson passes every gate |
| WP6 | Recall and reasoning question schema, per-claim analytics event schema, study design with thresholds written first | After WP3 | WP3 | Thresholds recorded before any study |
| RS | Render speed: measure, then one ADR (`docs/adr/0103`) comparing a warm browser, a frame cache and the measured bottleneck | ADR proposed 2026-11-04, waiting for the owner; nothing built | none | The owner approves one option; then tests that reject a stale cache or a changed sample |
| INT | Engine package build (`dist/engine-package` with a manifest), the player API fixed from `packages/player/src`, contract tests here; publish the package from CI as a versioned archive; YourTutor adds its copy script and smoke test in its own repository and session | Phase 2, after the Phase 1 exit | Phase 1 exit | Package matches its manifest and budgets; YourTutor's smoke test plays a lesson to its first question point and reaches the end |
| APR | Sentence-level approval: approval records for sentences, tied to their hashes, and the lesson state in the manifest; needed before any family sees an engine lesson with drafts off | Phase 2, before any pilot use of an engine lesson | INT | A lesson with one unapproved sentence is draft; with every sentence and grounded claim approved it is approved |

Order that matters: C0 then WP2b. A can run any time the owner is ready, on its own branch. WP4 needs both A and WP2b. WP2c needs WP3 (the retrofit shows what the claim graph looks like for a real lesson).

## 4. Decisions

**Made** (each has an ADR; owner stated or approved):
- System prompt v1 frozen; pedagogy rules ride in pass prompts; planner v3 never recorded; planner v4 adopts CO-2 (ADR 0038 to 0041 and the prompt chain).
- Claims in every beat; sentence roles; one spec bump; hash scope (beat fields into that scene, plan fields into the bundle only).
- Verification label derived into package metadata; approvals outside the bundle; static objects text-only with no digits.
- Closed step kinds; ADR 0042 linear part accepted for WP2c; restrict, restricted-roots and the Pythagoras theorem deferred.
- Variety rule replaces the ratio rule (D1).
- Phase 1 exit is algebra only (D3).
- A function graph counts toward G3(c) through the claim's equation (ADR 0049); corruption C21 added (28 in total).
- The sheet chrome is a budget (184 px) for a dedicated compact engine layout. YourTutor's existing lesson sheet measures 272 to 298 px at 360 by 640 and cannot host an engine lesson as it is (measured 2026-10-15).
- A lesson is one skill, typically 2 to 5 minutes; the 300 s figure is a warning threshold, not a length to reach. A longer lesson is a different arc (concept_first has a second worked example), not padding.
- Mutation floor: 90 per file in one full run. The seven-file waiver (D4) was closed by ADR 0048 because every file reached 90. New gate files and arcs never had a waiver.
- Gemini primary, Groq optional; no network-filter bypass; free tier only in Phase 1.
- Numbers derived by code may be shown when SymPy proves them (owner, 2026-10-22), first for the roots the check beat draws (ADR 0073); a record is still the source of everything else.
- Phase 1 provider: OpenRouter free models, `minimax/minimax-m3.1-flash:free` by default; WP4 and WP5 ran without separate stops (ADR 0060, owner statements of 2026-10-20). Proposed, awaiting the owner: ADR 0061 (arc planner, scriptwriter, composer as code), ADR 0062 (statement card), ADR 0063 (a cut-off answer is not recorded), ADR 0064 (mutation waiver for part of the compile pipeline, expires 2026-11-30).

**Open** (owner decides; defaults suggested):
| Question | Suggested default |
| --- | --- |
| Confirm D3: algebra only for the Phase 1 exit | Yes |
| ADR 0044 node types for geometry and trigonometry | Keep as proposal until a geometry lesson is wanted |
| Is `misconception_first` usable before a picture pattern exists for mistake and hook beats | Hold it; use the other two arcs |
| Production voice: Indic Parler-TTS or a cloud voice for English | Decide after a blind listening test with 3 to 5 teachers |
| Groq: IT allow-list, a personal device, or defer | Defer; Gemini alone can pass the gate |
| Sheet chrome height | Decided as a budget: 184 px for a dedicated compact layout (`docs/ENGINE_INTERFACE.md`). Open: whether to aim for 160 px so the central rule can be drawn (430 of 480 px); decide at INT |
| Hindi and Nepali digits on screen | Latin, pending native-reviewer confirmation |
| Geometry and trigonometry timing | After Phase 1 exit and an ADR on node types |
| Python mutation floor on the step handlers | Done in WP2c part a (ADR 0056): a ratchet file holds the floors, `steps.py` 79.75% and `checks.py` 88.61%. Open: reach 90 on both (about 13 kills in `checks.py`, about 33 in `steps.py`) |
| Picture patterns for linear equations | The variety rule passes today only for content that supports the plot and hops patterns (sum of the roots); linear equations has neither hops nor a plot of a root pair, so WP2c needs one more picture pattern or the rule is revisited by ADR |
| Hook that says something | Reuse the recall practice question: a second question record about the lesson's example equation, posed by a question sentence in the hook. No new sentence role or claim kind (each new role touches the schema, the gates, the corruptions and the prompts) |
| Owner backlog: U1 point cue, U2 hints on practice questions, U3 isomorphic variants of practice questions | Not scheduled. U2 and U3 change the schema and need a spec 2.x bump |
| Which free model generates lessons | `minimax/minimax-m3.1-flash:free`, chosen by the agent because it was the one that answered and passed (ADR 0060). It is a reasoning model, so a call takes 10 to 90 s; free models can vanish or go upstream-down. Adding 10 credits to the OpenRouter account lifts the cap from 50 to 1,000 requests a day |
| Audio files in git | Adopt: audio is committed only for the reference lesson and fixtures that tests need; new lessons commit the manifest (hashes and durations) and regenerate audio. The reference lesson has 5.3 MB of WAV and ten lessons would add about 42 MB to `.git`; the format is decided by ADR at INT |

## 5. Budget

About $1,000 in total. These are planning estimates, not quotes. Phase 1 model calls are free-tier: $0. Reserve $400 to $500 for native Hindi and Nepali reviewers (the one cost not to cut). Batch voice generation $10 to $40. Hosting about $0 (static bundle). The remainder covers a used low-end Android phone, a domain and reruns. Do not buy: a Remotion licence, avatar tools, a commissioned recording before the listening test, a lawyer for an open voice question (choose a voice without the question).

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| Authoring cost per lesson (concept claims, a misconception, two questions, prerequisites) | Measure author minutes on the first two lessons; keep the 3-lesson exit |
| The planner request outgrows a provider's per-minute token limit after CO-2 | Gemini primary; re-run the size check after planner.v4 |
| Free providers unreliable or rate-limited | Record and replay, resumable pipeline, adapters |
| A weak free model fails validity rules | Compare with the reference recordings; one repair retry; a stronger model is an environment change only |
| Gates enforce consistency, not learning | Phase 3 study; no new subject without a reasoning gain |
| Rule-bound scripts sound stiff | Listening check with teachers; tune the transition list per locale |
| Step-kind set too small for new topics | Add kinds only by ADR, after testing against the topic |
| Mutation floor missed on new code | Gates are pure functions written with their corruptions; no waiver for them |
| A key leaks | One reader file, pre-commit scan, rotate if ever shown |

**Assumptions to test** (none of these is proven)

| Assumption | How it is tested |
| --- | --- |
| 200 ms is a good enough sync tolerance | Real-device runs, then students in Phase 3 |
| The core-claim narration floor (8000 ms) is a placeholder | Tuned in Phase 3; a warning for generated lessons until then |
| The sheet chrome is 184 px on a phone | Measure the real lesson sheet |
| A fixed component library removes most code-failure modes | Measure against the reference set |
| Pause-and-ask raises learning over passive video | Phase 3 study with a text-only control |
| The CO-2 gates raise reasoning scores | Phase 3 study, recall and reasoning scored separately |
| The variety rule keeps lessons from being walls of words | Listening and viewing checks; revisit with Phase 3 data |
| Nepali vocabulary and accent differ by region | Ask regional reviewers |
| Cost per finished minute is low enough | The cost ledger, from the first generated lesson |

## 7. What to measure from now on

Author minutes per record kind and per finished lesson (log in `docs/AUTHORING.md`). Model calls, tokens and repair calls per lesson, by the rule that triggered the repair. Gate failures by gate in generated lessons. Listening notes on goal, link and transition sentences. Which arcs fail the variety rule at which lengths.

## 8. Owner tasks (nothing here is for the agent)

1. Done on 2026-10-15: the existing YourTutor lesson sheet has 272 to 298 px of chrome at 360 by 640 (header 53, step path 51 to 70, caption area 80 to 104, controls 97, fixed bottom bar 77), not 184. So 184 px is a budget for a dedicated compact engine layout at INT, not a measurement. The number the host must meet is each lesson's minimum stage height.
2. Enter or confirm the Gemini free-tier limits from AI Studio; ask IT about Groq or leave it.
3. Request access to the Indic Parler-TTS model (free) so its licence text can be read.
4. Recruit 3 to 5 teachers for the blind voice listening test, and one maths teacher to review prerequisites and concept claims.
5. Find one native Hindi and one native Nepali STEM teacher before Phase 2.
6. Write the next two topics (linear equations and one more algebra topic) in your own words, each with a concept claim, a misconception, a recall and a reasoning question, and prerequisites. Use the sum-of-roots files as the template.
7. Confirm the old paid-provider access key is deleted.
8. Run the sync harness once on a real Android phone.
9. Keep the two repositories independent: one Claude session per repository, each working in its own folder (both folders may be open together to look at changes). Remove stray engine files from YourTutor, and give YourTutor its own docs pass with the same method (`docs/ENGINE_WORKFLOW.md` section 10, `docs/ENGINE_INTERFACE.md`).
10. Done on 2026-10-15: the six fonts in the engine's hash lock are byte-identical to YourTutor's (the first 8 and last 5 hex characters of each sha256 were compared). YourTutor also has two Geist Mono files that the engine does not use. Repeat the check if YourTutor's fonts change. Ongoing drift is checked at integration by the manifest hashes (`docs/ENGINE_INTERFACE.md`), not by reading YourTutor from engine tests.
11. Paused: do not write linear-equation content records (a new conceptClaim, misconception, or practiceQuestion for linear equations) until the first community is chosen after December. The reference lesson and its existing seed records stay as the correctness proof.
12. Read the generated sentences (`dist/lessons/bundle.generated.math-alg-quad-sum-of-roots.en-IN/script.json`, or play it with `pnpm lesson:play`), then approve or reword the two grounded records it uses (`quad.sum.claim.root`, `quad.sum.claim.mistake`): without a current approval for each the lesson is `passes` but not `publishable`.
13. Rotate the three API keys (Gemini, Groq, OpenRouter): they were pasted into a chat on 2026-10-20 (workflow section 5, rule 6). `.env` was never committed.

## 9. Direction and decisions pending the December field visit

**Direction (proposed, owner to confirm).** Vision: every child understands what they are taught, first in the language they think in, then in the languages that open doors. Mission: the trusted, community-governed layer that turns verified knowledge into clear explanations in languages that large AI systems serve poorly. ADR 0058 records this as proposed direction.

**Likely first subject.** Early-grade numeracy, oral-first, with recorded human voices, teacher-led and usable offline. The first community, language and subject are chosen after a field visit in December 2026. No algebra-specific work is started for the new subject before then.

**Algebra reference lesson.** Keep it as the proof of correctness and the regression test. Do not extend algebra content: no new concept records, misconception records, or practice questions for algebra topics beyond the sum-of-roots lesson. The reference lesson is the benchmark against which all generic engine changes are tested.

**Paused until the first community is known.**
- WP2c part b (hook redesign, misconception bind, sentence fixes for the reference lesson)
- WP2d (balanceScale component, picture pattern for linear equations)
- WP2e (responsive scenes, two-column arrangements)
- Owner task 11: do not write linear-equation content records

Nothing is deleted; these work packages stay in section 3 with their gates and return when the first community's needs are known.

**Generic work that continues regardless.**
- APR (sentence-level approval records and the lesson state in the manifest): needed before any lesson is seen by a family
- Claim checks and verifier handlers (the algebra set is the correctness proof; new handler kinds are added only with new content)
- Minimum stage height and the layout budget (generic across subjects)
- Per-locale number-word checks (G5 part d is English; the hook for other locales is in place)
- Provider work package A and WP4 (planner prompt): the algebra lesson remains the test case
