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

const UNITS: ReadonlyMap<string, number> = new Map(Object.entries({ zero: 0, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }));
/** The words that may follow a tens word to make one number ("twenty five", "twenty one"). */
const ONES: ReadonlyMap<string, number> = new Map(Object.entries({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 }));
const TENS: ReadonlyMap<string, number> = new Map(Object.entries({ twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }));

/**
 * Every number a sentence says, in order: digits ("12", "3.5", "1,000") and English number words ("six", "twenty-five", "two hundred").
 * The word "one" alone is not read as a number, because it is also a pronoun ("one of the balls"); "one" counts after a tens word ("twenty one") and before
 * "hundred" ("one hundred"). Fractions in words ("half") and ordinals ("second") are not read. These limits are in ADR 0126.
 */
export function numbersIn(text: string): number[] {
  // a token is a number (digits) or a lower-case word; "twenty-five" is the two words twenty and five.
  // Words join into one number only when nothing but spaces or a hyphen sits between them ("twenty, five" is two numbers).
  const matches = [...text.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[A-Za-z]+/g)];
  const tokens: Array<number | string> = matches.map((m): number | string => (/^\d/.test(m[0]) ? Number(m[0].replace(/,/g, "")) : m[0].toLowerCase()));
  const joined = (i: number): boolean => i + 1 < matches.length && /^[\s-]+$/.test(text.slice(matches[i]!.index! + matches[i]![0].length, matches[i + 1]!.index!));
  const out: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i]!;
    if (typeof tk === "number") {
      out.push(tk);
      continue;
    }
    const nextW = joined(i) && typeof tokens[i + 1] === "string" ? (tokens[i + 1] as string) : undefined;
    let n: number;
    if (tk === "one") {
      if (nextW !== "hundred") continue; // a lone "one" is a pronoun
      n = 1;
    } else if (UNITS.has(tk)) n = UNITS.get(tk)!;
    else if (TENS.has(tk)) {
      const unit = ONES.get(nextW ?? "");
      n = TENS.get(tk)! + (unit ?? 0);
      if (unit !== undefined) i++;
    } else continue;
    if (joined(i) && tokens[i + 1] === "hundred") {
      n *= 100;
      i++;
    }
    out.push(n);
  }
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

/** The claim as the check sees it, from a content record. Only a record whose approval status is "approved" counts as approved. */
export function claimFromRecord(record: { id: string; approvalStatus: string; text?: unknown; expressions?: unknown }): ClosedWorldClaim {
  return { id: record.id, approved: record.approvalStatus === "approved", numbers: claimNumbers(record) };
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
