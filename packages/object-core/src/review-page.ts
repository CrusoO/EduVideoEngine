import * as three from "three";
import { createHost, type Host } from "./host";
import { PROCEDURAL, proceduralById } from "./registry";
import { STRUCTURE } from "./structure-check";
import { CORE_VERSION } from "./types";
import { REVIEW_FORMAT, factsHash, type ReviewFile, type Verdict } from "./review";
import { storyTimeline } from "./story-timeline";

/**
 * The reviewer page (one HTML file, no network). A volunteer picks an object, turns it with the mouse or the arrow keys, reads each written
 * fact, and marks it Right, Wrong or Not sure. "Download my review" saves one small JSON file; nothing is sent anywhere. The facts shown are
 * the same facts the build checks the mesh against, so a Right is a person agreeing that the written fact is true of the real thing.
 */
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const words = (id: string) => id.replace(/-/g, " ");
const store = {
  get: (k: string): string => {
    try { return localStorage.getItem(k) ?? ""; } catch { return ""; }
  },
  set: (k: string, v: string) => {
    try { localStorage.setItem(k, v); } catch { /* a private window remembers nothing; the page still works */ }
  },
};

const ids = PROCEDURAL.map((d) => d.id).filter((id) => STRUCTURE[id]);
const marks: Record<string, Record<number, { verdict: Verdict; note: string }>> = {};
try { Object.assign(marks, JSON.parse(store.get("object-review-marks") || "{}")); } catch { /* start clean */ }
let current = "";
let host: Host | null = null;
let renderer: three.WebGLRenderer | null = null;
let dirty = true;
let timeline = storyTimeline([], 0, []);

function show(id: string) {
  current = id;
  host?.dispose();
  const def = proceduralById(id)!;
  const canvas = $("view") as HTMLCanvasElement;
  if (!renderer) {
    renderer = new three.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(1);
    renderer.setSize(canvas.width, canvas.height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.localClippingEnabled = true;
  }
  host = createHost(three, renderer, def, { w: canvas.width, h: canvas.height });
  timeline = storyTimeline([], 0, def.parts);
  dirty = true;
  renderList();
}

function glowFor(rule: { a: string; b?: string; center?: string; within?: string[] }) {
  const parts = [rule.a, rule.b, rule.center, ...(rule.within ?? [])].filter((x): x is string => !!x);
  host?.setGlow(parts.filter((p) => host!.parts.includes(p)));
  dirty = true;
}

function renderList() {
  const facts = STRUCTURE[current]!;
  const mine = (marks[current] ??= {});
  $("title").textContent = words(current);
  $("hash").textContent = factsHash(facts.rules).slice(0, 10);
  const ul = $("facts");
  ul.textContent = "";
  facts.rules.forEach((rule, n) => {
    const li = document.createElement("li");
    li.className = "fact";
    const p = document.createElement("p");
    p.textContent = rule.fact;
    li.append(p);
    const row = document.createElement("div");
    row.className = "row";
    const note = document.createElement("input");
    note.type = "text";
    note.maxLength = 500;
    note.placeholder = "Note or source (optional)";
    note.value = mine[n]?.note ?? "";
    note.setAttribute("aria-label", "Note for fact " + (n + 1));
    const set = (verdict: Verdict) => {
      mine[n] = { verdict, note: note.value };
      store.set("object-review-marks", JSON.stringify(marks));
      renderList();
    };
    for (const [v, label] of [["right", "Right"], ["wrong", "Wrong"], ["unsure", "Not sure"]] as const) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.className = "v " + v + (mine[n]?.verdict === v ? " on" : "");
      b.setAttribute("aria-pressed", String(mine[n]?.verdict === v));
      b.addEventListener("click", () => set(v));
      row.append(b);
    }
    note.addEventListener("change", () => {
      if (mine[n]) {
        mine[n]!.note = note.value;
        store.set("object-review-marks", JSON.stringify(marks));
      }
    });
    row.append(note);
    li.append(row);
    li.addEventListener("mouseenter", () => glowFor(rule));
    li.addEventListener("focusin", () => glowFor(rule));
    li.addEventListener("mouseleave", () => {
      host?.setGlow([]);
      dirty = true;
    });
    ul.append(li);
  });
  $("progress").textContent = Object.keys(mine).length + " of " + facts.rules.length + " facts marked";
}

function download() {
  const name = ($("name") as HTMLInputElement).value.trim();
  const role = ($("role") as HTMLInputElement).value.trim();
  const contact = ($("contact") as HTMLInputElement).value.trim();
  const msg = $("msg");
  const mine = marks[current] ?? {};
  if (!name || !role) {
    msg.textContent = "Please write your name and what you teach or study (for example: Class 10 biology teacher).";
    return;
  }
  if (!Object.keys(mine).length) {
    msg.textContent = "Mark at least one fact first.";
    return;
  }
  const facts = STRUCTURE[current]!;
  const review: ReviewFile = {
    format: REVIEW_FORMAT,
    objectId: current,
    factsHash: factsHash(facts.rules),
    coreVersion: CORE_VERSION,
    reviewer: { name, role, ...(contact ? { contact } : {}) },
    date: new Date().toISOString().slice(0, 10),
    verdicts: Object.entries(mine)
      .map(([n, v]) => ({ n: Number(n), verdict: v.verdict, ...(v.note.trim() ? { note: v.note.trim() } : {}) }))
      .sort((a, b) => a.n - b.n),
  };
  const blob = new Blob([JSON.stringify(review, null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "review-" + current + "-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + review.date + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
  const left = facts.rules.length - review.verdicts.length;
  msg.textContent = "Saved. Please send that file back to the person who gave you this page." + (left ? " (" + left + " unmarked, which will not count as Right.)" : "");
}

function init() {
  const pick = $("pick") as HTMLSelectElement;
  for (const id of ids) pick.add(new Option(words(id), id));
  pick.addEventListener("change", () => show(pick.value));
  for (const f of ["name", "role", "contact"]) {
    const el = $(f) as HTMLInputElement;
    el.value = store.get("object-review-" + f);
    el.addEventListener("input", () => store.set("object-review-" + f, el.value));
  }
  $("save").addEventListener("click", download);
  const canvas = $("view") as HTMLCanvasElement;
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointerup", () => (drag = null));
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || !host) return;
    host.turn((e.clientX - drag.x) * 0.01, (e.clientY - drag.y) * 0.01);
    drag = { x: e.clientX, y: e.clientY };
    dirty = true;
  });
  canvas.addEventListener("keydown", (e) => {
    const k: Record<string, [number, number]> = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] };
    const d = k[e.key];
    if (d && host) {
      host.turn(d[0], d[1]);
      dirty = true;
      e.preventDefault();
    }
  });
  const loop = () => {
    if (dirty && host) {
      dirty = false;
      host.draw(timeline.log, timeline.scene, 10);
    }
    requestAnimationFrame(loop);
  };
  show(ids[0]!);
  loop();
}
init();
