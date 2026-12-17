/**
 * The closed-world check for story videos (ADR 0126). Off unless a request sets `options.closedWorld`. Pure code: no browser, no clock, no model, no file.
 *
 * The idea is that a sentence of a story may say only what a person has approved. So every sentence must declare what it is:
 *   - `[claim <id>]` : it says what the approved claim `<id>` says, and nothing the claim does not (numbers are checked), or
 *   - `[link]`       : it is glue ("Now watch this."), and its words are on a short list of connector phrases a person approved.
 * The check does not guess which sentences are factual. It requires every sentence to say, and then checks what it said.
 *
 * What it cannot do: it does not prove a sentence is a fair reading of its claim (a person reads that once, when the claim is approved), and it does not
 * check the pictures (the strict gates of ADR 0118 do that). A word that is not a number is not compared with the claim.
 */
import lexiconJson from "../build/spoken-math/lexicon.json";

export type ClosedWorldSentence = { text: string; ref?: string; link?: true };
export type ClosedWorldStory = { scenes: ReadonlyArray<{ sentences: ReadonlyArray<ClosedWorldSentence> }> };
/** A claim as the check sees it: its id, whether a person approved it, and every number its record holds. */
export type ClosedWorldClaim = { id: string; approved: boolean; numbers: readonly number[] };

export const CLOSED_WORLD_CHECKS = ["untagged", "both_tags", "unknown_claim", "unapproved_claim", "number_mismatch", "link_not_allowed", "claim_share"] as const;
export type ClosedWorldCheck = (typeof CLOSED_WORLD_CHECKS)[number];
export type ClosedWorldFailure = { check: ClosedWorldCheck; scene: number; sentence?: number; message: string };
export type ClosedWorldResult = { ok: boolean; failures: ClosedWorldFailure[]; claimSentences: number; linkSentences: number };

/** At least this share of the sentences must carry a claim, so a story made only of glue cannot pass. */
export const MIN_CLAIM_SHARE = 0.5;
/** The longest claim id the marker accepts (the id charset is checked where the marker is read). */
export const CLAIM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

/** Lower case, letters and digits and apostrophes only, one space between words: the form in which a connector phrase is compared. */
export function normalisePhrase(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ")
    .trim();
}

type Lexicon = {
  numbers: { hi: { ones: string[]; hundred: string; thousand: string; lakh: string; crore: string }; ne: { ones: string[]; hundred: string; thousand: string; lakh: string; crore: string }; en: { ones: string[]; tens: string[] } };
  translit: { words: Record<string, string> };
};
const LEX = lexiconJson as unknown as Lexicon;

/** What one word is worth in a number. `small` is a whole number below 100 said as one word; `tens` and `ones` are English parts that may join ("twenty five"); `scale` multiplies. */
type NumberWord = { kind: "small" | "tens" | "ones" | "scale"; n: number; ambiguous?: true };

/**
 * The comparison form of a Devanagari word, so the spellings a writer may use meet the spelling of the lexicon: no nukta, candrabindu as anusvara, long i and u as short,
 * and a nasal consonant with a virama before another consonant as anusvara (पन्द्रह and पंद्रह, हज़ार and हजार, बाईस and बाइस, करोड़ and करोड). A Latin word is lower-cased.
 */
export function numberWordKey(word: string): string {
  return word
    .toLowerCase()
    .replace(/\u093C/g, "")
    .replace(/\u0901/g, "\u0902")
    .replace(/\u0940/g, "\u093F")
    .replace(/\u0908/g, "\u0907")
    .replace(/\u0942/g, "\u0941")
    .replace(/\u090A/g, "\u0909")
    .replace(/[\u0919\u091E\u0923\u0928\u092E]\u094D(?=[\u0915-\u0939])/g, "\u0902");
}

/**
 * Every number word the reader knows, by comparison form, built on each call from the spoken-maths lexicon (ADR 0106), the same table the Hindi and Nepali voice reads digits
 * with, so a number the voice can say is a number this check can read (ADR 0133). English words in Latin letters and in Devanagari letters ("फ़ाइव") come from the same file.
 * Ambiguous words are read only before a scale word: "one" and "एक" (also "a"), "वन" (also "forest") and Nepali "छ" (also "is"). "सेवन" (seven, and also "intake") is read
 * as 7: the voice says 7 that way, and a false alarm is safer than a number nobody checked.
 */
export function closedWorldNumberWords(): Map<string, NumberWord> {
  const m = new Map<string, NumberWord>();
  const put = (w: string | undefined, v: NumberWord): void => {
    if (w) m.set(numberWordKey(w), v);
  };
  const en = LEX.numbers.en;
  const tr = LEX.translit.words;
  en.ones.forEach((w, n) => {
    const v: NumberWord = n >= 1 && n <= 9 ? { kind: "ones", n } : { kind: "small", n };
    put(w, v);
    put(tr[w], v);
  });
  en.tens.forEach((w, i) => {
    put(w, { kind: "tens", n: i * 10 });
    put(tr[w], { kind: "tens", n: i * 10 });
  });
  for (const t of [LEX.numbers.hi, LEX.numbers.ne]) {
    t.ones.forEach((w, n) => put(w, { kind: "small", n }));
    put(t.hundred, { kind: "scale", n: 100 });
    put(t.thousand, { kind: "scale", n: 1000 });
    put(t.lakh, { kind: "scale", n: 1e5 });
    put(t.crore, { kind: "scale", n: 1e7 });
  }
  const scales: Array<[string, number]> = [["hundred", 100], ["thousand", 1000], ["lakh", 1e5], ["crore", 1e7], ["million", 1e6], ["billion", 1e9]];
  for (const [w, n] of scales) {
    put(w, { kind: "scale", n });
    put(tr[w], { kind: "scale", n });
  }
  put("छः", { kind: "small", n: 6 }); // the Hindi six written with a visarga
  for (const w of ["one", tr["one"], LEX.numbers.hi.ones[1], LEX.numbers.ne.ones[1]]) {
    const k = numberWordKey(w ?? "");
    const v = m.get(k);
    if (v) m.set(k, { ...v, ambiguous: true });
  }
  const six = numberWordKey(LEX.numbers.ne.ones[6] ?? "");
  if (m.get(six)?.n === 6) m.set(six, { kind: "small", n: 6, ambiguous: true });
  return m;
}

/**
 * Every number a sentence says, in order: digits ("12", "3.5", "1,000", the Indian "1,00,000", Devanagari "१२"), and number words in English, Hindi and Nepali
 * ("six", "twenty-five", "two hundred", "दो हज़ार पाँच सौ", "तीन लाख", "2 lakh"). Words join into one number only when nothing but spaces or a hyphen sits between them
 * ("twenty, five" is two numbers, and "seven hundred and twelve" is 700 and 12). A scale word alone is one of it ("सौ", "a hundred": 100); an ambiguous word alone
 * is not read (see `closedWorldNumberWords`). Fractions in words, decimals in words and ordinals are not read. These limits are in ADR 0126 and 0133.
 */
export function numbersIn(text: string): number[] {
  const words = closedWorldNumberWords();
  const plain = text.replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966)); // Devanagari digits, one unit each, so every index stays
  const matches = [...plain.matchAll(/\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[A-Za-z]+|[\u0900-\u0963\u0970-\u097F]+/g)];
  const joined = (i: number): boolean => i + 1 < matches.length && /^[\s-]+$/.test(plain.slice(matches[i]!.index! + matches[i]![0].length, matches[i + 1]!.index!));
  const out: number[] = [];
  // one run of number tokens joined by spaces or hyphens, read as the Indian and English systems say numbers: [crore] [lakh] [thousand] [hundred] [below 100]
  let total = 0;
  let cur = 0;
  let open = false; // the last item was a value below 100 (or digits), so another one starts a new number
  let started = false;
  let onlyAmbiguous = false; // set by the first value of a number
  let lastScale = Infinity;
  const flush = (): void => {
    if (started && !onlyAmbiguous) out.push(total + cur);
    total = 0;
    cur = 0;
    open = false;
    started = false;
    lastScale = Infinity;
  };
  const value = (n: number, ambiguous: boolean): void => {
    if (open) flush();
    if (!started) onlyAmbiguous = ambiguous; // after a scale word it is already false
    cur += n;
    open = true;
    started = true;
  };
  for (let i = 0; i < matches.length; i++) {
    const tk = matches[i]![0];
    if (/^\d/.test(tk)) value(Number(tk.replace(/,/g, "")), false);
    else {
      const w = words.get(numberWordKey(tk));
      if (!w) {
        flush();
        continue;
      }
      if (w.kind === "tens") {
        const next = joined(i) ? words.get(numberWordKey(matches[i + 1]![0])) : undefined;
        if (next?.kind === "ones") {
          value(w.n + next.n, false);
          i++;
        } else value(w.n, false);
      } else if (w.kind === "scale") {
        if (w.n === 100) {
          if (started && !open) flush(); // "two hundred hundred": a new number
          cur = (open ? cur : 1) * 100;
        } else {
          const base = started ? cur : 1;
          total = w.n > lastScale ? (total + base) * w.n : total + base * w.n;
          cur = 0;
          lastScale = w.n;
        }
        started = true;
        onlyAmbiguous = false;
        open = false;
      } else value(w.n, w.ambiguous === true);
    }
    if (!joined(i)) flush();
  }
  flush();
  return out;
}

/** Every number a content record holds: the digits and number words in its text, and every `{ op: "num", n }` node anywhere in its expressions. */
export function claimNumbers(record: { text?: unknown; expressions?: unknown }): number[] {
  const found: number[] = [];
  if (typeof record.text === "string") found.push(...numbersIn(record.text));
  const walk = (v: unknown): void => {
    if (v === null || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.op === "num" && Number.isFinite(o.n)) found.push(o.n as number); // Number.isFinite is false for anything that is not a finite number, a string included
    Object.values(o).forEach(walk); // an array's values too
  };
  walk(record.expressions);
  return found;
}

/**
 * The claim as the check sees it, from a content record. It counts as approved when its approval status is "approved", or when an approval file (ADR 0031, 0134)
 * approves it at the hash it has now: `approvals` holds "id:hash" keys, so an edit after approval reopens the record.
 */
export function claimFromRecord(record: { id: string; approvalStatus: string; hash?: string; text?: unknown; expressions?: unknown }, approvals: ReadonlySet<string> = new Set()): ClosedWorldClaim {
  return { id: record.id, approved: record.approvalStatus === "approved" || (record.hash !== undefined && approvals.has(`${record.id}:${record.hash}`)), numbers: claimNumbers(record) };
}

/** The connector phrases for a locale from config/story-links.json, normalised for comparison. A locale that is missing or not a list of strings gives no phrase. */
export function linkPhrasesFor(config: unknown, locale: string): Set<string> {
  const list = config !== null && typeof config === "object" && Object.hasOwn(config, locale) ? (config as Record<string, unknown>)[locale] : undefined;
  return new Set(Array.isArray(list) ? list.filter((p): p is string => typeof p === "string").map(normalisePhrase).filter((p) => p !== "") : []);
}

/**
 * Checks every sentence of a story against the claims and the connector phrases. `links` holds normalised phrases (see `normalisePhrase`).
 * A story with no sentence passes nothing: it fails `claim_share`.
 */
export function closedWorldCheck(story: ClosedWorldStory, claims: ReadonlyMap<string, ClosedWorldClaim>, links: ReadonlySet<string>): ClosedWorldResult {
  const failures: ClosedWorldFailure[] = [];
  let total = 0;
  let claimSentences = 0;
  let linkSentences = 0;
  story.scenes.forEach((sc, si) => {
    sc.sentences.forEach((s, i) => {
      total++;
      const at = { scene: si, sentence: i };
      if (s.ref !== undefined && s.link) {
        failures.push({ check: "both_tags", ...at, message: `scene ${si + 1}, sentence ${i + 1} is marked both [claim] and [link]; it must be one or the other` });
        return;
      }
      if (s.ref === undefined && !s.link) {
        failures.push({ check: "untagged", ...at, message: `scene ${si + 1}, sentence ${i + 1} has no [claim id] or [link] marker, so nothing says what it rests on` });
        return;
      }
      if (s.link) {
        linkSentences++;
        if (!links.has(normalisePhrase(s.text))) failures.push({ check: "link_not_allowed", ...at, message: `scene ${si + 1}, sentence ${i + 1} is marked [link] but its words are not on the list of approved connector phrases` });
        return;
      }
      const claim = claims.get(s.ref!);
      if (!claim) {
        failures.push({ check: "unknown_claim", ...at, message: `scene ${si + 1}, sentence ${i + 1} cites claim "${s.ref}", which does not exist` });
        return;
      }
      if (!claim.approved) {
        failures.push({ check: "unapproved_claim", ...at, message: `scene ${si + 1}, sentence ${i + 1} cites claim "${s.ref}", which no person has approved` });
        return;
      }
      claimSentences++;
      const stray = numbersIn(s.text).filter((n) => !claim.numbers.includes(n));
      if (stray.length > 0) failures.push({ check: "number_mismatch", ...at, message: `scene ${si + 1}, sentence ${i + 1} says ${[...new Set(stray)].join(", ")}, which claim "${s.ref}" does not hold` });
    });
  });
  if (claimSentences < Math.ceil(total * MIN_CLAIM_SHARE) || total === 0) {
    failures.push({ check: "claim_share", scene: -1, message: `${claimSentences} of ${total} sentence(s) carry an approved claim; at least ${Math.round(MIN_CLAIM_SHARE * 100)} percent must` });
  }
  return { ok: failures.length === 0, failures, claimSentences, linkSentences };
}

/** The qa.json entry for a closed-world run (the shape of the strict entries of ADR 0118). */
export function closedWorldEntry(r: ClosedWorldResult): Record<string, unknown> {
  return {
    id: "closed_world",
    ok: r.ok,
    message: r.ok ? `every sentence rests on an approved claim (${r.claimSentences}) or an approved connector (${r.linkSentences})` : `${r.failures.length} problem(s) found: some sentences rest on nothing a person approved`,
    ...(r.ok ? {} : { failures: r.failures }),
  };
}

export const closedWorldDetail = (r: ClosedWorldResult): string => {
  const by = new Map<ClosedWorldCheck, number>();
  for (const f of r.failures) by.set(f.check, (by.get(f.check) ?? 0) + 1);
  return `closed-world check failed: ${[...by].map(([c, n]) => `${c} (${n})`).join(", ")}`;
};
