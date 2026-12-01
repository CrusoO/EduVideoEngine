/**
 * Adds up a folder of review files against the facts as they are now.
 *   pnpm --dir packages/object-core exec vite-node review-merge.ts -- <folder of review-*.json> [--out tiers.json]
 * Prints one line per object with its tier, who reviewed it, and any disputed facts. A file that cannot be read is named and skipped, never
 * half-counted. The tiers are only as good as the people behind the files: "community-reviewed" means two different reviewers marked every
 * fact Right against the current facts, nothing more.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STRUCTURE, mergeReviews, parseReview, type ReviewFile } from "./src";

const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outFile = outIdx >= 0 ? args[outIdx + 1] : undefined;
const dir = args.find((a, i) => !a.startsWith("--") && (outIdx < 0 || i !== outIdx + 1));
if (!dir) {
  console.error("usage: review-merge.ts <folder of review files> [--out tiers.json]");
  process.exit(2);
}
const files: ReviewFile[] = [];
let skipped = 0;
for (const name of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(dir, name), "utf8"));
  } catch {
    console.warn(`skipped ${name}: not JSON`);
    skipped++;
    continue;
  }
  const r = parseReview(raw);
  if (r.ok) files.push(r.review);
  else {
    console.warn(`skipped ${name}: ${r.reason}`);
    skipped++;
  }
}
const results = mergeReviews(files, STRUCTURE);
for (const r of results) {
  const who = r.reviewers.map((x) => `${x.name} (${x.right}/${x.right + x.wrong + x.unsure + x.missing} right)`).join(", ") || "-";
  console.log(`${r.tier.padEnd(19)} ${r.objectId.padEnd(18)} ${who}`);
  for (const d of r.disputes) console.log(`    disputed #${d.n}: ${d.fact} (${d.by}${d.note ? `: ${d.note}` : ""})`);
  for (const i of r.ignored) console.log(`    not counted: ${i.by}, ${i.reason}`);
}
console.log(`${files.length} review file(s) read, ${skipped} skipped.`);
if (outFile) {
  writeFileSync(outFile, JSON.stringify(Object.fromEntries(results.map((r) => [r.objectId, r.tier])), null, 2) + "\n");
  console.log(`tiers written to ${outFile}`);
}
