import * as three from "three";
import { createHost, type Anchor2d } from "./host";
import { PROCEDURAL, proceduralById } from "./registry";
import { localSeconds, storyTimeline, type StoryAct } from "./story-timeline";

/**
 * The browser entry (ADR 0122): bundled into one script that the story page loads only when a story has an `object3d` visual. It puts one
 * global, `ObjectCore`, on the page. `createStoryObject` makes one 3D object on a canvas; `draw(T)` draws it at a time T of the video (in
 * milliseconds) and returns where each part's label point falls on the canvas. Nothing runs until the page asks.
 */
export interface StoryObject {
  parts: readonly string[];
  draw(T: number): Record<string, Anchor2d>;
  anchors2d(): Record<string, Anchor2d>;
  dispose(): void;
}

export function createStoryObject(canvas: HTMLCanvasElement, w: number, h: number, objectId: string, acts: StoryAct[], inMs: number): StoryObject {
  const def = proceduralById(objectId);
  if (!def) throw new Error("object-core has no such object");
  const renderer = new three.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); // the page is drawn at 1920 by 1080 in every render profile, so the canvas is in page pixels
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x000000, 0);
  renderer.localClippingEnabled = true;
  const host = createHost(three, renderer, def, { w, h });
  const { log, scene } = storyTimeline(acts, inMs, def.parts);
  return {
    parts: def.parts,
    draw(T) {
      host.draw(log, scene, localSeconds(T, inMs));
      return host.anchors2d();
    },
    anchors2d: () => host.anchors2d(),
    dispose() {
      host.dispose();
      renderer.dispose();
    },
  };
}

(globalThis as unknown as { ObjectCore: unknown }).ObjectCore = { createStoryObject, objects: Object.fromEntries(PROCEDURAL.map((d) => [d.id, [...d.parts]])) };
