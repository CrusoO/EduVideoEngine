/**
 * Reviews of an object's structure facts, and how they add up to a tier (ADR 0122). A volunteer opens the reviewer page, looks at the object,
 * marks each written fact Right, Wrong or Unsure, and downloads one small file. The files are merged here, on a machine we run; nothing is
 * sent anywhere by the page. The rules are plain:
 *   - a file counts only for the exact facts it was written against (the facts hash), so a changed fact makes old reviews stale;
 *   - an object is "community-reviewed" only when at least two different reviewers each marked every fact Right;
 *   - one Wrong from anyone makes it "disputed" until the fact is looked at again;
 *   - nothing here says "expert-reviewed": that tier needs a named subject expert's signed note, which is a person's decision, not a count.
 */
export const REVIEW_FORMAT = "object-review/1";
export type Verdict = "right" | "wrong" | "unsure";
export type Tier = "not-reviewed" | "in-review" | "community-reviewed" | "disputed";
export interface FactLike { fact: string }
export interface ReviewFile {
  format: typeof REVIEW_FORMAT;
  objectId: string;
  factsHash: string;
  coreVersion: string;
  reviewer: { name: string; role: string; contact?: string };
  date: string; // YYYY-MM-DD
  verdicts: Array<{ n: number; verdict: Verdict; note?: string }>;
}

/** SHA-256 of a string as hex, with no platform calls, so the page and the merge script agree on every machine. */
export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const K = new Uint32Array(64);
  for (let i = 0, n = 2, c = 0; c < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) {
      K[c++] = Math.floor((Math.cbrt(n) % 1) * 4294967296) >>> 0;
      i++;
    }
  }
  const H = new Uint32Array(8);
  for (let i = 0, n = 2, c = 0; c < 8; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) { H[c++] = Math.floor((Math.sqrt(n) % 1) * 4294967296) >>> 0; i++; }
  }
  const len = bytes.length;
  const total = (((len + 9 + 63) >> 6) << 6);
  const m = new Uint8Array(total);
  m.set(bytes);
  m[len] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, Math.floor((len * 8) / 4294967296));
  dv.setUint32(total - 4, (len * 8) >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H as unknown as number[] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0]! + a) >>> 0; H[1] = (H[1]! + b) >>> 0; H[2] = (H[2]! + c) >>> 0; H[3] = (H[3]! + d) >>> 0;
    H[4] = (H[4]! + e) >>> 0; H[5] = (H[5]! + f) >>> 0; H[6] = (H[6]! + g) >>> 0; H[7] = (H[7]! + h) >>> 0;
  }
  return [...H].map((x) => x.toString(16).padStart(8, "0")).join("");
}

/** The hash a review is tied to: the written facts of the object, in order, nothing else. */
export const factsHash = (rules: readonly FactLike[]): string => sha256(JSON.stringify(rules.map((r) => r.fact)));

const clean = (s: unknown, max: number): string | null => (typeof s === "string" && s.trim().length > 0 && s.length <= max ? s.trim() : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a review file strictly: anything missing, extra-long or of the wrong shape is refused with a reason, never half-read. */
export function parseReview(raw: unknown): { ok: true; review: ReviewFile } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not a review file" };
  const r = raw as Record<string, unknown>;
  if (r.format !== REVIEW_FORMAT) return { ok: false, reason: "wrong format" };
  const objectId = clean(r.objectId, 80), hash = clean(r.factsHash, 64), core = clean(r.coreVersion, 20);
  if (!objectId || !hash || !/^[0-9a-f]{64}$/.test(hash) || !core) return { ok: false, reason: "missing object, facts hash or version" };
  const rv = r.reviewer as Record<string, unknown> | undefined;
  const name = clean(rv?.name, 80), role = clean(rv?.role, 120);
  if (!name || !role) return { ok: false, reason: "the reviewer's name and role are required" };
  const contact = rv?.contact === undefined || rv.contact === "" ? undefined : clean(rv.contact, 120);
  if (contact === null) return { ok: false, reason: "contact is too long" };
  if (typeof r.date !== "string" || !DATE.test(r.date)) return { ok: false, reason: "date must be YYYY-MM-DD" };
  if (!Array.isArray(r.verdicts) || r.verdicts.length === 0 || r.verdicts.length > 200) return { ok: false, reason: "no verdicts" };
  const seen = new Set<number>();
  const verdicts: ReviewFile["verdicts"] = [];
  for (const v of r.verdicts as Array<Record<string, unknown>>) {
    if (!v || !Number.isInteger(v.n) || (v.n as number) < 0 || seen.has(v.n as number)) return { ok: false, reason: "bad or repeated fact number" };
    if (v.verdict !== "right" && v.verdict !== "wrong" && v.verdict !== "unsure") return { ok: false, reason: "bad verdict" };
    const note = v.note === undefined || v.note === "" ? undefined : clean(v.note, 500);
    if (note === null) return { ok: false, reason: "note is too long" };
    seen.add(v.n as number);
    verdicts.push({ n: v.n as number, verdict: v.verdict, ...(note ? { note } : {}) });
  }
  return { ok: true, review: { format: REVIEW_FORMAT, objectId, factsHash: hash, coreVersion: core, reviewer: { name, role, ...(contact ? { contact } : {}) }, date: r.date, verdicts } };
}

export interface ObjectResult {
  objectId: string;
  tier: Tier;
  /** Reviewers whose file matched the current facts, one entry each (their latest file). */
  reviewers: Array<{ name: string; role: string; date: string; right: number; wrong: number; unsure: number; missing: number }>;
  /** Facts someone marked Wrong, with who and any note. */
  disputes: Array<{ n: number; fact: string; by: string; note?: string }>;
  /** Files read but not counted, with the reason (stale facts, unknown object). */
  ignored: Array<{ by: string; reason: string }>;
}

/** Adds the reviews up for each object, against the facts as they are now. */
export function mergeReviews(files: readonly ReviewFile[], facts: Record<string, { rules: readonly FactLike[] }>): ObjectResult[] {
  const out: ObjectResult[] = [];
  const ids = [...new Set([...Object.keys(facts), ...files.map((f) => f.objectId)])].sort();
  for (const id of ids) {
    const f = facts[id];
    const res: ObjectResult = { objectId: id, tier: "not-reviewed", reviewers: [], disputes: [], ignored: [] };
    out.push(res);
    const mine = files.filter((x) => x.objectId === id);
    if (!f) {
      for (const x of mine) res.ignored.push({ by: x.reviewer.name, reason: "no such object" });
      continue;
    }
    const hash = factsHash(f.rules);
    const latest = new Map<string, ReviewFile>();
    for (const x of mine) {
      if (x.factsHash !== hash) { res.ignored.push({ by: x.reviewer.name, reason: "written against older facts" }); continue; }
      const key = x.reviewer.name.trim().toLowerCase().replace(/\s+/g, " ");
      const prev = latest.get(key);
      if (!prev || x.date >= prev.date) latest.set(key, x);
    }
    let allRight = 0;
    for (const x of latest.values()) {
      const by = new Map(x.verdicts.map((v) => [v.n, v]));
      const c = { right: 0, wrong: 0, unsure: 0, missing: 0 };
      f.rules.forEach((rule, n) => {
        const v = by.get(n);
        if (!v) c.missing++;
        else {
          c[v.verdict]++;
          if (v.verdict === "wrong") res.disputes.push({ n, fact: rule.fact, by: x.reviewer.name, ...(v.note ? { note: v.note } : {}) });
        }
      });
      if (c.right === f.rules.length) allRight++;
      res.reviewers.push({ name: x.reviewer.name, role: x.reviewer.role, date: x.date, ...c });
    }
    res.tier = res.disputes.length ? "disputed" : allRight >= 2 ? "community-reviewed" : res.reviewers.length ? "in-review" : "not-reviewed";
  }
  return out;
}
