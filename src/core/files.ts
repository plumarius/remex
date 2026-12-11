// The coach's files in REMEX_DIR. The coach writes them; remex names them.
//
//   days/2026-12-09.md   the plan of the day under "## Plan", the developer's energy
//                        under "## Energy", and the record of the day from /close
//                        under "## What happened" and after
//   now.md               the one thing the developer works toward now: done when, next
//                        step, decisions
//   done.md              each Now that was finished, one line each
//   later.md             paused Nows and ideas for later
//   projects/honk.md     where the project is going: destination, out of scope, decisions
//   proposals/honk.json  what the coach wants created on GitHub for the project (see proposal.ts)
//   me.md                the developer's own notes about themselves, which remex puts
//                        in the coach's system prompt at the start
//   status.json          { "2026-12-09": "open" }: which days the coach opened, and
//                        which left-open days it offered to close

import type { Day } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";

/**
 * Where a day stands. "new": the coach has not opened it yet. "open": the
 * coach opened it with the plan question. "close offered": a later opening
 * offered to close it, so no opening offers it again.
 */
export type DayStatus = "new" | "open" | "close offered";

/** The day's file, relative to REMEX_DIR: "days/2026-12-09.md". */
export function dayFile(day: Day): string {
  return `days/${day}.md`;
}

/**
 * The newest day file in `names` (the file names in days/) before `day`.
 *
 *   lastDayBefore(["2026-12-07.md", "2026-12-09.md", "notes.md"], "2026-12-09") -> "days/2026-12-07.md"
 */
export function lastDayBefore(names: readonly string[], day: Day): string | null {
  const last = daysIn(names, ".md").filter((d) => d < day).at(-1);
  return last === undefined ? null : dayFile(last);
}

/**
 * The days that `names` (file names) are named after, oldest first:
 *
 *   daysIn(["2026-12-09.jsonl", "2026-12-07.jsonl", "running.json"], ".jsonl") -> ["2026-12-07", "2026-12-09"]
 */
export function daysIn(names: readonly string[], extension: string): Day[] {
  // "2026-12-07" sorts by date as text.
  return names
    .filter((name) => name.endsWith(extension) && /^\d{4}-\d{2}-\d{2}$/.test(name.slice(0, -extension.length)))
    .map((name) => name.slice(0, -extension.length) as Day)
    .sort();
}

/** The Now: the one thing the developer works toward, relative to REMEX_DIR. */
export const NOW_FILE = "now.md";

/** What remex reads in now.md: the Now's project and its next step, on one line. */
export interface NowStep {
  /** The name before the colon on the line after "# Now", or null when that line has none. */
  project: string | null;
  step: string;
}

/**
 * The Now's project and next step, from the text of now.md, or null when it
 * has no next step:
 *
 *   nowStep("# Now\nfowl: Euler 1 to 10\n\n## Next step\nAdd the modulo\noperator.") -> { project: "fowl", step: "Add the modulo operator." }
 */
export function nowStep(markdown: string): NowStep | null {
  const next = partOf(markdown, "Next step");
  if (next === null) return null;
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === "# Now");
  const title = start === -1 ? undefined : lines.slice(start + 1).find((line) => line.trim() !== "");
  return { project: title === undefined || title.startsWith("#") ? null : nameBefore(title), step: next.split(/\s+/).join(" ") };
}

/** "fowl" in "fowl: Euler 1 to 10", or null with nothing before a colon. */
function nameBefore(line: string): string | null {
  const name = line.split(":")[0]?.trim() ?? "";
  return line.includes(":") && name !== "" ? name : null;
}

/** The developer's notes about themselves, relative to REMEX_DIR. */
export const NOTES_FILE = "me.md";

/** Each Now that was finished, one line each, relative to REMEX_DIR. */
export const DONE_FILE = "done.md";

/** A project's file, relative to REMEX_DIR: "projects/honk.md". */
export function projectFile(name: ProjectName): string {
  return `projects/${name}.md`;
}

/** A project's proposal file, relative to REMEX_DIR: "proposals/honk.json". */
export function proposalFile(name: ProjectName): string {
  return `proposals/${name}.json`;
}

/**
 * The text of one "## " part of a markdown file, without its heading, or null
 * when the file has no such part, or it is empty:
 *
 *   partOf("# 2026-12-09\n\n## Plan\nFinish the login.\n\n## Notes\n...", "Plan") -> "Finish the login."
 */
export function partOf(markdown: string, heading: string): string | null {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## ") || line.startsWith("# "));
  const text = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
  return text === "" ? null : text;
}

/** Whether a day file holds the record of a closed day: its "## What happened" part. */
export function isClosed(markdown: string): boolean {
  return partOf(markdown, "What happened") !== null;
}
