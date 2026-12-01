import { describe, expect, it } from "vitest";
import { MOLECULES, moleculeById, partsOf } from "../src/molecules";

/**
 * Chemistry checks on the tables themselves, before anything is drawn: every atom has the number of bonds its element makes, every bond is a
 * plausible length for its pair of elements, no two atoms overlap, and the table is one connected molecule. Positions come from standard bond
 * lengths and angles; these tests are what stops a typo in a table from becoming a wrong picture.
 */
const VALENCE = { H: 1, O: 2, N: 3, C: 4 } as const;
/** Plausible bond length ranges in angstroms, by pair of elements and bond order. */
const LENGTH: Record<string, [number, number]> = {
  "C-C1": [1.4, 1.56], "C-O1": [1.3, 1.5], "C-O2": [1.1, 1.3], "C-H1": [1.0, 1.15], "H-O1": [0.9, 1.0], "H-N1": [0.95, 1.05], "O-O2": [1.15, 1.3], "H-H1": [0.7, 0.8], // keys are the two elements in alphabetical order, then the bond order
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const key = (x: string, y: string, order: number) => `${[x, y].sort().join("-")}${order}`;

describe.each(MOLECULES.map((m) => [m.id, m] as const))("molecule table: %s", (_id, m) => {
  it("gives every atom the number of bonds its element makes", () => {
    const used = m.atoms.map(() => 0);
    for (const b of m.bonds) {
      used[b.a] += b.order;
      used[b.b] += b.order;
    }
    m.atoms.forEach((a, i) => expect(used[i], `${m.id}: ${a.el} atom ${i}`).toBe(VALENCE[a.el]));
  });

  it("has a plausible length for every bond, and no two atoms on top of each other", () => {
    for (const b of m.bonds) {
      const range = LENGTH[key(m.atoms[b.a].el, m.atoms[b.b].el, b.order)];
      expect(range, `${m.id}: no expected length for ${m.atoms[b.a].el}-${m.atoms[b.b].el} order ${b.order}`).toBeDefined();
      const [lo, hi] = range;
      const d = dist(m.atoms[b.a].at, m.atoms[b.b].at);
      expect(d, `${m.id}: ${m.atoms[b.a].el}-${m.atoms[b.b].el} bond of order ${b.order} is ${d.toFixed(3)}`).toBeGreaterThanOrEqual(lo);
      expect(d).toBeLessThanOrEqual(hi);
    }
    for (let i = 0; i < m.atoms.length; i++) for (let j = i + 1; j < m.atoms.length; j++) expect(dist(m.atoms[i].at, m.atoms[j].at), `${m.id}: atoms ${i} and ${j}`).toBeGreaterThan(0.7);
  });

  it("is one connected molecule, and names its parts as the elements it has plus the bonds", () => {
    const seen = new Set([0]);
    for (let n = 0; n < m.atoms.length; n++) for (const b of m.bonds) if (seen.has(b.a) || seen.has(b.b)) (seen.add(b.a), seen.add(b.b));
    expect(seen.size).toBe(m.atoms.length);
    expect(partsOf(m).at(-1)).toBe("bonds");
    expect(new Set(partsOf(m)).size).toBe(partsOf(m).length);
  });
});

describe("glucose is the right molecule", () => {
  const g = moleculeById("glucose")!;
  const count = (el: string) => g.atoms.filter((a) => a.el === el).length;

  it("is C6H12O6 with 24 single bonds", () => {
    expect([count("C"), count("H"), count("O")]).toEqual([6, 12, 6]);
    expect(g.bonds).toHaveLength(24);
    expect(g.bonds.every((b) => b.order === 1)).toBe(true);
  });

  it("has a ring of five carbons and one oxygen, and no other ring", () => {
    // the ring: follow bonds among the six heavy ring atoms (the first five carbons and the ring oxygen)
    const heavy = g.atoms.map((a, i) => (a.el === "H" ? -1 : i)).filter((i) => i >= 0);
    const adj = new Map<number, number[]>(heavy.map((i) => [i, []]));
    for (const b of g.bonds) if (adj.has(b.a) && adj.has(b.b)) (adj.get(b.a)!.push(b.b), adj.get(b.b)!.push(b.a));
    // one ring means: heavy atoms minus heavy-heavy bonds is exactly one short of a tree (bonds = atoms)
    const heavyBonds = g.bonds.filter((b) => adj.has(b.a) && adj.has(b.b)).length;
    expect(heavyBonds).toBe(heavy.length); // atoms = bonds -> exactly one ring
    // the ring holds exactly one oxygen and five carbons: peel off atoms with one heavy neighbour until only the ring is left
    const left = new Set(heavy);
    for (let changed = true; changed; ) {
      changed = false;
      for (const i of [...left]) if ([...adj.get(i)!].filter((j) => left.has(j)).length <= 1) (left.delete(i), (changed = true));
    }
    expect([...left].map((i) => g.atoms[i].el).sort().join("")).toBe("CCCCCO");
  });

  it("is a chair: the ring atoms alternate above and below the ring's middle plane", () => {
    const ring = g.atoms.map((a, i) => ({ a, i })).filter(({ a }) => a.el !== "H");
    const first6 = ring.slice(0, 6); // C1 to C5 then O5, in order
    const z = first6.map(({ a }) => a.at[2]);
    z.forEach((v, k) => expect(Math.sign(v), `ring atom ${k}`).toBe(k % 2 === 0 ? -1 : 1));
  });
});
