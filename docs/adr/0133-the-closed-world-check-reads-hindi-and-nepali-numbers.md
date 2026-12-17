# ADR 0133: The closed-world check reads Hindi and Nepali numbers

Status: Accepted, 2026-12-17: the owner asked the agent to decide ("do which I think is best") when offered accept or reject. Proposed the same day (written by an agent session on branch `feat/engine-indic-numbers`, stacked on `feat/engine-player-modes`; the owner asked for an automatic way to test Hindi and Nepali wording while a native reviewer is found). Builds on ADR 0106 (spoken maths for Hindi and Nepali, and its lexicon) and ADR 0126 (the closed-world check), and changes one rule of ADR 0126: how numbers are read. Touches no item of section 15 of the architecture. `docs/ENGINE_INTERFACE.md` gains contract 0.12. It is not purely additive: the closed-world check is stricter, so a story that passed it could now fail. No host is affected today, because the check needs approved claims and none exists.

## Context
ADR 0126 compares every number a sentence says with the numbers its claim holds, but it read only ASCII digits and English words. A Hindi or Nepali story could say "सात" or "७" against a claim that holds 5 and pass. That is a hole in the one check that stops a story saying what nobody approved. Three smaller holes were found at the same time: "two thousand" was read as 2, "2 lakh" as 2, and the Indian grouping "1,00,000" as 1, 0 and 0.

The engine already speaks numbers in Hindi and Nepali: `packages/pipeline/build/spoken-math/lexicon.json` holds the words for 0 to 99 and the scale words of both languages, and the voice reads digits with it. A reader built from the same table can be tested against the speaker, with no person and no model.

## Decision
1. **Digits in any script.** Devanagari digits (०–९) are read like ASCII digits, and the Indian grouping (`1,00,000`, `12,34,567.5`) is read as one number.
2. **Words from the lexicon.** The reader's word table is built from the spoken-maths lexicon: the Hindi and Nepali words for 0 to 99, सौ/सय, हज़ार/हजार, लाख and करोड़; the English words; and the English words written in Devanagari (`translit`, such as फ़ाइव). The words are compared in one spelling: no nukta, candrabindu as anusvara, long i and u as short, and a nasal consonant with a virama as anusvara. So पन्द्रह and पंद्रह, बाईस and बाइस, and करोड and करोड़ all meet. A test proves that no two numbers meet in one spelling.
3. **Numbers are put together the way both systems say them:** [crore] [lakh] [thousand] [hundred] [below 100]. Examples: "एक लाख पच्चीस हज़ार तीन सौ बारह" is 125312, "दो हज़ार करोड़" is 2×10¹⁰, "2 lakh" is 200000, "two thousand five hundred" is 2500. A scale word alone is one of it ("सौ", "a hundred": 100). Words join only across spaces and hyphens, as before.
4. **Ambiguous words are read only before a scale word:** "one" and "एक" (also "a"), "वन" (also "forest") and Nepali "छ" (also "is"). "सेवन" is read as 7 even though it also means "intake": the voice says 7 that way, and a false alarm is safer than a number nobody checked.
5. **The round-trip test.** For every number from 0 to 1200, and a spread of numbers up to 10¹⁰, the test asks the spoken-maths speaker to say the number (Hindi textbook register, Hinglish in Latin and in Devanagari, Hinglish with Hindi small numbers, and Nepali), and the reader must read back exactly that number. It runs in about a second. Whatever the voice can say as a number, the check can read.
6. **Connector lists.** The guard on `config/story-links.json` now covers every locale: no number in any script, at most 8 words, and for hi-IN and ne-NP only Devanagari words and plain punctuation. Both lists stay empty until a native reviewer approves them.

## Limits, stated plainly
- A lone "one", "एक", "वन" or Nepali "छ" is not read, so a sentence that says "the answer is one" is not compared with its claim. Writing the digit closes this.
- Fractions and decimals in words ("तीन दशमलव पाँच", "three point five") are read as separate numbers. That gives a false alarm, never a missed number.
- The Hindi word "दो" is also "give"; it is read as 2 (a false alarm in a sentence such as "मुझे दो").
- The Nepali number words are marked `needsNativeCheck` in the lexicon. The reader is only as right as that table, and the round trip proves the voice and the check agree, not that the table is correct Nepali.
- The check reads what is written. It does not hear the voice. Checking that the voice said the words right needs speech recognition (below).

## The automatic tests for Hindi and Nepali wording, and what is still a person's job
Built here, with no model: numbers in any script, the round trip of speaker and reader, and the connector guard. Recommended next, in this order, each offline and free:
1. **Voice round trip.** Synthesise each Hindi or Nepali sentence, transcribe it with an offline Indic speech recogniser (AI4Bharat IndicWhisper or IndicConformer), and compare the transcript with the intended spoken text. Use character error rate after Indic normalisation, the numbers read from both with this reader, and a second recogniser to avoid one model's bias. This catches a wrong word, a wrong number and a broken schwa. It needs a model download and a licence entry (ADR 0129).
2. **Back-translation of connectors.** Translate each proposed Hindi or Nepali connector back to English and require it to match the English connector it stands for. This needs a model call, so the owner must allow it.
3. **The native reviewer then checks only tables, once:** the 0 to 99 words, the connector list, and the lexicon entries flagged `needsNativeCheck`. They do not read every video.

## Consequences
- Tests: `story-closed-world-indic.test.ts` (60 tests: digits and grouping, Hindi and Nepali words and spellings, English scale words, the round trip in five modes, the word table, a Hindi story through the check, and the connector guard). Three rows of `story-closed-world.test.ts` change on purpose: a lone "hundred" is now 100, "Two. Hundred" is 2 and 100, and "5 hundred" is 500. Mutation score of `story-closed-world.ts` is 94.71; the survivors are equivalent (labels that no branch reads, scale words that the translit table sets again, and guards that are always true).
- `claimNumbers` uses the same reader, so a claim's text is read the same way.

## For the owner
Accept or reject this ADR, and say whether the engine may download an offline speech recogniser for the voice round trip (step 1).
