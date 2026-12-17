/**
 * Checks the asset licence ledger against what the repository uses (ADR 0129): pnpm assets:check
 * Prints every problem and exits 1 if there is one. Entries nothing uses are listed as notes and do not fail. No network, nothing written.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkAssetLedger, staleEntries, type AssetLedger } from "../packages/pipeline";
import { gatherAssets } from "../packages/pipeline/rights/gather";

const root = resolve(__dirname, "..");
const ledger = JSON.parse(readFileSync(resolve(root, "config", "asset-licences.json"), "utf8")) as AssetLedger;
const found = gatherAssets(root);
const problems = checkAssetLedger(ledger, found);
for (const s of staleEntries(ledger, found)) console.log(`  note: the ledger lists ${s}, which nothing uses`);
if (problems.length === 0) {
  console.log(`assets:check ok: ${found.packages.length} package(s), ${found.fonts.length} font file(s), ${found.models.length} model file(s), ${found.meshes.length} mesh file(s), all in the ledger`);
} else {
  for (const p of problems) console.error(`  ${p.code}: ${p.message}`);
  process.exit(1);
}
