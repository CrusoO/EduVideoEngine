import { describe, expect, it } from "vitest";
import { STORY_PACKAGE_BUDGET_BYTES, VIEWPORT_TAG, buildManifest, checkPackage, injectPlayer, playerMarkup, rewriteForPackage, packageSha256, slimKatexCss, type PackageManifest } from "../index";

const bytes = (s: string): Uint8Array => Buffer.from(s, "utf8");
const PAGE = '<!doctype html><html><head><style>@font-face{src:url("file:///C:/x/fonts/inter-latin-400.woff2") format("woff2")}</style><link rel="stylesheet" href="file:///C:/x/node_modules/katex/dist/katex.min.css"></head><body><svg xmlns="http://www.w3.org/2000/svg"></svg><div id="frame"></div></body></html>';
const good = (): { manifest: PackageManifest; files: Map<string, Uint8Array> } => {
  const files = new Map<string, Uint8Array>([["index.html", bytes("<html><body>a story</body></html>")], ["voice.opus", bytes("opus")], ["voice.m4a", bytes("m4a-longer")], ["fonts/a.woff2", bytes("font")]]);
  const manifest = buildManifest(files, { contract: "0.7", locale: "en-IN", totalMs: 9000, voice: { id: "v", status: "development", credit: "c" } });
  return { manifest, files: new Map([...files, ["manifest.json", bytes("{}")]]) };
};
const codes = (m: PackageManifest, f: Map<string, Uint8Array>) => checkPackage(m, f).map((p) => p.code);

describe("the page of a package (ADR 0127)", () => {
  it("turns a file URL of a font or the KaTeX styles into a relative path and lists the files to copy", () => {
    const r = rewriteForPackage(PAGE);
    expect(r.html).toContain('url("fonts/inter-latin-400.woff2")');
    expect(r.html).toContain('href="katex/katex.min.css"');
    expect(r.html).not.toContain("file://");
    expect(r.assets).toEqual([{ from: expect.stringContaining("inter-latin-400.woff2"), to: "fonts/inter-latin-400.woff2" }, { from: expect.stringContaining("katex.min.css"), to: "katex/katex.min.css" }]);
  });
  it("names a file once however often the page names it", () => {
    expect(rewriteForPackage(PAGE.replace("</head>", '<style>@font-face{src:url("file:///C:/x/fonts/inter-latin-400.woff2")}</style></head>')).assets).toHaveLength(2);
  });
  it("refuses a file URL it cannot hold, and two files that would share a name", () => {
    expect(() => rewriteForPackage(PAGE.replace("inter-latin-400.woff2", "secret.txt"))).toThrow("the package cannot hold: secret.txt");
    expect(() => rewriteForPackage(PAGE.replace("</head>", '<style>@font-face{src:url("file:///C:/y/fonts/inter-latin-400.woff2")}</style></head>'))).toThrow("both be fonts/inter-latin-400.woff2");
  });
  it("leaves out the KaTeX styles of a story with no formula, and keeps them for one with a formula", () => {
    const none = rewriteForPackage(PAGE.replace("</body>", '<script>window.__STORY={"math":{},"x":1}</script></body>'));
    expect(none.html).not.toContain("katex");
    expect(none.assets.map((a) => a.to)).toEqual(["fonts/inter-latin-400.woff2"]);
    const some = rewriteForPackage(PAGE.replace("</body>", '<script>window.__STORY={"math":{"0:0":"<span>x</span>"}}</script></body>'));
    expect(some.assets.map((a) => a.to)).toContain("katex/katex.min.css");
  });
  it("cuts the KaTeX sheet to woff2 and lists those fonts, sorted and once", () => {
    const css = '@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main-Regular.woff2) format("woff2"),url(fonts/KaTeX_Main-Regular.woff) format("woff"),url(fonts/KaTeX_Main-Regular.ttf) format("truetype")}@font-face{font-family:KaTeX_AMS;src:url(fonts/KaTeX_AMS-Regular.woff2) format("woff2"),url(fonts/KaTeX_AMS-Regular.woff) format("woff")}.a{src:url(fonts/KaTeX_Main-Regular.woff2)}';
    const r = slimKatexCss(css);
    expect(r.fonts).toEqual(["KaTeX_AMS-Regular.woff2", "KaTeX_Main-Regular.woff2"]);
    expect(r.css).not.toMatch(/\.woff\)|\.ttf/);
    expect(r.css).toContain('url(fonts/KaTeX_Main-Regular.woff2) format("woff2")}');
  });
});

describe("the player in the page", () => {
  const SHELL = "var x=1;//</script>";
  it("puts styles, controls, the voice choice and the script before the end of the body, and escapes a closing script tag in the shell", () => {
    const out = injectPlayer(PAGE, SHELL, 'Voice: "a" <b> & c');
    expect(out.indexOf("<style>html,body{width:100%!important")).toBeGreaterThan(-1);
    expect(out.indexOf('id="sp-bar"')).toBeLessThan(out.lastIndexOf("</body>"));
    expect(out).toContain('window.__STORY_PLAYER={"audio":[{"src":"voice.opus","type":"audio/ogg; codecs=\\"opus\\""},{"src":"voice.m4a","type":"audio/mp4; codecs=\\"mp4a.40.2\\""}]}');
    expect(out).toContain("var x=1;//<\\/script>");
    expect(out.match(/<\/script>/g)!.length).toBe(2);
    expect(out).toContain("Voice: &quot;a&quot; &lt;b&gt; &amp; c");
  });
  it("tells a phone to lay the page out at the width of its screen: the viewport tag is the first thing in the head, once", () => {
    expect(VIEWPORT_TAG).toBe('<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1">');
    const out = injectPlayer(PAGE, SHELL, "c");
    expect(out.match(/name="viewport"/g)!.length).toBe(1);
    expect(out.indexOf("<head>" + VIEWPORT_TAG)).toBeGreaterThan(-1);
    expect(out.indexOf(VIEWPORT_TAG)).toBeLessThan(out.indexOf("</head>"));
  });
  it("refuses a page with no frame, no head or no end of body", () => {
    expect(() => injectPlayer("<head></head><body></body>", SHELL, "c")).toThrow("no frame");
    expect(() => injectPlayer('<head></head><div id="frame"></div>', SHELL, "c")).toThrow("no </body>");
    expect(() => injectPlayer('<div id="frame"></div></body>', SHELL, "c")).toThrow("no <head>");
  });
  it("names the controls for a screen reader", () => {
    const m = playerMarkup("c");
    for (const label of ['aria-label="Play"', 'aria-label="Position in the story"', 'aria-label="Story controls"']) expect(m).toContain(label);
  });
});

describe("the manifest and its check", () => {
  it("lists every file with its hash, size and role, sorted by path, and counts what a device downloads (the larger voice file only)", () => {
    const { manifest } = good();
    expect(manifest.files.map((f) => f.path)).toEqual(["fonts/a.woff2", "index.html", "voice.m4a", "voice.opus"]);
    expect(manifest.files.map((f) => f.role)).toEqual(["font", "page", "audio", "audio"]);
    expect(manifest.files[0]).toEqual({ path: "fonts/a.woff2", sha256: packageSha256("font"), bytes: 4, role: "font" });
    expect(manifest.downloadBytes).toBe(4 + 33 + 10);
    expect(manifest).toMatchObject({ kind: "story-package", packageVersion: 1, contract: "0.7", locale: "en-IN", totalMs: 9000, budgetBytes: STORY_PACKAGE_BUDGET_BYTES });
  });
  it("accepts a package whose files are the manifest's files", () => {
    const { manifest, files } = good();
    expect(checkPackage(manifest, files)).toEqual([]);
  });

  // one corrupted package for each way a package can be wrong; each must be refused for that reason alone
  it("rejects a file the manifest lists that is not there", () => {
    const { manifest, files } = good();
    files.delete("fonts/a.woff2");
    expect(codes(manifest, files)).toEqual(["file_missing"]);
  });
  it("rejects a file whose bytes changed (same size, other hash)", () => {
    const { manifest, files } = good();
    files.set("voice.opus", bytes("opuz"));
    expect(codes(manifest, files)).toEqual(["hash_mismatch"]);
  });
  it("rejects a file of another size", () => {
    const { manifest, files } = good();
    files.set("voice.opus", bytes("opus!"));
    expect(codes(manifest, files).sort()).toEqual(["hash_mismatch", "size_mismatch"]);
  });
  it("rejects a file the manifest does not list, but not manifest.json itself", () => {
    const { manifest, files } = good();
    files.set("extra.txt", bytes("x"));
    expect(checkPackage(manifest, files)).toEqual([{ code: "unlisted_file", path: "extra.txt", message: "extra.txt is in the package but not in the manifest" }]);
  });
  it("rejects a package with no index.html or no voice file", () => {
    const a = good();
    a.manifest.files = a.manifest.files.filter((f) => f.path !== "index.html");
    a.files.delete("index.html");
    expect(codes(a.manifest, a.files)).toEqual(["no_index"]);
    const b = good();
    b.manifest.files = b.manifest.files.filter((f) => f.role !== "audio");
    b.files.delete("voice.opus");
    b.files.delete("voice.m4a");
    expect(codes(b.manifest, b.files)).toEqual(["no_audio"]);
  });
  it("rejects a path that is not plain and relative, and a path listed twice", () => {
    for (const bad of ["/abs.txt", "../up.txt", "a\\b.txt", "C:/x.txt", "https://x/y.js"]) {
      const { manifest, files } = good();
      manifest.files.push({ path: bad, sha256: packageSha256("z"), bytes: 1, role: "data" });
      files.set(bad, bytes("z"));
      expect(codes(manifest, files), bad).toEqual(["bad_path"]);
    }
    const d = good();
    d.manifest.files.push({ ...d.manifest.files[0]! });
    expect(codes(d.manifest, d.files)).toEqual(["duplicate_path"]);
  });
  it("rejects a page that names a file on the build machine, or an address on the network, but not the SVG namespace", () => {
    for (const [html, code] of [
      ['<body><link href="file:///C:/x/a.css"></body>', "page_local_url"],
      ['<body><script src="https://cdn.example.com/a.js"></script></body>', "page_network"],
      ['<body><img src="http://tracker.example/p.gif"></body>', "page_network"],
    ] as const) {
      const files = new Map<string, Uint8Array>([["index.html", bytes(html)], ["voice.opus", bytes("o")]]);
      const manifest = buildManifest(files, { contract: "0.7", locale: "en-IN", totalMs: 1, voice: { id: "v", status: "d", credit: "c" } });
      expect(codes(manifest, files), html).toEqual([code]);
    }
    const ok = new Map<string, Uint8Array>([["index.html", bytes('<body><svg xmlns="http://www.w3.org/2000/svg"></svg></body>')], ["voice.opus", bytes("o")]]);
    expect(codes(buildManifest(ok, { contract: "0.7", locale: "en-IN", totalMs: 1, voice: { id: "v", status: "d", credit: "c" } }), ok)).toEqual([]);
  });
  it("rejects a package over its download budget", () => {
    const files = new Map<string, Uint8Array>([["index.html", bytes("x".repeat(100))], ["voice.opus", bytes("o")]]);
    const manifest = buildManifest(files, { contract: "0.7", locale: "en-IN", totalMs: 1, voice: { id: "v", status: "d", credit: "c" }, budgetBytes: 100 });
    expect(checkPackage(manifest, files)).toEqual([{ code: "over_budget", message: "a device would download 101 bytes; the budget is 100" }]);
  });
  it("does not change what it is given", () => {
    const { manifest, files } = good();
    const before = JSON.stringify(manifest);
    checkPackage(manifest, files);
    expect(JSON.stringify(manifest)).toBe(before);
  });
});

describe("exact words and edges of the package code", () => {
  const meta = { contract: "0.7", locale: "en-IN", totalMs: 1, voice: { id: "v", status: "d", credit: "c" } };
  const one = (html: string, extra: Array<[string, string]> = []) => {
    const files = new Map<string, Uint8Array>([["index.html", bytes(html)], ["voice.opus", bytes("o")], ...extra.map(([p, c]) => [p, bytes(c)] as [string, Uint8Array])]);
    return { files, manifest: buildManifest(files, meta) };
  };

  it("gives each file the role of its kind and sorts by path", () => {
    const { manifest } = one("<body></body>", [["katex/katex.min.css", "x"], ["data.json", "{}"], ["fonts/b.woff2", "b"], ["fonts/a.woff2", "a"], ["voice.m4a", "m"]]);
    expect(manifest.files.map((f) => `${f.path}:${f.role}`)).toEqual(["data.json:data", "fonts/a.woff2:font", "fonts/b.woff2:font", "index.html:page", "katex/katex.min.css:css", "voice.m4a:audio", "voice.opus:audio"]);
  });
  it("counts no audio file at all as no audio bytes, and one audio file by itself", () => {
    const files = new Map<string, Uint8Array>([["index.html", bytes("12345")]]);
    expect(buildManifest(files, meta).downloadBytes).toBe(5);
    files.set("voice.opus", bytes("123"));
    expect(buildManifest(files, meta).downloadBytes).toBe(8);
  });
  it("is over its budget only when the download is larger than the budget", () => {
    const files = new Map<string, Uint8Array>([["index.html", bytes("x".repeat(99))], ["voice.opus", bytes("o")]]);
    expect(checkPackage(buildManifest(files, { ...meta, budgetBytes: 100 }), files)).toEqual([]);
    expect(checkPackage(buildManifest(files, { ...meta, budgetBytes: 99 }), files).map((p) => p.code)).toEqual(["over_budget"]);
  });
  it("says exactly what is wrong, with the path", () => {
    const { manifest, files } = one("<body></body>");
    files.set("voice.opus", bytes("oo"));
    expect(checkPackage(manifest, files)).toEqual([
      { code: "size_mismatch", path: "voice.opus", message: "voice.opus is 2 bytes, the manifest says 1" },
      { code: "hash_mismatch", path: "voice.opus", message: "voice.opus does not match its hash in the manifest" },
    ]);
    const bad = one("<body></body>");
    bad.manifest.files.push({ path: "../x", sha256: packageSha256("z"), bytes: 1, role: "data" }, { ...bad.manifest.files[0]! });
    bad.files.set("../x", bytes("z"));
    expect(checkPackage(bad.manifest, bad.files)).toEqual([
      { code: "bad_path", path: "../x", message: "../x is not a plain relative path" },
      { code: "duplicate_path", path: "index.html", message: "index.html is listed twice" },
    ]);
    const none = one("<body></body>");
    none.manifest.files = [];
    expect(checkPackage(none.manifest, new Map())).toEqual([
      { code: "no_index", message: "the package has no index.html" },
      { code: "no_audio", message: "the package has no voice file" },
    ]);
  });
  it("refuses a path that starts with a scheme in any case, and one with a backslash, but not a plain folder path", () => {
    for (const bad of ["file:x", "FILE:/x", "c:x", "A:\\x", "x\\y"]) {
      const { manifest, files } = one("<body></body>");
      manifest.files.push({ path: bad, sha256: packageSha256("z"), bytes: 1, role: "data" });
      files.set(bad, bytes("z"));
      expect(checkPackage(manifest, files).map((p) => p.code), bad).toEqual(["bad_path"]);
    }
    const ok = one("<body></body>", [["a/b/c.txt", "z"], ["a.b-c_d.txt", "z"]]);
    expect(checkPackage(ok.manifest, ok.files)).toEqual([]);
  });
  it("says what local file or address a page names, each once, at most three, but not the SVG namespace in any case", () => {
    const local = one('<body><link href="file:///C:/x/a.css"></body>');
    expect(checkPackage(local.manifest, local.files)).toEqual([{ code: "page_local_url", path: "index.html", message: "the page names a file on the build machine" }]);
    const net = one('<body><a href="https://a.example/1"></a><a href="https://a.example/1"></a><a href="http://b.example/2"></a><a href="http://c.example/3"></a><a href="http://d.example/4"></a><svg xmlns="HTTP://WWW.W3.ORG/2000/svg"></svg></body>');
    expect(checkPackage(net.manifest, net.files)).toEqual([{ code: "page_network", path: "index.html", message: "the page names an address on the network: https://a.example/1, http://b.example/2, http://c.example/3" }]);
    const lookalike = one('<body><a href="https://www.w3.org.evil.example/x"></a></body>');
    expect(checkPackage(lookalike.manifest, lookalike.files).map((p) => p.code)).toEqual(["page_network"]);
  });
  it("puts the player before the last </body> only, leaving the rest of the page as it was", () => {
    const html = '<html><head></head><body><p>text</p><div id="frame"></div><!-- </body> --></body></html>';
    const out = injectPlayer(html, "S();", "c");
    const at = out.indexOf("<style>html,body{");
    expect(out.slice(0, at)).toBe("<html><head>" + VIEWPORT_TAG + '</head><body><p>text</p><div id="frame"></div><!-- </body> -->');
    expect(out.endsWith("</body></html>")).toBe(true);
    expect(out.indexOf("S();")).toBeGreaterThan(at);
    expect(injectPlayer('<head></head></body><div id="frame">', "S();", "c")).toContain('</body><div id="frame">'.slice(0, 7)); // an end of body at the very start is still found
    expect(() => injectPlayer('<head></head><div id="frame"></body>', "S();", "c")).not.toThrow();
  });
  it("cuts only the .woff and .ttf alternatives, in any quoting, and lists only fonts under fonts/", () => {
    const css = '@font-face{src:url("fonts/A.woff2") format("woff2"),url("fonts/A.woff") format("woff"),url( fonts/A.ttf) format("truetype")}@font-face{src:url(\'fonts/B.woff2\') format(\'woff2\')}@font-face{src:url(other/C.woff2) format("woff2")}';
    const r = slimKatexCss(css);
    expect(r.fonts).toEqual(["A.woff2", "B.woff2"]);
    expect(r.css).toBe('@font-face{src:url("fonts/A.woff2") format("woff2")}@font-face{src:url(\'fonts/B.woff2\') format(\'woff2\')}@font-face{src:url(other/C.woff2) format("woff2")}');
  });
  it("names the credit in the bar and keeps the other controls", () => {
    expect(playerMarkup("a")).toBe(
      '<div id="sp-caption" aria-hidden="true"><p id="sp-cap-text"></p><p id="sp-cap-credit">a</p></div><pre id="sp-measure" aria-hidden="true"></pre><div id="sp-bar" role="group" aria-label="Story controls"><button id="sp-play" type="button" aria-label="Play">Play</button><input id="sp-seek" type="range" min="0" max="1" value="0" step="1" aria-label="Position in the story"><span id="sp-time" aria-live="off">0:00</span><button id="sp-still" type="button" aria-pressed="false" aria-label="Still pictures" title="Still pictures: the picture changes only between sentences">Still</button><span id="sp-credit">a</span></div>',
    );
  });
  it("rewrites a file URL with spaces and keeps the name of the file", () => {
    const r = rewriteForPackage('<style>@font-face{src:url("file:///C:/my%20dir/fonts/inter-latin-400.woff2")}</style>');
    expect(r.html).toBe('<style>@font-face{src:url("fonts/inter-latin-400.woff2")}</style>');
    expect(r.assets[0]!.from.replace(/\\/g, "/")).toBe("C:/my dir/fonts/inter-latin-400.woff2");
  });
});
