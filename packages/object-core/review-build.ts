/**
 * Builds the reviewer page: one HTML file with the page script, three.js, the objects and their written facts all inside it, and no network.
 *   pnpm --dir packages/object-core exec vite-node review-build.ts      writes dist/object-core/object-review.html
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const pkg = import.meta.dirname;
const out = join(pkg, "..", "..", "dist", "object-core");
mkdirSync(out, { recursive: true });
const r = await build({ entryPoints: [join(pkg, "src", "review-page.ts")], bundle: true, write: false, format: "iife", platform: "browser", target: "es2020", minify: true, legalComments: "none", logLevel: "error" });
const js = r.outputFiles[0]!.text.replace(/<\/script/gi, "<\\/script");

const css = `
:root{--bg:#f6f4ee;--fg:#1d2430;--mut:#5b6573;--card:#fff;--line:#d8d4c8;--acc:#2a5db0;--ok:#1f7a45;--no:#b3261e;--un:#8a6d00}
@media(prefers-color-scheme:dark){:root{--bg:#161a20;--fg:#e8eaee;--mut:#9aa3b0;--card:#1f242c;--line:#323a46;--acc:#7aa7ec;--ok:#2f8f5a;--no:#c4453d;--un:#9a7d10}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,"Segoe UI",sans-serif;padding:16px}
main{max-width:1080px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}
@media(max-width:820px){main{grid-template-columns:minmax(0,1fr)}}
h1{font-size:1.35rem;margin:0 0 4px}
h2{font-size:1.05rem;margin:0 0 8px;text-transform:capitalize}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px}
canvas{width:100%;height:auto;aspect-ratio:4/3;background:radial-gradient(circle at 50% 40%,var(--card),var(--bg));border-radius:8px;touch-action:none;cursor:grab;display:block}
canvas:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.mut{color:var(--mut);font-size:.9rem}
ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.fact{border:1px solid var(--line);border-radius:10px;padding:10px}
.fact p{margin:0 0 8px}
.row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.row input{flex:1 1 160px;min-width:0}
input,select{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:7px 9px;width:100%}
button{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:7px 12px;cursor:pointer}
button.v.on{color:#fff}
button.v.on.right{background:var(--ok);border-color:var(--ok)}
button.v.on.wrong{background:var(--no);border-color:var(--no)}
button.v.on.unsure{background:var(--un);border-color:var(--un)}
button.main{background:var(--acc);color:#fff;border-color:var(--acc);font-weight:600}
label{display:block;font-size:.85rem;color:var(--mut);margin:8px 0 2px}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
@media(max-width:480px){.grid2{grid-template-columns:1fr}}`;

const body = `
<main>
<section class="card" aria-label="The object">
<h1>Check the facts about this object</h1>
<p class="mut">Turn it with the mouse, a finger or the arrow keys. Read each fact on the right and mark it Right if it is true of the real thing, Wrong if it is not, or Not sure. A fact you point at lights up its parts. Check against your own knowledge or your book. Nothing is sent anywhere: you save a small file and send it back to us.</p>
<label for="pick">Object</label><select id="pick"></select>
<canvas id="view" width="800" height="600" tabindex="0" role="img" aria-label="A 3D model you can turn with the arrow keys"></canvas>
<p class="mut">Facts version <code id="hash"></code>. If we change a fact, your file for it no longer counts, so we will ask again.</p>
</section>
<section class="card" aria-label="The facts">
<h2 id="title"></h2>
<ul id="facts"></ul>
<p class="mut" id="progress" aria-live="polite"></p>
<div class="grid2"><div><label for="name">Your name</label><input id="name" autocomplete="name"></div><div><label for="role">What you teach or study</label><input id="role" placeholder="e.g. Class 10 biology teacher"></div></div>
<label for="contact">Email or phone, only if you are happy to be asked a question (optional)</label><input id="contact" autocomplete="off">
<p><button id="save" class="main" type="button">Download my review</button></p>
<p id="msg" class="mut" role="status" aria-live="polite"></p>
</section>
</main>`;

const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Object fact review</title><style>${css}</style></head><body>${body}<script>${js}</script></body></html>`;
writeFileSync(join(out, "object-review.html"), html);
const three = (JSON.parse(readFileSync(join(pkg, "node_modules", "three", "package.json"), "utf8")) as { version: string }).version;
console.log(`object-review.html ${Math.round(statSync(join(out, "object-review.html")).size / 1024)} KB (three.js ${three}, MIT)`);
