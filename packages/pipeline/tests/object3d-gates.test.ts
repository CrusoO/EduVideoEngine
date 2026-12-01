import { describe, expect, it } from "vitest";
import { sanitizeStory } from "../index";
import { nounAtCueFailures } from "../job/story-gates";
import { placeStory } from "../job/story";

/**
 * The strict gate "every noun with a drawn prop is on screen when its sentence starts" (ADR 0118) counts a 3D object as the drawn thing for a
 * noun its own id names (ADR 0122): a heart for "heart", a plant cell for "cell". A different object never stands in for the noun.
 */
const story = (sentence: string, visual: Record<string, unknown>) => {
  const { story: s } = sanitizeStory({ title: "A title", scenes: [{ heading: "h", sentences: [sentence], visuals: [{ in: { s: 0 }, ...visual }] }] });
  expect(s, "the fixture story must be valid").not.toBeNull();
  return placeStory(s!, [[3000]]);
};

describe("a 3D object and the noun gate", () => {
  it("is the drawn heart for a sentence that names the heart", () => {
    expect(nounAtCueFailures(story("Blood returns to the heart.", { kind: "object3d", object: "heart", area: "A1:C3" }))).toEqual([]);
  });

  it("is the drawn cell for a sentence that names a cell, whichever cell it is", () => {
    for (const object of ["plant-cell", "animal-cell"]) expect(nounAtCueFailures(story("Look inside the cell.", { kind: "object3d", object, area: "A1:C3" })), object).toEqual([]);
  });

  it("never stands in for a different noun: lungs are not a heart", () => {
    const failures = nounAtCueFailures(story("Blood returns to the heart.", { kind: "object3d", object: "lungs", area: "A1:C3" }));
    expect(failures).toHaveLength(1);
    expect(failures[0]!.message).toMatch(/names a heart/);
  });

  it("changes nothing for a story with no 3D object: the noun still needs its prop", () => {
    expect(nounAtCueFailures(story("Blood returns to the heart.", { kind: "circle", cx: 50, cy: 20, r: 5 }))).toHaveLength(1);
    expect(nounAtCueFailures(story("Blood returns to the heart.", { kind: "prop", name: "heart", cx: 50, cy: 20, size: 20 }))).toEqual([]);
  });
});
