import { describe, expect, it } from "vitest";
import { contentTypeOf, parseRange, respond, servedPath } from "../job/story-serve";

// ADR 0132: the answers of the LAN test server. Built inside each test, never at collect time.
const files = (): Map<string, Uint8Array> =>
  new Map<string, Uint8Array>([
    ["index.html", Buffer.from("<html>page</html>")],
    ["manifest.json", Buffer.from("{}")],
    ["voice.opus", Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])],
    ["voice.m4a", Uint8Array.from([9, 8, 7])],
    ["fonts/inter latin.woff2", Uint8Array.from([1])],
  ]);
const text = (b: Uint8Array): string => Buffer.from(b).toString("utf8");

describe("contentTypeOf", () => {
  it("names each kind of file a package holds", () => {
    expect(contentTypeOf("index.html")).toBe("text/html; charset=utf-8");
    expect(contentTypeOf("katex/katex.min.css")).toBe("text/css; charset=utf-8");
    expect(contentTypeOf("a.js")).toBe("text/javascript; charset=utf-8");
    expect(contentTypeOf("manifest.json")).toBe("application/json; charset=utf-8");
    expect(contentTypeOf("fonts/a.woff2")).toBe("font/woff2");
    expect(contentTypeOf("voice.opus")).toBe("audio/ogg");
    expect(contentTypeOf("voice.m4a")).toBe("audio/mp4");
  });
  it("reads the extension after the last dot, in any case, and sends anything else as bytes", () => {
    expect(contentTypeOf("VOICE.OPUS")).toBe("audio/ogg");
    expect(contentTypeOf("a.html.bin")).toBe("application/octet-stream");
    expect(contentTypeOf("README")).toBe("application/octet-stream");
    expect(contentTypeOf("x.woff")).toBe("application/octet-stream");
  });
});

describe("servedPath", () => {
  it("serves / as index.html and a listed file by its path, without the query or fragment", () => {
    const listed = new Set(files().keys());
    expect(servedPath("/", listed)).toBe("index.html");
    expect(servedPath("/?measure=1&motion=still", listed)).toBe("index.html");
    expect(servedPath("/voice.opus", listed)).toBe("voice.opus");
    expect(servedPath("/voice.opus#t", listed)).toBe("voice.opus");
    expect(servedPath("//manifest.json", listed)).toBe("manifest.json");
    expect(servedPath("/fonts/inter%20latin.woff2", listed)).toBe("fonts/inter latin.woff2");
  });
  it("refuses anything not listed: other files, climbing out, encoded slashes, bad encoding", () => {
    const listed = new Set(files().keys());
    for (const url of ["/secret.txt", "/../package.json", "/fonts/../index.html", "/%2e%2e/index.html", "/fonts%2finter%20latin.woff2x", "/%E0%A4%A", "/index.htm", "/fonts/"]) expect(servedPath(url, listed), url).toBeNull();
    expect(servedPath("/", new Set(["manifest.json"]))).toBeNull(); // no index.html listed: nothing at /
  });
});

describe("parseRange", () => {
  it("reads the three forms of one range", () => {
    expect(parseRange("bytes=0-3", 10)).toEqual({ start: 0, end: 3 });
    expect(parseRange("bytes=4-", 10)).toEqual({ start: 4, end: 9 });
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange(" bytes=2-2 ", 10)).toEqual({ start: 2, end: 2 });
  });
  it("clips an end past the file and a suffix longer than the file", () => {
    expect(parseRange("bytes=5-99", 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange("bytes=-99", 10)).toEqual({ start: 0, end: 9 });
  });
  it("says unsatisfiable for a range outside the file", () => {
    expect(parseRange("bytes=10-", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=10-12", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=5-4", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=-5", 0)).toBe("unsatisfiable");
    expect(parseRange("bytes=9-9", 10)).toEqual({ start: 9, end: 9 });
  });
  it("ignores a missing header and anything that is not one plain range", () => {
    for (const h of [undefined, "", "bytes=-", "bytes=0-1,4-5", "items=0-1", "bytes=a-b", "bytes 0-1", "xbytes=0-1"]) expect(parseRange(h, 10), String(h)).toBeNull();
  });
});

describe("respond", () => {
  it("sends a listed file whole, with its type, length, no caching and ranges offered", () => {
    const r = respond("GET", "/", undefined, files());
    expect(r.status).toBe(200);
    expect(text(r.body)).toBe("<html>page</html>");
    expect(r.headers).toEqual({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Type": "text/html; charset=utf-8", "Accept-Ranges": "bytes", "Content-Length": "17" });
  });
  it("sends one range of the voice as 206 with its Content-Range", () => {
    const r = respond("GET", "/voice.opus", "bytes=2-5", files());
    expect(r.status).toBe(206);
    expect([...r.body]).toEqual([2, 3, 4, 5]);
    expect(r.headers["Content-Range"]).toBe("bytes 2-5/10");
    expect(r.headers["Content-Length"]).toBe("4");
    expect(r.headers["Content-Type"]).toBe("audio/ogg");
  });
  it("answers 416 with the size for a range outside the file, and the whole file for a range it does not read", () => {
    const bad = respond("GET", "/voice.m4a", "bytes=3-", files());
    expect(bad.status).toBe(416);
    expect(bad.headers["Content-Range"]).toBe("bytes */3");
    expect(bad.body.byteLength).toBe(0);
    const whole = respond("GET", "/voice.m4a", "bytes=0-0,2-2", files());
    expect(whole.status).toBe(200);
    expect([...whole.body]).toEqual([9, 8, 7]);
    expect("Content-Range" in whole.headers).toBe(false);
  });
  it("answers HEAD with the headers of GET and no body", () => {
    const r = respond("HEAD", "/voice.opus", "bytes=0-1", files());
    expect(r.status).toBe(206);
    expect(r.headers["Content-Length"]).toBe("2");
    expect(r.body.byteLength).toBe(0);
  });
  it("answers 404 for a file not listed and 405 for any other method", () => {
    const nf = respond("GET", "/../secret", undefined, files());
    expect(nf.status).toBe(404);
    expect(nf.body.byteLength).toBe(0);
    expect(nf.headers).toEqual({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    for (const m of ["POST", "PUT", "DELETE", "get"]) {
      const r = respond(m, "/", undefined, files());
      expect(r.status, m).toBe(405);
      expect(r.headers.Allow).toBe("GET, HEAD");
    }
  });
});
