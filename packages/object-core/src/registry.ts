import type * as T from "three";
import { EYE_PARTS, buildEye } from "./eye3d";
import { KIDNEY_PARTS, buildKidney } from "./kidney3d";
import { NEURON_PARTS, buildNeuron } from "./neuron3d";
import { ANIMAL_CELL_PARTS, buildAnimalCell, buildPlantCell, PLANT_CELL_PARTS } from "./cells3d";
import { buildHeart, HEART_PARTS } from "./heart3d";
import { buildLungs, LUNG_PARTS } from "./lungs3d";
import { MOLECULES, buildMolecule, partsOf } from "./molecules";
import { SOLIDS, buildSolid, solidParts } from "./solids";
import type { BuiltObject, Palette } from "./types";

/**
 * Objects built by code from maths, not from a handful of shapes. They are checked and shown like library objects (same scene, same
 * parts, same actions), but their geometry is richer and realistic. A scene names one by its id; nothing a model writes becomes geometry.
 */
export interface ProceduralDef {
  id: string;
  /** The part ids a scene may name. */
  parts: readonly string[];
  /** Starting turn of the object, in degrees (yaw, pitch). */
  view: [number, number];
  build: (three: typeof T, palette: Palette) => BuiltObject;
}

export const PROCEDURAL: ProceduralDef[] = [
  { id: "heart", parts: HEART_PARTS, view: [-14, 6], build: buildHeart },
  { id: "lungs", parts: LUNG_PARTS, view: [-10, 4], build: buildLungs },
  { id: "neuron", parts: NEURON_PARTS, view: [-20, 12], build: buildNeuron },
  { id: "kidney", parts: KIDNEY_PARTS, view: [-25, 10], build: buildKidney },
  { id: "eye", parts: EYE_PARTS, view: [-42, 12], build: buildEye },
  { id: "plant-cell", parts: PLANT_CELL_PARTS, view: [-22, 14], build: buildPlantCell },
  { id: "animal-cell", parts: ANIMAL_CELL_PARTS, view: [-22, 14], build: buildAnimalCell },
  // solid shapes from maths (scene/solids.ts)
  ...SOLIDS.map((s) => ({ id: s.id, parts: solidParts(s), view: s.view, build: (three: typeof T, palette: Palette) => buildSolid(three, s, palette) })),
  // molecules: one builder, one short table of atoms and bonds each (scene/molecules.ts)
  ...MOLECULES.map((m) => ({ id: m.id, parts: partsOf(m), view: m.view, build: (three: typeof T, palette: Palette) => buildMolecule(three, m, palette) })),
];

export function proceduralById(id: string): ProceduralDef | undefined {
  return PROCEDURAL.find((p) => p.id === id);
}
