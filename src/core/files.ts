// The coach's files in REMEX_DIR. The coach writes them; remex names them.
//
//   days/2026-12-09.md   the plan of the day, under "## Plan"
//   projects/honk.md     where the project is going: destination, out of scope, decisions
//   status.json          { "2026-12-09": "open" }: which days the coach opened

import type { Day } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";

/**
 * Where a day stands. "new": the coach has not opened it yet. "open": the
 * coach opened it with the plan question.
 */
export type DayStatus = "new" | "open";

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
  // "2026-12-07.md" sorts by date as text.
  const earlier = names.filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name) && name < `${day}.md`).sort();
  const last = earlier.at(-1);
  return last === undefined ? null : `days/${last}`;
}

/** A project's file, relative to REMEX_DIR: "projects/honk.md". */
export function projectFile(name: ProjectName): string {
  return `projects/${name}.md`;
}
