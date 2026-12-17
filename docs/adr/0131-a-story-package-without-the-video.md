# ADR 0131: A story package without the video

Status: Accepted, 2026-12-17: the owner asked the agent to decide ("do which I think is best") when offered accept or reject. Proposed the same day (written by an agent session on branch `feat/engine-package-only`, from `fix/engine-baseline`; the owner asked how to give a host the package without waiting for the video). Builds on ADR 0127 (the story package) and ADR 0130 (the request option). Touches no item of section 15 of the architecture. `docs/ENGINE_INTERFACE.md` gains contract 0.10 (additive).

## Context
ADR 0130 makes the package after the render, so a host that wants only the package still waits for the MP4. The render is the slow part of a story job (ADR 0103, and the 90 s reference job of the speed research), and on a device the package replaces the video. The package needs only what the build stage writes: `story/page.html`, `story/timeline.json`, the voice clips and, with sidecar captions, `story/captions.vtt`.

## Decision
1. **`options.storyPackage` also takes `"only"`** (story jobs). `true` keeps its meaning (package and video). `"only"` makes the package and no video. Any other value is refused (`"Only"`, `"video"`, `false`).
2. **What `"only"` skips.** The render stage is reported as `skipped` with the reason, and the checks of the MP4 (size, streams, length) are not run, because there is no MP4. Every check before the render still runs (`qa: "strict"`, the closed-world check), and the package's own check (ADR 0127: manifest, hashes, sizes, budget, no local or network address) stands in the MP4 checks' place: it is the first entry of `qa.json` (`story_package`). `sources.json`, `provenance.json` and a sidecar `captions.vtt` are written as for a video. An MP4 that an earlier run left in the job folder is removed from the folder's top level, so `result.json` never lists a video this request did not make; the render cache in `story/` stays.
3. **The video later, from the same build.** The job runner keeps a second request hash that leaves out `options.storyPackage`. A request that differs from the last one in the same job folder only in that option reuses its stages: the build is skipped and only the render runs. The first hash still decides whether a finished job is returned as it is, so changing `"only"` to `true` does render. The host sends the same `requestId` and `idempotencyKey`.
4. **A fix found on the way.** A repeated request for a finished job with `storyPackage` returned a `result.json` without the `storyPackage` field; it now carries it when the package is in the folder.

## Limits, stated plainly
- The package's voice mix is the video's mix, made by `scripts/voice-finish.ts` from the same clips; the two files are not compared byte for byte.
- A host that needs an MP4 to share outside the app must ask again. The engine does not render on a device.
- A state file written before this change has no second hash: the first request after the change rebuilds once.

## Consequences
- Tests: `"only"` is accepted, keeps the build key, and its near misses are refused (`story-closed-world-config.test.ts`). The job path was run end to end with the Piper voice on a three-sentence story: `"only"` ended `done` in 16 s with `story-package/`, `captions.vtt`, `sources.json` and `provenance.json` and no `lesson.mp4`; the same request again returned the finished job with its `storyPackage` field; the request with `true` then skipped the build ("same inputs as the last run"), rendered, and listed `video`.
- Contract 0.10 is additive: a host that never sends `"only"` sees no change.

## For the owner
Accept or reject this ADR.
