import { createHash } from "node:crypto";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { embedJson } from "./story-page";

/**
 * The story package (ADR 0127): one folder of static files that plays a story on a device with no server and no browser service on our side. It holds the page that draws
 * the story (the same page the video render opens), the player shell (scripts/story-player.js), one mixed voice track in two formats, the fonts the page names, and a manifest
 * that lists every file with its hash and size. Everything here is pure: no file is read or written (scripts/story-package.ts does that).
 */

export const STORY_PACKAGE_VERSION = 1;
/** Bytes a device downloads to play a story of up to a minute (the page with its fonts and one voice file). A measurement decides whether this is right; see ADR 0127. */
export const STORY_PACKAGE_BUDGET_BYTES = 700_000;
/** The two voice files, in the order the browser is asked: Ogg Opus where it plays, AAC in MP4 for the browsers that do not play Ogg (older Safari). */
export const VOICE_FILES = [
  { src: "voice.opus", type: 'audio/ogg; codecs="opus"' },
  { src: "voice.m4a", type: 'audio/mp4; codecs="mp4a.40.2"' },
] as const;

export type PackageRole = "page" | "audio" | "font" | "css" | "data";
export type PackageFile = { path: string; sha256: string; bytes: number; role: PackageRole };
export type PackageManifest = {
  kind: "story-package";
  packageVersion: number;
  /** the engine contract the package was built for */
  contract: string;
  locale: string;
  totalMs: number;
  /** what the voice is, said on screen: a synthetic voice must be named as one */
  voice: { id: string; status: string; credit: string };
  files: PackageFile[];
  /** the bytes a device downloads: every file except the voice file it does not play (the larger of the two is counted) */
  downloadBytes: number;
  budgetBytes: number;
};
export type PackageProblem = { code: "no_index" | "no_audio" | "file_missing" | "hash_mismatch" | "size_mismatch" | "unlisted_file" | "page_local_url" | "page_network" | "over_budget" | "duplicate_path" | "bad_path"; path?: string; message: string };

export const packageSha256 = (b: Uint8Array | string): string => createHash("sha256").update(b).digest("hex");

/** The files a page names by file URL (the fonts, the KaTeX styles) become files of the package, at a relative path. A file URL for anything else is an error: it would not exist on a device. */
export function rewriteForPackage(source: string): { html: string; assets: Array<{ from: string; to: string }> } {
  const assets = new Map<string, string>();
  // a story with no typeset formula needs no KaTeX styles or fonts: the page names them always, the package leaves them out (about 270 KB)
  const html = /"math":\{\}/.test(source) ? source.replace(/<link rel="stylesheet" href="file:\/\/\/[^"]*katex\.min\.css">/, "") : source;
  const out = html.replace(/file:\/\/\/[^"')\s]+/g, (url) => {
    const from = fileURLToPath(decodeURI(url));
    const name = basename(from);
    const to = name === "katex.min.css" ? "katex/katex.min.css" : name.endsWith(".woff2") ? `fonts/${name}` : "";
    if (!to) throw new Error(`the page names a local file the package cannot hold: ${name}`);
    const taken = [...assets].find(([f, t]) => t === to && f !== from);
    if (taken) throw new Error(`two different files would both be ${to}`);
    assets.set(from, to);
    return to;
  });
  return { html: out, assets: [...assets].map(([from, to]) => ({ from, to })) };
}

/**
 * The KaTeX style sheet, cut down for a device: each font is named with its woff2 file only (every browser the player supports plays woff2), so the package holds no .woff and no .ttf.
 * `fonts` is the list of woff2 files the sheet names, to be copied beside it.
 */
export function slimKatexCss(css: string): { css: string; fonts: string[] } {
  const slim = css.replace(/,url\(["']?[^)]*\.(?:woff|ttf)["']?\)\s*format\(["'][^"']*["']\)/g, "");
  const fonts = [...new Set([...slim.matchAll(/url\((?:["']?)fonts\/([^)"']+\.woff2)(?:["']?)\)/g)].map((m) => m[1]!))].sort();
  return { css: slim, fonts };
}

/** The player's controls, as the markup that goes into the page: a bar under the frame, with the credit line for the voice. */
export function playerMarkup(credit: string): string {
  const esc = credit.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `<div id="sp-caption" aria-hidden="true"><p id="sp-cap-text"></p><p id="sp-cap-credit">${esc}</p></div><pre id="sp-measure" aria-hidden="true"></pre><div id="sp-bar" role="group" aria-label="Story controls"><button id="sp-play" type="button" aria-label="Play">Play</button><input id="sp-seek" type="range" min="0" max="1" value="0" step="1" aria-label="Position in the story"><span id="sp-time" aria-live="off">0:00</span><button id="sp-still" type="button" aria-pressed="false" aria-label="Still pictures" title="Still pictures: the picture changes only between sentences">Still</button><span id="sp-credit">${esc}</span></div>`;
}

const PLAYER_CSS = `html,body{width:100%!important;height:100%!important;overflow:hidden!important;background:#10131a!important}
#frame{position:absolute!important;left:0;top:0;transform-origin:0 0}
#sp-bar{position:fixed;left:0;right:0;bottom:0;height:56px;display:flex;align-items:center;gap:12px;padding:0 12px;background:#10131a;color:#f1f4f9;font:14px system-ui,sans-serif;z-index:100000}
#sp-play{min-width:72px;min-height:44px;border:0;border-radius:8px;background:#4cc0ff;color:#10131a;font:600 15px system-ui,sans-serif;cursor:pointer}
#sp-play:focus-visible,#sp-seek:focus-visible,#sp-still:focus-visible{outline:3px solid #ffd43b;outline-offset:2px}
#sp-still{min-width:56px;min-height:44px;border:1px solid #4cc0ff;border-radius:8px;background:transparent;color:#f1f4f9;font:600 14px system-ui,sans-serif;cursor:pointer}
#sp-still[aria-pressed="true"]{background:#4cc0ff;color:#10131a}
#sp-caption{display:none;position:fixed;left:0;right:0;top:0;bottom:56px;overflow:auto;padding:20px 18px;background:#10131a;color:#f1f4f9;font:600 22px/1.45 system-ui,sans-serif;z-index:99999}
#sp-cap-text{margin:0}
#sp-cap-credit{margin:16px 0 0;font:12px system-ui,sans-serif;color:#8d97a8}
@media (max-width:560px){#sp-bar{gap:8px;padding:0 8px}#sp-credit{display:none}#sp-time{min-width:0}#sp-play{min-width:64px}}
#sp-measure{display:none;position:fixed;left:8px;top:8px;margin:0;padding:8px 10px;max-width:calc(100% - 16px);white-space:pre-wrap;background:rgba(0,0,0,.78);color:#9cf59c;font:12px/1.4 ui-monospace,monospace;z-index:100001;pointer-events:none}
@media (orientation:portrait){#sp-measure{top:auto;bottom:64px}}
#sp-seek{flex:1;min-height:44px}
#sp-time{min-width:84px;text-align:right;font-variant-numeric:tabular-nums}
#sp-credit{max-width:30%;font-size:12px;color:#8d97a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;

export const VIEWPORT_TAG = '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1">';

/** Puts the player into a page that draws a story: its styles, its controls, the voice choice, and the script. The page must end with </body> and hold the frame. */
export function injectPlayer(source: string, shell: string, credit: string): string {
  if (!source.includes('id="frame"')) throw new Error("the page has no frame to play");
  // without this tag a phone lays the page out about 980 px wide and shrinks it; and without minimum-scale=1 it zooms out to fit the 1920 px frame before the player has scaled it, so the controls end up far below the picture (found in the first phone-profile browser test)
  if (!source.includes("<head>")) throw new Error("the page has no <head> to put the viewport tag in");
  const html = source.replace("<head>", `<head>${VIEWPORT_TAG}`);
  const end = html.lastIndexOf("</body>");
  if (end < 0) throw new Error("the page has no </body> to put the player before");
  const cfg = `<script>window.__STORY_PLAYER=${embedJson({ audio: VOICE_FILES.map((f) => ({ src: f.src, type: f.type })) })};</script>`;
  const script = `<script>${shell.replace(/<\/script/gi, "<\\/script")}</script>`;
  return `${html.slice(0, end)}<style>${PLAYER_CSS}</style>${playerMarkup(credit)}${cfg}${script}${html.slice(end)}`;
}

const roleOf = (path: string): PackageRole => (path.endsWith(".html") ? "page" : path.endsWith(".opus") || path.endsWith(".m4a") ? "audio" : path.endsWith(".woff2") ? "font" : path.endsWith(".css") ? "css" : "data");

/** The manifest of a package: every file with its hash and size, in path order, and what a device downloads. */
export function buildManifest(files: ReadonlyMap<string, Uint8Array>, meta: { contract: string; locale: string; totalMs: number; voice: { id: string; status: string; credit: string }; budgetBytes?: number }): PackageManifest {
  const list: PackageFile[] = [...files].map(([path, b]) => ({ path, sha256: packageSha256(b), bytes: b.byteLength, role: roleOf(path) })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const audio = list.filter((f) => f.role === "audio").map((f) => f.bytes);
  const download = list.filter((f) => f.role !== "audio").reduce((n, f) => n + f.bytes, 0) + (audio.length ? Math.max(...audio) : 0);
  return { kind: "story-package", packageVersion: STORY_PACKAGE_VERSION, contract: meta.contract, locale: meta.locale, totalMs: meta.totalMs, voice: meta.voice, files: list, downloadBytes: download, budgetBytes: meta.budgetBytes ?? STORY_PACKAGE_BUDGET_BYTES };
}

/** Every way a package can be wrong, found by looking at its files alone. The manifest itself is `manifest.json` and is not listed in its own list. */
export function checkPackage(manifest: PackageManifest, files: ReadonlyMap<string, Uint8Array>): PackageProblem[] {
  const problems: PackageProblem[] = [];
  const seen = new Set<string>();
  for (const f of manifest.files) {
    if (f.path.startsWith("/") || f.path.includes("..") || f.path.includes("\\") || /^[a-z]+:/i.test(f.path)) problems.push({ code: "bad_path", path: f.path, message: `${f.path} is not a plain relative path` });
    if (seen.has(f.path)) problems.push({ code: "duplicate_path", path: f.path, message: `${f.path} is listed twice` });
    seen.add(f.path);
    const b = files.get(f.path);
    if (!b) problems.push({ code: "file_missing", path: f.path, message: `${f.path} is listed in the manifest but is not in the package` });
    else {
      if (b.byteLength !== f.bytes) problems.push({ code: "size_mismatch", path: f.path, message: `${f.path} is ${b.byteLength} bytes, the manifest says ${f.bytes}` });
      if (packageSha256(b) !== f.sha256) problems.push({ code: "hash_mismatch", path: f.path, message: `${f.path} does not match its hash in the manifest` });
    }
  }
  for (const path of files.keys()) if (path !== "manifest.json" && !seen.has(path)) problems.push({ code: "unlisted_file", path, message: `${path} is in the package but not in the manifest` });
  if (!seen.has("index.html")) problems.push({ code: "no_index", message: "the package has no index.html" });
  if (!manifest.files.some((f) => f.role === "audio")) problems.push({ code: "no_audio", message: "the package has no voice file" });
  const page = files.get("index.html");
  if (page) {
    const text = Buffer.from(page).toString("utf8");
    if (/file:\/\//i.test(text)) problems.push({ code: "page_local_url", path: "index.html", message: "the page names a file on the build machine" });
    // the SVG namespace is a name, not a request; anything else that starts with http would be fetched after load
    const net = [...text.matchAll(/https?:\/\/[^\s"'<>)]+/gi)].map((m) => m[0]).filter((u) => !/^https?:\/\/www\.w3\.org\//i.test(u));
    if (net.length > 0) problems.push({ code: "page_network", path: "index.html", message: `the page names an address on the network: ${[...new Set(net)].slice(0, 3).join(", ")}` });
  }
  if (manifest.downloadBytes > manifest.budgetBytes) problems.push({ code: "over_budget", message: `a device would download ${manifest.downloadBytes} bytes; the budget is ${manifest.budgetBytes}` });
  return problems;
}
