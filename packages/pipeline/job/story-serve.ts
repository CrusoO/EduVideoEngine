/**
 * Serving a story package to a phone on the same network, for a test by hand (ADR 0132). Pure code: what to answer to one request, given the files of the package.
 * The command `pnpm story:serve` (scripts/story-serve.ts) is the only caller; it adds the socket and nothing else.
 *
 * It serves only the files the manifest lists (and the manifest), answers GET and HEAD, and supports one byte range, because Safari on an iPhone asks for audio in ranges
 * and will not play a voice file served without them.
 */

export type ServeResponse = { status: number; headers: Record<string, string>; body: Uint8Array };

const TYPES: ReadonlyMap<string, string> = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".woff2", "font/woff2"],
  [".opus", "audio/ogg"],
  [".m4a", "audio/mp4"],
]);

/** The content type of a served file, by its extension (lower case). Anything else is sent as bytes. */
export function contentTypeOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return (dot >= 0 && TYPES.get(path.slice(dot).toLowerCase())) || "application/octet-stream";
}

/**
 * The package path a request asks for, or null when it asks for anything else. `/` is `index.html`; the query and the fragment are ignored; the path is decoded once.
 * Only a path in `listed` is served, so `..`, a drive letter or an encoded slash can never reach a file the package does not list.
 */
export function servedPath(url: string, listed: ReadonlySet<string>): string | null {
  const raw = url.split(/[?#]/, 1)[0]!;
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return null;
  }
  path = path.replace(/^\/+/, "");
  if (path === "") path = "index.html";
  return listed.has(path) ? path : null;
}

/**
 * One byte range of a file of `size` bytes from a Range header: "bytes=a-b", "bytes=a-" or "bytes=-n". Returns null when there is no header or it is not one plain
 * range (the whole file is then sent), and "unsatisfiable" when the range lies outside the file.
 */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (header === undefined) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

/** The answer to one request. `files` holds every listed file by its package path, the manifest included. */
export function respond(method: string, url: string, range: string | undefined, files: ReadonlyMap<string, Uint8Array>): ServeResponse {
  const base = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  const empty = new Uint8Array(0);
  if (method !== "GET" && method !== "HEAD") return { status: 405, headers: { ...base, Allow: "GET, HEAD" }, body: empty };
  const path = servedPath(url, new Set(files.keys()));
  if (path === null) return { status: 404, headers: base, body: empty };
  const bytes = files.get(path)!;
  const headers: Record<string, string> = { ...base, "Content-Type": contentTypeOf(path), "Accept-Ranges": "bytes" };
  const r = parseRange(range, bytes.byteLength);
  if (r === "unsatisfiable") return { status: 416, headers: { ...headers, "Content-Range": `bytes */${bytes.byteLength}` }, body: empty };
  const body = r ? bytes.subarray(r.start, r.end + 1) : bytes;
  if (r) headers["Content-Range"] = `bytes ${r.start}-${r.end}/${bytes.byteLength}`;
  headers["Content-Length"] = String(body.byteLength);
  return { status: r ? 206 : 200, headers, body: method === "HEAD" ? empty : body };
}
