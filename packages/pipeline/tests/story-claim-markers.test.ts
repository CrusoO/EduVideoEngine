import { describe, expect, it } from "vitest";
import { CLAIM_ID_RE, closedWorldCheck, normalisePhrase, placeStory, sanitizeStory } from "../index";

const storyOf = (...sentences: string[]) => sanitizeStory({ title: "Markers", scenes: [{ role: "hook", heading: "H", sentences, visuals: [] }] });

describe("[claim id] and [link] markers (ADR 0126)", () => {
  it("reads a claim marker at the end of a sentence and takes it out of the spoken text", () => {
    const s = storyOf("A pendulum swings back and forth. [claim pend.swing]").story!.scenes[0]!.sentences[0]!;
    expect(s).toEqual({ text: "A pendulum swings back and forth.", ref: "pend.swing" });
  });
  it("reads a link marker", () => {
    expect(storyOf("Now watch this. [link]").story!.scenes[0]!.sentences[0]).toEqual({ text: "Now watch this.", link: true });
  });
  it("reads the markers in any order together with the delivery markers", () => {
    const a = storyOf("It swings. [claim a.b] [pause 1s] [slow]").story!.scenes[0]!.sentences[0]!;
    const b = storyOf("It swings. [slow] [pause 1s] [claim a.b]").story!.scenes[0]!.sentences[0]!;
    expect(a).toEqual({ text: "It swings.", ref: "a.b", pauseMs: 1000, pace: "slow" });
    expect(b).toEqual(a);
  });
  it("is not case sensitive about the word claim, and keeps the id as written", () => {
    expect(storyOf("It swings. [CLAIM Quad.Fac-1_x]").story!.scenes[0]!.sentences[0]).toEqual({ text: "It swings.", ref: "Quad.Fac-1_x" });
  });
  it("leaves a marker with a messy id in the text, where the closed-world check will find no marker", () => {
    for (const bad of ["[claim a b]", "[claim]", "[claim .x]", "[claim a/b]", `[claim ${"x".repeat(81)}]`]) {
      const s = storyOf(`It swings. ${bad}`).story!.scenes[0]!.sentences[0]!;
      expect(s.ref).toBeUndefined();
      expect(s.text).toContain("[claim");
    }
  });
  it("accepts exactly the ids the closed-world check accepts", () => {
    for (const id of ["a", "a.b", "A-1_x", "x".repeat(80)]) {
      expect(CLAIM_ID_RE.test(id)).toBe(true);
      expect(storyOf(`It swings. [claim ${id}]`).story!.scenes[0]!.sentences[0]!.ref).toBe(id);
    }
  });
  it("refuses a story whose claim id is personal data, because the id is scanned with the rest of the text", () => {
    const r = sanitizeStory({ title: "Marker title", scenes: [{ role: "hook", heading: "H", sentences: ["It swings. [claim 9876543210]"], visuals: [] }] });
    expect(r.story).toBeNull();
    expect(r.notes.join(" ")).toBe("the story holds personal data or a secret (phone number)");
  });
  it("does not read an email address as an id: it stays in the text, where the same scan refuses it", () => {
    const r = sanitizeStory({ title: "Marker title", scenes: [{ role: "hook", heading: "H", sentences: ["It swings. [claim x@y.com]"], visuals: [] }] });
    expect(r.story).toBeNull();
    expect(r.notes.join(" ")).toBe("the story holds personal data or a secret (email address)");
  });
  it("carries ref and link into the placed story", () => {
    const { story } = storyOf("Now watch this. [link]", "A pendulum swings. [claim pend.swing]", "Plain sentence.");
    const placed = placeStory(story!, [[1000, 1000, 1000]]);
    expect(placed.scenes[0]!.sentences.map((s) => ({ ref: s.ref, link: s.link }))).toEqual([{ ref: undefined, link: true }, { ref: "pend.swing", link: undefined }, { ref: undefined, link: undefined }]);
    expect("ref" in placed.scenes[0]!.sentences[2]!).toBe(false);
    expect("link" in placed.scenes[0]!.sentences[2]!).toBe(false);
  });
  it("leaves a story with no marker exactly as it was: no new key on any sentence", () => {
    const { story } = storyOf("First sentence. [pause]", "Second sentence.");
    expect(JSON.stringify(story!.scenes[0]!.sentences)).toBe('[{"text":"First sentence.","pauseMs":600},{"text":"Second sentence."}]');
    const placed = placeStory(story!, [[1000, 1000]]);
    expect(Object.keys(placed.scenes[0]!.sentences[0]!).sort()).toEqual(["durMs", "pauseMs", "startMs", "text"]);
  });
  it("feeds the closed-world check straight from a placed story", () => {
    const { story } = storyOf("Now watch this. [link]", "A pendulum swings. [claim pend.swing]");
    const placed = placeStory(story!, [[1000, 1000]]);
    const claims = new Map([["pend.swing", { id: "pend.swing", approved: true, numbers: [] }]]);
    expect(closedWorldCheck(placed, claims, new Set([normalisePhrase("Now watch this.")])).ok).toBe(true);
    expect(closedWorldCheck(placed, new Map(), new Set()).failures.map((f) => f.check)).toEqual(["link_not_allowed", "unknown_claim", "claim_share"]);
  });
});
