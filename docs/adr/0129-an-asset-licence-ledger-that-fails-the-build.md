# ADR 0129: An asset licence ledger: the suite fails on any package, font, model or mesh nobody has listed

Status: Accepted by owner decision, 2026-12-17 ("yes do it", after reading the stop report). Proposed the same day (written by an agent session on branch `feat/engine-asset-ledger`, stacked on `feat/engine-programs`). Extends ADR 0078 (rights ledger for the text of content records) and ADR 0117 (the GPL chain of the voices). Touches no item of section 15 of the architecture and no contract.

## Context
ADR 0078 records the licence of every content source. Nothing recorded the licence of the other things a build and an output depend on: the npm packages, the fonts that are drawn, the model files that speak, and any 3D mesh. The research plan (E-8) asked for the ledger to cover assets, so that something new cannot come in without a person having looked at its licence, and so that a package that ships cannot quietly turn copyleft. Today one package is GPL (`ffmpeg-static`, a build tool whose output is shipped, not the program).

## Decision
1. **A ledger file, `config/asset-licences.json`**, with the allowed licences for packages that ship, for build tools, and for fonts; an entry for each direct npm dependency (licence, and role `ships` or `tool`); each font file (licence, source); each model file (the licence statement and where it was read); each mesh file (none today: the object library is built by code, ADR 0122).
2. **A pure check** (`packages/pipeline/rights/assets.ts`, `checkAssetLedger`) against what was found (`rights/gather.ts` reads the package.json files and the installed copies, the font folders of the packages, model files under `tools/` and in the voice registry, and any mesh file in the tree). It refuses: a package, font, model or mesh not listed; a package whose installed copy now declares another licence than the ledger says; a package licence outside the list for its role (a package that ships may be permissive only; a tool may also be GPL or CC-BY, because an output is not the tool); a font outside the font licences; a model or mesh listed with no licence statement or no source; a ledger that allows no licence at all. An SPDX expression passes when one of its names is allowed. Entries that nothing uses are noted, not failed (a machine that builds no voices has no model files).
3. **It fails the build** in two places: `pnpm assets:check` (exit 1 with the problems) and `asset-ledger.test.ts`, which runs the check on the real repository inside the normal suite, so a new dependency without a ledger line turns the suite red.

## Limits, stated plainly
- **Direct dependencies only.** Transitive packages (about 280 in the lockfile, of which one more is not permissive: `caniuse-lite` CC-BY-4.0, a dev-only data file) are not covered. A later step could add the lockfile.
- **The licence is what a package declares**, not what a lawyer read. The roles and notes are engineer-written; none of it is counsel's opinion. The model entries copy the statements of `config/voices.json`, which says "not cleared by the owner" and `unstated` where nothing was found. Listing a model does not clear it.
- **The `AND` of an SPDX expression is read like `OR`** (lenient: one allowed name is enough). None of today's packages uses `AND`.
- **Python packages are not covered** (`services/verifier` needs `sympy` and `fastapi`; the verifier runs on a machine we run).
- **Model files are found only where they are** (`tools/`, ignored by git): a model dropped elsewhere is not seen. A mesh is found by extension (`glb gltf obj fbx stl ply dae usdz 3ds blend`).
- Fonts bundled by YourTutor are YourTutor's concern.

## Consequences
- Tests: `asset-ledger.test.ts` (a passing world; one corrupted world for each refusal; SPDX reading; order and purity; the stale notes; the real repository). `rights/assets.ts` is added to `stryker.config.json`; mutation score 91.27 on 126 mutants (the survivors are copies for sorting and message variants), run on its own test file because the full-suite dry run times out on this machine.
- Bringing in a package, font, model or mesh now takes one line in `config/asset-licences.json`, which a person reads in review.
- `pnpm assets:check` was run on the repository: 19 packages, 8 font files, 5 model files, 0 meshes, all listed.

## For the owner
Accept or reject this ADR; say whether transitive packages should be covered next; say who reads each new licence (the ledger says only that someone did); the GPL status of `ffmpeg-static` stays a question for counsel (ADR 0117).
