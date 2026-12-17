import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkAssetLedger, licenceNames, staleEntries, type AssetLedger, type FoundAssets } from "../index";
import { gatherAssets } from "../rights/gather";

const ledger = (): AssetLedger => ({
  shipsLicences: ["MIT", "ISC"],
  toolLicences: ["GPL-3.0-or-later"],
  fontLicences: ["OFL-1.1"],
  packages: { katex: { licence: "MIT", role: "ships" }, ffmpeg: { licence: "GPL-3.0-or-later", role: "tool" }, vite: { licence: "MIT", role: "tool" } },
  fonts: { "a.woff2": { licence: "OFL-1.1", source: "s" } },
  models: { "m/x.onnx": { licence: "Apache-2.0", source: "registry" } },
  meshes: { "h.glb": { licence: "CC0-1.0", source: "s" } },
});
const found = (): FoundAssets => ({ packages: [{ name: "katex", licence: "MIT" }, { name: "ffmpeg", licence: "GPL-3.0-or-later" }, { name: "vite", licence: "MIT" }], fonts: ["a.woff2"], models: ["m/x.onnx"], meshes: ["h.glb"] });

describe("the asset licence ledger (ADR 0129)", () => {
  it("passes when everything found is listed with an allowed licence", () => {
    expect(checkAssetLedger(ledger(), found())).toEqual([]);
  });

  // one corrupted world for each way the ledger can fail; each must be refused for that reason alone
  it("rejects a package that is not listed", () => {
    const f = found();
    f.packages.push({ name: "left-pad", licence: "MIT" });
    expect(checkAssetLedger(ledger(), f)).toStrictEqual([{ code: "unlisted_package", name: "left-pad", message: "the package left-pad (MIT) is not in the ledger" }]);
  });
  it("rejects a package whose declared licence changed since it was listed", () => {
    const f = found();
    f.packages[0]!.licence = "GPL-3.0-only";
    expect(checkAssetLedger(ledger(), f)).toStrictEqual([{ code: "package_licence_changed", name: "katex", message: "the package katex now declares GPL-3.0-only; the ledger says MIT" }]);
  });
  it("rejects a copyleft package that ships, but lets a build tool carry it", () => {
    const l = ledger();
    l.packages.ffmpeg!.role = "ships";
    expect(checkAssetLedger(l, found())).toStrictEqual([{ code: "package_licence_not_allowed", name: "ffmpeg", message: "the package ffmpeg is GPL-3.0-or-later, which a package that ships may not be" }]);
    const t = ledger();
    t.packages.vite!.licence = "Apache-2.0";
    const f = found();
    f.packages[2]!.licence = "Apache-2.0";
    expect(checkAssetLedger(t, f)).toStrictEqual([{ code: "package_licence_not_allowed", name: "vite", message: "the package vite is Apache-2.0, which a build tool may not be" }]);
  });
  it("rejects a font that is not listed, or one with a licence that is not a font licence", () => {
    const f = found();
    f.fonts.push("b.woff2");
    expect(checkAssetLedger(ledger(), f)).toStrictEqual([{ code: "unlisted_font", name: "b.woff2", message: "the font file b.woff2 is not in the ledger" }]);
    const l = ledger();
    l.fonts["a.woff2"]!.licence = "proprietary";
    expect(checkAssetLedger(l, found())).toStrictEqual([{ code: "font_licence_not_allowed", name: "a.woff2", message: "the font a.woff2 is proprietary, which is not an allowed font licence" }]);
  });
  it("rejects a model file that is not listed, or listed with no licence statement or no source", () => {
    const f = found();
    f.models.push("m/y.onnx");
    expect(checkAssetLedger(ledger(), f)).toStrictEqual([{ code: "unlisted_model", name: "m/y.onnx", message: "the model file m/y.onnx is not in the ledger" }]);
    for (const [k, v] of [["licence", ""], ["licence", "  "], ["source", ""]] as const) {
      const l = ledger();
      l.models["m/x.onnx"]![k] = v;
      expect(checkAssetLedger(l, found()).map((p) => p.code), `${k}=${JSON.stringify(v)}`).toEqual(["model_unlicensed"]);
    }
  });
  it("rejects a mesh that is not listed, or listed with no licence statement or no source", () => {
    const f = found();
    f.meshes.push("heart.glb");
    expect(checkAssetLedger(ledger(), f)).toStrictEqual([{ code: "unlisted_mesh", name: "heart.glb", message: "the mesh file heart.glb is not in the ledger" }]);
    for (const [k, v] of [["licence", ""], ["source", " "]] as const) {
      const l = ledger();
      l.meshes["h.glb"]![k] = v;
      expect(checkAssetLedger(l, found()).map((p) => p.code)).toEqual(["mesh_unlicensed"]);
    }
  });
  it("rejects a ledger that allows no licence at all", () => {
    for (const k of ["shipsLicences", "fontLicences"] as const) {
      const l = ledger();
      l[k] = [];
      expect(checkAssetLedger(l, found()).map((p) => p.code)).toContain("ledger_incomplete");
    }
    expect(checkAssetLedger(ledger(), found()).map((p) => p.code)).not.toContain("ledger_incomplete");
  });
  it("reads an SPDX expression by its names, and accepts it when one name is allowed", () => {
    expect(licenceNames("(MIT OR CC0-1.0)")).toEqual(["MIT", "CC0-1.0"]);
    expect(licenceNames("MIT")).toEqual(["MIT"]);
    expect(licenceNames("Apache-2.0 AND MIT")).toEqual(["Apache-2.0", "MIT"]);
    const l = ledger();
    l.packages.vite!.licence = "(GPL-2.0 OR MIT)";
    const f = found();
    f.packages[2]!.licence = "(GPL-2.0 OR MIT)";
    expect(checkAssetLedger(l, f)).toEqual([]);
    l.packages.vite!.licence = "(GPL-2.0 OR LGPL-2.1)";
    f.packages[2]!.licence = "(GPL-2.0 OR LGPL-2.1)";
    expect(checkAssetLedger(l, f).map((p) => p.code)).toEqual(["package_licence_not_allowed"]);
  });
  it("lists problems in a steady order and does not change what it is given", () => {
    const f = found();
    f.packages.push({ name: "zzz", licence: "MIT" }, { name: "aaa", licence: "MIT" });
    f.fonts.push("z.woff2", "b.woff2");
    const before = JSON.stringify([ledger(), f]);
    const r = checkAssetLedger(ledger(), f);
    expect(r.map((p) => p.name)).toEqual(["aaa", "zzz", "b.woff2", "z.woff2"]);
    expect(JSON.stringify([ledger(), f])).toBe(before);
  });
  it("names entries nothing uses, without failing", () => {
    const f = found();
    f.packages = f.packages.slice(1);
    f.fonts = [];
    expect(staleEntries(ledger(), f)).toEqual(["font a.woff2", "package katex"]);
    expect(staleEntries(ledger(), found())).toEqual([]);
  });
});

describe("the real repository against config/asset-licences.json", () => {
  const root = resolve(__dirname, "../../..");
  const real = JSON.parse(readFileSync(resolve(root, "config", "asset-licences.json"), "utf8")) as AssetLedger;
  it("is covered: every package, font, model and mesh found is listed (this fails the suite when something new is brought in)", () => {
    expect(checkAssetLedger(real, gatherAssets(root))).toEqual([]);
  });
  it("keeps the GPL ffmpeg package a build tool, and holds no mesh", () => {
    expect(real.packages["ffmpeg-static"]).toMatchObject({ licence: "GPL-3.0-or-later", role: "tool" });
    expect(real.meshes).toEqual({});
  });
  it("finds the fonts and the voice models the engine really has", () => {
    const f = gatherAssets(root);
    expect(f.fonts).toContain("inter-latin-400.woff2");
    expect(f.fonts).toContain("atkinson-hyperlegible-latin-700.woff2");
    expect(f.models).toContain("kokoro/kokoro-v1.0.fp16.onnx");
    expect(f.packages.map((p) => p.name)).toContain("katex");
    expect(f.meshes).toEqual([]);
  });
});
