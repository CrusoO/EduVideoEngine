# ADR 0130: A request option that writes the story package beside the video

Status: Accepted by owner decision, 2026-12-17 ("yes do it", after reading the stop report). Proposed the same day (written by an agent session on branch `feat/engine-package-option`, stacked on `feat/engine-asset-ledger`). Builds on ADR 0127 (the story package). Touches no item of section 15 of the architecture. `docs/ENGINE_INTERFACE.md` gains contract 0.9 (additive).

## Decision
1. **A request option `options.storyPackage: true`** (story jobs; `false` and any other value are refused; absent means today's behaviour). It is in the request schema and in no key: it changes no frame and no sound, so the build key, the render key and the request hash of a request without it are unchanged (`story-closed-world-config.test.ts` guards this).
2. **What it does.** After the render and after every check of the job has passed (the strict gates, the closed-world check, the delivery checks), `scripts/video-job.ts` runs `scripts/story-package.ts` on the job folder. A story that failed a check is never packaged. A package that cannot be made ends the job as `qa_failed`.
3. **Output.** `<job>/story-package/` (ADR 0127) and a `storyPackage` field in `result.json`: `{ dir, manifest, downloadBytes }`, and the manifest in the `files` map. No new job stage: the work is inside `qa`.
4. **It works with the other options** (`qa: "strict"`, `closedWorld: true`).

## Limits, stated plainly
- The package step runs after the render, so a host that wants only the package still waits for the video; skipping the render is a later change (it needs the audio mix, which the render stage does today).
- The package is rebuilt on every run of the job (it is cheap, and not part of any stage key); the voice is mixed again.
- Everything of ADR 0127's limits applies: no real phone measurement, landscape layout only, no reduced-motion behaviour.

## Consequences
- Tests: the option is read as `true` only, leaves the build key alone and combines with the other two options (`story-closed-world-config.test.ts`). The job path was run once end to end on a four-sentence story with the Piper voice: the job ended `done`, `story-package/` held `index.html`, `voice.opus`, `voice.m4a`, `fonts/` and `manifest.json`, and `result.json` carried `storyPackage` (174 157 bytes to download).
- Contract 0.9 is additive: a host that never sets the option sees no change.

## For the owner
Accept or reject this ADR; say whether a host should be able to ask for the package without the video.
