/**
 * Checks a program file against the lessons it names (ADR 0128): pnpm program:check <program.json> <lessons folder>
 * The lessons folder holds one folder for each lesson as the lesson build writes them (`<bundle id>/lesson.json`, `report.json`, `voice/`).
 * Prints every problem and exits 1 if there is one. No model, no network, nothing written.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { Program, checkProgram, lessonFolderName, type ProgramLesson } from "../packages/pipeline";

const [programFile, lessonsDir] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!programFile || !lessonsDir || !existsSync(programFile) || !existsSync(lessonsDir)) {
  console.error("usage: program-check.ts <program.json> <lessons folder>");
  process.exit(2);
}
const input: unknown = JSON.parse(readFileSync(resolve(programFile), "utf8"));
const folderBytes = (dir: string): number => readdirSync(dir).reduce((n, f) => (statSync(join(dir, f)).isDirectory() ? n + folderBytes(join(dir, f)) : n + statSync(join(dir, f)).size), 0);

// read only the lessons the program names; a name that is not there is reported by the check as a missing lesson
const lessons = new Map<string, ProgramLesson>();
const parsed = Program.safeParse(input);
if (parsed.success) {
  for (const p of parsed.data.paths) {
    for (const ref of Object.values(p.lessons)) {
      const dir = join(resolve(lessonsDir), lessonFolderName(ref.bundleId));
      if (lessons.has(ref.bundleId) || !existsSync(join(dir, "lesson.json"))) continue;
      const report = existsSync(join(dir, "report.json")) ? (JSON.parse(readFileSync(join(dir, "report.json"), "utf8")) as ProgramLesson["report"]) : undefined;
      lessons.set(ref.bundleId, { bundle: JSON.parse(readFileSync(join(dir, "lesson.json"), "utf8")), ...(report ? { report } : {}), bytes: folderBytes(dir) });
    }
  }
}
const problems = checkProgram(input, lessons);
if (problems.length === 0) {
  console.log(`program ok: ${lessons.size} lesson(s), every path passes the same checks`);
} else {
  for (const p of problems) console.error(`  ${p.code}${p.path ? ` (${p.path})` : ""}: ${p.message}`);
  process.exit(1);
}
