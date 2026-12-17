import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { spokenMath, SPOKEN_LEXICON } from "../build/spoken-math";
import { closedWorldCheck, closedWorldNumberWords, numberWordKey, numbersIn, type ClosedWorldClaim } from "../job/story-closed-world";

// ADR 0133: the closed-world check reads numbers in Devanagari digits and in Hindi and Nepali words, from the lexicon the voice reads digits with.

describe("digits in any script and grouping", () => {
  const table: Array<[string, number[]]> = [
    ["उत्तर ५ है।", [5]],
    ["१२ और ३.५", [12, 3.5]],
    ["कुल 1,00,000 रुपये", [100000]],
    ["कुल १०,००,००० रुपये", [1000000]],
    ["Use 12,34,567.5 here", [1234567.5]],
    ["Still 1,000,000 and 1,000", [1000000, 1000]],
    ["It is 1,00,00,000.", [10000000]],
    ["Decimals: 1,00,000.25 and 12,345.75", [100000.25, 12345.75]],
    ["Twenty ,five and दो ,तीन", [20, 5, 2, 3]],
  ];
  for (const [text, want] of table) it(`reads ${JSON.stringify(text)}`, () => expect(numbersIn(text)).toEqual(want));
});

describe("Hindi and Nepali number words", () => {
  const table: Array<[string, number[]]> = [
    ["दो और तीन पाँच होते हैं।", [2, 3, 5]],
    ["दो सौ पच्चीस", [225]],
    ["एक लाख पच्चीस हज़ार तीन सौ बारह", [125312]],
    ["दो करोड़ पचास लाख", [25000000]],
    ["दो हज़ार करोड़", [20000000000]],
    ["सौ रुपये", [100]],
    ["हज़ार बार", [1000]],
    ["पन्द्रह और पंद्रह", [15, 15]],
    ["हजार और हज़ार", [1000, 1000]],
    ["बाइस, बाईस", [22, 22]],
    ["करोड और करोड़", [10000000, 10000000]],
    ["छः कोण", [6]],
    ["छह भुजाएँ", [6]],
    ["निन्यानवे", [99]],
    ["एक पेड़ बड़ा होता है।", []],
    ["एक सौ एक", [101]],
    ["दो। सौ", [2, 100]],
    ["दो, तीन", [2, 3]],
    ["यो ठूलो छ।", []],
    ["छ सय", [600]],
    ["दुई हजार", [2000]],
    ["एघार र बाह्र", [11, 12]],
    ["उनान्सय", [99]],
    ["2 lakh and 1.5 lakh", [200000, 150000]],
    ["२ लाख", [200000]],
    ["फ़ाइव", [5]],
    ["ट्वेंटी फ़ाइव", [25]],
    ["वन में पेड़ हैं", []],
    ["भोजन का सेवन", [7]], // "seven" in Devanagari, also "intake": read, because the voice says 7 this way
    ["वन हंड्रेड", [100]],
  ];
  for (const [text, want] of table) it(`reads ${JSON.stringify(text)}`, () => expect(numbersIn(text)).toEqual(want));
});

describe("English scale words (ADR 0133)", () => {
  const table: Array<[string, number[]]> = [
    ["Two thousand rupees", [2000]],
    ["A thousand times", [1000]],
    ["Three crore people", [30000000]],
    ["Two million and five billion", [2000000, 5000000000]],
    ["Two thousand five hundred", [2500]],
    ["One thousand, one", [1000]],
    ["Two hundred five", [205]],
    ["Two hundred hundred", [200, 100]],
    ["twenty lakh", [2000000]],
  ];
  for (const [text, want] of table) it(`reads ${JSON.stringify(text)}`, () => expect(numbersIn(text)).toEqual(want));
});

describe("the voice and the check agree (a round trip through the spoken-maths speaker)", () => {
  // every number the Hindi or Nepali voice can be given as digits is spoken in words by spokenMath; the check must read those words back as the same number.
  // 1 is "एक"/"one" and Nepali 6 is "छ": ambiguous words, not read alone (stated in ADR 0133), so they are checked separately below.
  const sample = (): number[] => {
    const out: number[] = [];
    for (let n = 0; n <= 1200; n++) out.push(n);
    for (let n = 1201, step = 7; n < 1e10; n += step, step = Math.ceil(step * 1.37)) out.push(n);
    out.push(100000, 1000000, 10000000, 25000000, 99999999, 100000000, 999999999);
    return out;
  };
  const modes = [
    { name: "Hindi, ncert", o: { language: "hi", register: "ncert", pauseMs: 0 } },
    { name: "Hindi, hinglish, Latin", o: { language: "hi", register: "hinglish", pauseMs: 0 } },
    { name: "Hindi, hinglish, Devanagari", o: { language: "hi", register: "hinglish", englishScript: "devanagari", pauseMs: 0 } },
    { name: "Hindi, hinglish, Hindi small numbers", o: { language: "hi", register: "hinglish", smallNumbers: "hindi", pauseMs: 0 } },
    { name: "Nepali", o: { language: "ne", register: "ncert", pauseMs: 0 } },
  ] as const;
  for (const m of modes) {
    it(`${m.name}: every sampled number comes back as itself`, () => {
      const wrong: string[] = [];
      for (const n of sample()) {
        if (n === 1 || (m.o.language === "ne" && n === 6)) continue;
        const said = spokenMath(String(n), m.o);
        const back = numbersIn(said);
        if (back.length !== 1 || back[0] !== n) wrong.push(`${n} -> "${said}" -> ${JSON.stringify(back)}`);
      }
      expect(wrong.slice(0, 10)).toEqual([]);
    });
  }
  it("the ambiguous words alone are not read, and are read before a scale word", () => {
    expect(numbersIn(spokenMath("1", { language: "hi", register: "ncert", pauseMs: 0 }))).toEqual([]);
    expect(numbersIn(spokenMath("6", { language: "ne", register: "ncert", pauseMs: 0 }))).toEqual([]);
    expect(numbersIn(spokenMath("600", { language: "ne", register: "ncert", pauseMs: 0 }))).toEqual([600]);
    expect(numbersIn(spokenMath("1000", { language: "hi", register: "ncert", pauseMs: 0 }))).toEqual([1000]);
  });
});

describe("the word table", () => {
  it("no spelling of one number means another once the spellings are compared", () => {
    const seen = new Map<string, number>();
    const clash: string[] = [];
    const add = (w: string, n: number): void => {
      const k = numberWordKey(w);
      if (seen.has(k) && seen.get(k) !== n) clash.push(`${w}: ${seen.get(k)} and ${n}`);
      seen.set(k, n);
    };
    SPOKEN_LEXICON.numbers.hi.ones.forEach((w, n) => add(w, n));
    SPOKEN_LEXICON.numbers.ne.ones.forEach((w, n) => add(w, n));
    expect(clash).toEqual([]);
    expect(seen.size).toBeGreaterThan(150);
  });
  it("holds every Hindi and Nepali word of 0 to 99 and the four scale words of each", () => {
    const words = closedWorldNumberWords();
    for (const lang of ["hi", "ne"] as const) {
      const t = SPOKEN_LEXICON.numbers[lang];
      t.ones.forEach((w, n) => expect(words.get(numberWordKey(w))?.n, `${lang} ${w}`).toBe(n));
      expect([t.hundred, t.thousand, t.lakh, t.crore].map((w) => words.get(numberWordKey(w))?.n)).toEqual([100, 1000, 100000, 10000000]);
    }
    expect(words.get(numberWordKey("एक"))?.ambiguous).toBe(true);
    expect(words.get(numberWordKey("छ"))?.ambiguous).toBe(true);
    expect(words.get(numberWordKey("छह"))?.ambiguous).toBeUndefined();
  });
  it("compares spellings without nukta, candrabindu, long vowels or a written nasal", () => {
    expect(numberWordKey("हज़ार")).toBe(numberWordKey("हजार"));
    expect(numberWordKey("पाँच")).toBe(numberWordKey("पांच"));
    expect(numberWordKey("बाईस")).toBe(numberWordKey("बाइस"));
    expect(numberWordKey("पन्द्रह")).toBe(numberWordKey("पंद्रह"));
    expect(numberWordKey("ऊन")).toBe(numberWordKey("उन"));
    expect(numberWordKey("ईख")).toBe(numberWordKey("इख"));
    expect(numberWordKey("सूत")).toBe(numberWordKey("सुत"));
    expect(numberWordKey("अम्बर")).toBe(numberWordKey("अंबर"));
    expect(numberWordKey("Twenty")).toBe("twenty");
    expect(numberWordKey("न्")).toBe("न्"); // a virama at the end of a word stays
  });
});

describe("a Hindi story through the check", () => {
  const claims = new Map<string, ClosedWorldClaim>([["c.five", { id: "c.five", approved: true, numbers: [5] }]]);
  it("a sentence that says a number its claim does not hold fails, in Devanagari words or digits", () => {
    for (const text of ["उत्तर सात है।", "उत्तर ७ है।", "उत्तर पाँच सौ है।"]) {
      const r = closedWorldCheck({ scenes: [{ sentences: [{ text, ref: "c.five" }] }] }, claims, new Set());
      expect(r.failures.map((f) => f.check), text).toEqual(["number_mismatch"]);
    }
  });
  it("the same sentence with the claim's number passes", () => {
    for (const text of ["उत्तर पाँच है।", "उत्तर ५ है।", "उत्तर पांच है।"]) expect(closedWorldCheck({ scenes: [{ sentences: [{ text, ref: "c.five" }] }] }, claims, new Set()).ok, text).toBe(true);
  });
  it("the connector lists of every locale carry no number in any script", () => {
    const config = JSON.parse(readFileSync(resolve(__dirname, "../../../config/story-links.json"), "utf8")) as Record<string, unknown>;
    for (const [locale, list] of Object.entries(config)) {
      if (locale.startsWith("_")) continue;
      for (const p of list as string[]) {
        expect(numbersIn(p), `${locale}: ${p}`).toEqual([]);
        expect(/[0-9०-९]/.test(p), `${locale}: ${p}`).toBe(false);
        // a Hindi or Nepali connector is Devanagari words and plain punctuation only (no Latin word slipped in), and short
        if (locale === "hi-IN" || locale === "ne-NP") expect(/^[ऀ-ॣ॰-ॿ\s।?!,.]+$/.test(p), `${locale}: ${p}`).toBe(true);
        expect(p.trim().split(/\s+/).length, `${locale}: ${p}`).toBeLessThanOrEqual(8);
      }
    }
  });
});
