/**
 * The asset licence ledger (ADR 0129). ADR 0078 covers the licence of the text of a content record; this covers everything else a build or an output depends on: the packages the code
 * uses, the fonts that are drawn, the model files that speak, and any 3D mesh. The ledger is `config/asset-licences.json`; a person adds a line to it when something new is brought in.
 * `checkAssetLedger` is pure: it compares what the ledger says with what was found (scripts/assets-check.ts and `gatherAssets` find it) and lists every difference.
 */

export type AssetRole = "ships" | "tool";
export type AssetLedger = {
  /** licences a package that goes into an output (`ships`) may carry */
  shipsLicences: string[];
  /** licences a package used only to build or test (`tool`) may carry, beyond the `ships` ones; an output is not the tool, but a person must have looked (ADR 0117 for the GPL chain) */
  toolLicences: string[];
  /** licences a font may carry */
  fontLicences: string[];
  packages: Record<string, { licence: string; role: AssetRole; note?: string }>;
  fonts: Record<string, { licence: string; source: string }>;
  /** model files by path under tools/, each with the licence statement and where it was read */
  models: Record<string, { licence: string; source: string }>;
  /** 3D mesh files by path; the objects of the library are built by code, so this is empty until a mesh is brought in */
  meshes: Record<string, { licence: string; source: string }>;
};
/** What was found: the direct dependencies with the licence each one declares, the font, model and mesh files present. */
export type FoundAssets = { packages: Array<{ name: string; licence: string }>; fonts: string[]; models: string[]; meshes: string[] };
export type AssetProblem = {
  code: "unlisted_package" | "package_licence_changed" | "package_licence_not_allowed" | "unlisted_font" | "font_licence_not_allowed" | "unlisted_model" | "model_unlicensed" | "unlisted_mesh" | "mesh_unlicensed" | "ledger_incomplete";
  name: string;
  message: string;
};

const SPDX_SPLIT = /\s+(?:OR|AND)\s+|[()]/g;
/** The licence names in an SPDX expression: "(MIT OR CC0-1.0)" gives MIT and CC0-1.0. An expression passes when any one of its names is allowed (an OR); "AND" is read the same way, which is lenient: see the ADR. */
export const licenceNames = (expr: string): string[] => expr.split(SPDX_SPLIT).map((s) => s.trim()).filter(Boolean);
const allowedBy = (expr: string, allowed: readonly string[]): boolean => licenceNames(expr).some((n) => allowed.includes(n));

/** Every difference between the ledger and what was found. An empty list means the ledger covers the build. */
export function checkAssetLedger(ledger: AssetLedger, found: FoundAssets): AssetProblem[] {
  const out: AssetProblem[] = [];
  const add = (code: AssetProblem["code"], name: string, message: string): void => void out.push({ code, name, message });

  for (const p of [...found.packages].sort((a, b) => a.name.localeCompare(b.name))) {
    const e = ledger.packages[p.name];
    if (!e) {
      add("unlisted_package", p.name, `the package ${p.name} (${p.licence}) is not in the ledger`);
      continue;
    }
    if (e.licence !== p.licence) add("package_licence_changed", p.name, `the package ${p.name} now declares ${p.licence}; the ledger says ${e.licence}`);
    const allowed = e.role === "ships" ? ledger.shipsLicences : [...ledger.shipsLicences, ...ledger.toolLicences];
    if (!allowedBy(e.licence, allowed)) add("package_licence_not_allowed", p.name, `the package ${p.name} is ${e.licence}, which a ${e.role === "ships" ? "package that ships" : "build tool"} may not be`);
  }
  for (const f of [...found.fonts].sort()) {
    const e = ledger.fonts[f];
    if (!e) add("unlisted_font", f, `the font file ${f} is not in the ledger`);
    else if (!allowedBy(e.licence, ledger.fontLicences)) add("font_licence_not_allowed", f, `the font ${f} is ${e.licence}, which is not an allowed font licence`);
  }
  for (const m of [...found.models].sort()) {
    const e = ledger.models[m];
    if (!e) add("unlisted_model", m, `the model file ${m} is not in the ledger`);
    else if (e.licence.trim() === "" || e.source.trim() === "") add("model_unlicensed", m, `the model file ${m} has no licence statement or no source`);
  }
  for (const m of [...found.meshes].sort()) {
    const e = ledger.meshes[m];
    if (!e) add("unlisted_mesh", m, `the mesh file ${m} is not in the ledger`);
    else if (e.licence.trim() === "" || e.source.trim() === "") add("mesh_unlicensed", m, `the mesh file ${m} has no licence statement or no source`);
  }
  // a ledger that lists nothing of a kind it was not asked about is fine; one with no allowed licences at all cannot judge anything
  if (ledger.shipsLicences.length === 0 || ledger.fontLicences.length === 0) add("ledger_incomplete", "ledger", "the ledger lists no allowed licence for packages that ship or for fonts");
  return out;
}

/** Entries in the ledger that nothing found uses: not an error (a model may be absent on a machine that does not build voices), but a person may want to tidy them. */
export function staleEntries(ledger: AssetLedger, found: FoundAssets): string[] {
  const names = new Set(found.packages.map((p) => p.name));
  return [
    ...Object.keys(ledger.packages).filter((n) => !names.has(n)).map((n) => `package ${n}`),
    ...Object.keys(ledger.fonts).filter((n) => !found.fonts.includes(n)).map((n) => `font ${n}`),
  ].sort();
}
