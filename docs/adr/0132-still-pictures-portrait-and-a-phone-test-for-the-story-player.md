# ADR 0132: Still pictures, portrait and a phone test for the story player

Status: Accepted, 2026-12-17: the owner asked the agent to decide ("do which I think is best") when offered accept or reject. Proposed the same day (written by an agent session on branch `feat/engine-player-modes`, stacked on `feat/engine-package-only`; the owner asked for portrait and reduced-motion support "if the legal issue is minimum", and agreed to lend a phone for a test). Builds on ADR 0127 (the story package and player). Touches no item of section 15 of the architecture: the player still draws nothing itself, and every picture is `window.__draw(T)` of the render's page. `docs/ENGINE_INTERFACE.md` gains contract 0.11 (additive).

## Context
ADR 0127 left three gaps: the player was landscape only, it had no reduced-motion behaviour, and nobody had measured it on a real phone. WCAG 2.3.3 (Animation from Interactions) names `prefers-reduced-motion` as the way to honour a person's setting, and it exempts motion that is essential to the information. A teaching animation is often essential, so the answer is not to remove the pictures but to stop them moving. A 1920 by 1080 frame on a phone held upright is about 390 by 220 points, so the words in it are too small to read.

## Decision
1. **Still pictures.** When the device asks for reduced motion (`prefers-reduced-motion: reduce`), when the address has `?motion=still`, or when the person presses the new **Still** button, the picture does not move. While a sentence is said, the frame shown is the render's frame at the end of that sentence (`__draw(end - 1)`, where the end is the next sentence's start or the end of the scene); it changes only when the next sentence starts. `?motion=full` turns it off whatever the device says. The voice is unchanged. A still picture is drawn once per sentence, so it also costs less battery on a slow phone.
2. **Portrait.** When the window is taller than it is wide, the frame fills the width at the top, and the sentence being said is shown below it in 22 px type. The synthetic-voice credit is shown under the sentence; on a screen narrower than 560 px the bar drops the credit and tightens so every control fits. Held sideways, nothing changes from ADR 0127.
3. **Measure mode.** `?measure=1` shows a panel with: the time to ready, the voice file chosen and what the browser said it can play, frame draw times (p50, p95, max), frames a second, gaps between frames over 50 ms, voice stalls (the voice clock did not move for more than 250 ms while playing), the largest drift between the voice clock and the wall clock, and the device's pixel ratio, screen, cores and memory. `StoryPlayer.getStats()` returns the same numbers. Nothing is sent anywhere.
4. **API, additive.** `setStill(on)`, `isStill()`, `getStats()` and a `still` event. Nothing of version 1 of the API changes.
5. **A test server for the phone.** `pnpm story:serve <package folder> [--port 8080]` checks the package (a broken one is not served), then serves only the files its manifest lists on the local network, answers GET and HEAD, and supports one byte range per request, because Safari on an iPhone asks for audio in ranges. Its answers are pure code (`packages/pipeline/job/story-serve.ts`, mutation score 96.55); the script adds only the socket. It is a development tool, plain HTTP, never a way to ship lessons.

## Limits, stated plainly
- A still picture shows the end of its sentence, so a shape that arrives late in a sentence is on screen from the sentence's start. A story that wants a reveal to stay hidden until a word is said loses that in still mode.
- The portrait sentence is the whole sentence, not the caption cues of ADR 0114, and the words drawn inside the frame stay small.
- The measure numbers come from the browser's clocks; "drift" says how far the voice clock moved from the wall clock, which is a sign of stalls or a slow decoder, not a measure of lip-sync.
- Safari has had bugs with Ogg Opus (support arrived around Safari 18.4; later reports describe it as incomplete, with wrong durations in 18.5); the player chooses by `canPlayType`, so an iPhone that says it can play Opus gets Opus. The measure panel shows which file was chosen, so the phone test will tell.
- The licences of ADR 0129 are still as declared, not read by counsel; the owner accepted that for now (2026-12-17).

## Consequences
- Tests: `story-player-modes.test.ts` (7 browser tests: still frames equal the render's frame at the end of each sentence and do not change within it; the same test fails with motion on; the address, the button and the API switch the mode; portrait puts the frame at the top, the sentence below in large type, the credit on screen and every control within 390 px; landscape is unchanged; measure mode fills its panel and stats, and stays hidden without the flag). `story-serve.test.ts` (13 tests). The markup test of `story-package.test.ts` names the new elements. The existing six player tests pass unchanged.
- The package grows by the size of the new player code (a few kilobytes).

## For the owner: the phone test (about 15 minutes)
1. On the laptop: run a story job with `options.storyPackage: "only"` (or `pnpm story:package <job folder>`), then `pnpm story:serve dist/jobs/<id>/story-package`. It prints an address such as `http://192.168.x.x:8080/?measure=1`.
2. Put the phone on the same Wi-Fi and open that address in Chrome. If the page does not open, allow Node.js through the Windows firewall for private networks.
3. Press Play and let it run to the end, once held sideways and once held upright. Then add `&motion=still` to the address and play again.
4. Take a screenshot of the green panel at the end of each run, and note anything that looked wrong (sound late, picture stuck, words cut off).
5. Send the screenshots and notes. The numbers that matter: ready time, draw p95 (under 16 ms is smooth), long gaps, stalls and the voice file chosen.

Accept or reject this ADR.
