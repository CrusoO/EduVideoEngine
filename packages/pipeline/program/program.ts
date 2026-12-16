import { z } from "zod";
import { findPersonalData, findSecrets } from "@eve/safety";
import { validateBundle } from "@eve/schema";

/**
 * A program (ADR 0128): one verified topic taught by several ordinary lessons, with a short diagnosis that says which to play. The diagnosis is three or so questions whose wrong
 * answers are each tagged with a misconception; a path maps a misconception to a lesson. The host asks the questions on the device and plays the lesson the program names.
 * The engine only checks the file and the lessons it names. Nothing here touches a lesson bundle, its hashes, the resolver, the clock, or language gating.
 * Pure code: no file is read (scripts/program-check.ts reads them), no model, no clock.
 */

/** The path no misconception leads to: played when the answers show none, or none the program knows. */
export const DEFAULT_PATH = "default";

/**
 * The schema is built by a function, not once at load: a schema made at load is code that runs before any test does, and a mutation test cannot tell whether a test notices a change to it.
 * It is small, so building it for each check costs nothing that matters.
 */
function programSchema() {
  const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, "ids are letters, digits and _ . -");
  const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
  const locale = z.string().regex(/^[a-z]{2,3}-[A-Z]{2}$/);
  const text = (max: number) => z.string().min(1).max(max);
  const LessonRef = z.object({ bundleId: id, bundleHash: hex64 }).strict();
  const Option = z.object({ id, text: text(160), correct: z.boolean(), misconceptionId: id.optional() }).strict();
  const Item = z.object({ id, question: text(280), options: z.array(Option).min(2).max(6) }).strict();
  const Path = z
    .object({
      misconceptionId: id.or(z.literal(DEFAULT_PATH)),
      /** one lesson for each language of the program */
      lessons: z.record(locale, LessonRef),
      /** the think-first ladder of this path: hints in order, shown only after the learner has tried; data for the host */
      rungs: z.array(text(200)).max(5).optional(),
    })
    .strict();
  return z
    .object({
      kind: z.literal("program"),
      version: z.literal(1),
      id,
      topic: text(120),
      locales: z.array(locale).min(1).max(8),
      diagnosis: z.array(Item).min(1).max(5),
      paths: z.array(Path).min(1).max(12),
    })
    .strict();
}
export type Program = z.infer<ReturnType<typeof programSchema>>;
export const Program = {
  safeParse: (input: unknown) => programSchema().safeParse(input),
  parse: (input: unknown): Program => programSchema().parse(input),
};

/** What the checker is given for each lesson a program names: the bundle, and the build report that says whether it passed the gates. */
export type ProgramLesson = { bundle: unknown; report?: { assurance?: { passes?: boolean; verified?: boolean | null } }; bytes?: number };
export type ProgramProblem = {
  code:
    | "schema"
    | "duplicate_id"
    | "no_correct_option"
    | "many_correct_options"
    | "wrong_option_untagged"
    | "correct_option_tagged"
    | "no_path"
    | "no_default_path"
    | "orphan_path"
    | "duplicate_path"
    | "missing_locale"
    | "unknown_locale"
    | "lesson_missing"
    | "lesson_invalid"
    | "hash_mismatch"
    | "locale_mismatch"
    | "gates_not_passed"
    | "over_budget"
    | "personal_data";
  message: string;
  path?: string;
};

export const PROGRAM_LESSON_BUDGET_BYTES = 2_000_000;

/** Every way a program can be wrong. `lessons` maps a bundle id to what the host has for it. An empty list means the program may be used. */
export function checkProgram(input: unknown, lessons: ReadonlyMap<string, ProgramLesson>, budgetBytes: number = PROGRAM_LESSON_BUDGET_BYTES): ProgramProblem[] {
  const parsed = Program.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((i) => ({ code: "schema" as const, path: i.path.join("."), message: i.message }));
  const p = parsed.data;
  const out: ProgramProblem[] = [];
  const bad = (code: ProgramProblem["code"], message: string, path?: string): void => void out.push({ code, message, ...(path === undefined ? {} : { path }) });

  // no personal data or secret in anything a learner would be shown
  // each text is scanned on its own: two texts side by side are not one number
  const shown = [p.topic, ...p.diagnosis.flatMap((d) => [d.question, ...d.options.map((o) => o.text)]), ...p.paths.flatMap((x) => x.rungs ?? [])];
  for (const t of shown) for (const f of [...findPersonalData(t), ...findSecrets(t)]) bad("personal_data", `the program text holds a ${f.kind}`);

  // the diagnosis: ids are unique, each question has one right answer, each wrong answer names the misconception it shows
  const itemIds = new Set<string>();
  const taught = new Set<string>();
  for (const d of p.diagnosis) {
    if (itemIds.has(d.id)) bad("duplicate_id", `question ${d.id} appears twice`, `diagnosis.${d.id}`);
    itemIds.add(d.id);
    const optionIds = new Set<string>();
    for (const o of d.options) {
      if (optionIds.has(o.id)) bad("duplicate_id", `option ${o.id} appears twice in question ${d.id}`, `diagnosis.${d.id}.${o.id}`);
      optionIds.add(o.id);
      if (!o.correct && o.misconceptionId === undefined) bad("wrong_option_untagged", `the wrong answer ${o.id} of question ${d.id} names no misconception`, `diagnosis.${d.id}.${o.id}`);
      if (o.correct && o.misconceptionId !== undefined) bad("correct_option_tagged", `the right answer ${o.id} of question ${d.id} names a misconception`, `diagnosis.${d.id}.${o.id}`);
      if (o.misconceptionId !== undefined) taught.add(o.misconceptionId);
    }
    const right = d.options.filter((o) => o.correct).length;
    if (right === 0) bad("no_correct_option", `question ${d.id} has no right answer`, `diagnosis.${d.id}`);
    if (right > 1) bad("many_correct_options", `question ${d.id} has ${right} right answers`, `diagnosis.${d.id}`);
  }

  // the paths: one for each misconception the diagnosis can show, one default, none for a misconception that cannot be shown
  const seen = new Set<string>();
  for (const x of p.paths) {
    if (seen.has(x.misconceptionId)) bad("duplicate_path", `two paths for ${x.misconceptionId}`, `paths.${x.misconceptionId}`);
    seen.add(x.misconceptionId);
    if (x.misconceptionId !== DEFAULT_PATH && !taught.has(x.misconceptionId)) bad("orphan_path", `the path for ${x.misconceptionId} can never be chosen: no answer shows it`, `paths.${x.misconceptionId}`);
  }
  for (const m of [...taught].sort()) if (!seen.has(m)) bad("no_path", `no path for the misconception ${m}`, `paths.${m}`);
  if (!seen.has(DEFAULT_PATH)) bad("no_default_path", "there is no default path", "paths.default");

  // the lessons: each path has one for each language, it exists, it is the lesson the hash names, it is valid, and it passed the same gates
  const have = new Set(p.locales);
  for (const x of p.paths) {
    for (const l of Object.keys(x.lessons)) if (!have.has(l)) bad("unknown_locale", `path ${x.misconceptionId} names a lesson in ${l}, which is not a language of the program`, `paths.${x.misconceptionId}.${l}`);
    for (const l of p.locales) {
      const where = `paths.${x.misconceptionId}.${l}`;
      const ref = x.lessons[l];
      if (!ref) {
        bad("missing_locale", `path ${x.misconceptionId} has no lesson in ${l}`, where);
        continue;
      }
      const lesson = lessons.get(ref.bundleId);
      if (!lesson) {
        bad("lesson_missing", `path ${x.misconceptionId} names the lesson ${ref.bundleId}, which was not given`, where);
        continue;
      }
      const v = validateBundle(lesson.bundle);
      if (!v.ok) {
        bad("lesson_invalid", `the lesson ${ref.bundleId} is not a valid bundle: ${v.issues[0]?.path ?? ""} ${v.issues[0]?.message ?? ""}`.trim(), where);
        continue;
      }
      const b = lesson.bundle as { hashes: { bundle: string }; locale: string };
      if (b.hashes.bundle !== ref.bundleHash) bad("hash_mismatch", `the lesson ${ref.bundleId} is not the one the program names (its hash differs)`, where);
      if (b.locale !== l) bad("locale_mismatch", `the lesson ${ref.bundleId} is in ${b.locale}, the path says ${l}`, where);
      if (lesson.report?.assurance?.passes !== true || lesson.report.assurance.verified === false) bad("gates_not_passed", `the lesson ${ref.bundleId} has no build report that says it passed the gates`, where);
      if (lesson.bytes !== undefined && lesson.bytes > budgetBytes) bad("over_budget", `the lesson ${ref.bundleId} is ${lesson.bytes} bytes; the budget is ${budgetBytes}`, where);
    }
  }
  return out;
}

export type PathChoice = { path: string; reason: "all_correct" | "unknown_answer" | "misconception" };

/**
 * The path a set of answers leads to; the host may use this or its own rule, and the tests below fix this one. A wrong answer shows its misconception; the most shown
 * misconception wins, and a tie goes to the one shown first, in the order of the questions. No wrong answer: the default path. An answer that is not one of the options is
 * ignored (a skipped or damaged question), and if nothing else shows a misconception the default path is chosen.
 */
export function choosePath(program: Program, answers: Readonly<Record<string, string>>): PathChoice {
  const shown: string[] = [];
  let unknown = false;
  for (const d of program.diagnosis) {
    const a = answers[d.id];
    if (a === undefined) continue;
    const o = d.options.find((x) => x.id === a);
    if (!o) unknown = true;
    else if (!o.correct && o.misconceptionId !== undefined) shown.push(o.misconceptionId);
  }
  if (shown.length === 0) return { path: DEFAULT_PATH, reason: unknown ? "unknown_answer" : "all_correct" };
  const count = new Map<string, number>();
  for (const m of shown) count.set(m, (count.get(m) ?? 0) + 1);
  const best = Math.max(...count.values());
  return { path: shown.find((m) => count.get(m) === best)!, reason: "misconception" };
}
