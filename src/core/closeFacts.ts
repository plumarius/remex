// The facts of one day, for the close of the day: focused time from the
// pomodoro record, the pull requests and issues from GitHub, and the plan and
// the energy of the day. The facts of the last 7 days, for /week, have the
// same lines for each project. Built in code and given to the coach as text, like the facts
// block: the model never counts.
//
//   The day 2026-12-09, from 04:00 to 04:00 the next morning.
//   Focused in total: 2h 30m in 6 pomodoros (1 cut).
//   honk | focused 2h 30m in 6 pomodoros (1 cut) | 3 pull requests merged: 1 (PR #12) for milestone "Hosted honk", 2 (PR #9, PR #14) not | 3 issues of "Hosted honk" closed
//   big | no focused time | 1 pull request merged: PR #7 | no milestone
//
// The numbers of the pull requests let the coach set them next to a plan
// that names them. Their titles stay out: other people write them.

import { type Day, daysAgoLine } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";
import { plural } from "./facts.ts";
import type { DayWorkResult, MergedPr } from "./github.ts";
import { durationLine, type PomodoroEntry, type Timer } from "./pomodoro.ts";
import type { ProjectView } from "./projects.ts";

/** What remex knows about a project's milestone at the close. */
export type MilestoneAtClose = { title: string } | "none" | "unknown";

/** What GitHub said about a project's day, or why there is nothing. */
export type ProjectDay = { kind: "read"; milestone: MilestoneAtClose; work: DayWorkResult } | { kind: "no repo"; note: string };

export function closeFactsBlock({
  day,
  projects,
  entries,
  github,
  plan,
  energy,
  timer,
}: {
  day: Day;
  projects: readonly ProjectView[];
  /** The day's pomodoros, finished and cut. */
  entries: readonly PomodoroEntry[];
  github: ReadonlyMap<ProjectName, ProjectDay>;
  /** The text under "## Plan" in the day's file, or null. */
  plan: string | null;
  /** The text under "## Energy" in the day's file, or null. The coach keeps it as it is in the record. */
  energy: string | null;
  /** The timer now: a running pomodoro is not in `entries` yet. */
  timer: Timer;
}): string {
  const lines = [
    `The day ${day}, from 04:00 to 04:00 the next morning.`,
    ...workLines({ projects, entries, github, timer }),
    plan === null ? "No plan was saved for the day." : `The plan of the day:\n${plan}`,
    energy === null ? "No energy was saved for the day." : `The energy of the day:\n${energy}`,
  ];
  return lines.join("\n");
}

/**
 * The facts of the last 7 days, `from` to `to`, today included, for /week:
 *
 *   The 7 days from 2026-12-05 to 2026-12-11, today included.
 *   Focused in total: 6h 15m in 15 pomodoros (2 cut).
 *   honk | focused 6h 15m in 15 pomodoros (2 cut) | 4 pull requests merged: ... | 3 issues of "Hosted honk" closed
 */
export function weekFactsBlock({
  from,
  to,
  projects,
  entries,
  github,
  timer,
}: {
  from: Day;
  to: Day;
  projects: readonly ProjectView[];
  /** The pomodoros of the 7 days, finished and cut. */
  entries: readonly PomodoroEntry[];
  github: ReadonlyMap<ProjectName, ProjectDay>;
  /** The timer now: a running pomodoro is not in `entries` yet. */
  timer: Timer;
}): string {
  return [`The 7 days from ${from} to ${to}, today included.`, ...workLines({ projects, entries, github, timer })].join("\n");
}

/**
 * What moved on GitHub while the developer was away from remex, for the
 * opening. remex is where pomodoros start, so the time away has none.
 *
 *   The last day with remex was 2026-12-01, 9 days ago. On GitHub since then:
 *   honk | 2 pull requests merged: PR #775, PR #776 | no milestone
 */
export function awayFactsBlock({
  lastDay,
  today,
  projects,
  github,
}: {
  lastDay: Day;
  today: Day;
  projects: readonly ProjectView[];
  github: ReadonlyMap<ProjectName, ProjectDay>;
}): string {
  return [
    `The last day with remex was ${lastDay}, ${daysAgoLine(lastDay, today)}. On GitHub since then:`,
    ...projects.map((project) => [project.name, ...githubParts(github.get(project.name))].join(" | ")),
  ].join("\n");
}

/** The total focused time, a line for each project, and the pomodoro that runs now, if any. */
function workLines({
  projects,
  entries,
  github,
  timer,
}: {
  projects: readonly ProjectView[];
  entries: readonly PomodoroEntry[];
  github: ReadonlyMap<ProjectName, ProjectDay>;
  timer: Timer;
}): string[] {
  const focused = (name: string) => {
    const own = entries.filter((entry) => entry.project === name);
    return own.length === 0 ? "no focused time" : `focused ${focusedLine(own)}`;
  };
  // Pomodoros of a project that left the config still count in the total.
  const listed = new Set<string>(projects.map((project) => project.name));
  const others = [...new Set(entries.map((entry) => entry.project))].filter((name) => !listed.has(name));
  return [
    `Focused in total: ${focusedLine(entries)}.`,
    ...projects.map((project) => [project.name, focused(project.name), ...githubParts(github.get(project.name))].join(" | ")),
    ...others.map((name) => [name, focused(name), "not in the config"].join(" | ")),
    ...(timer.kind === "work" ? [`A pomodoro on ${timer.project} is running now; it is not counted yet.`] : []),
  ];
}

/** "2h 30m in 6 pomodoros (1 cut)", or "none: no pomodoros". */
function focusedLine(entries: readonly PomodoroEntry[]): string {
  if (entries.length === 0) return "none: no pomodoros";
  const total = entries.reduce((sum, entry) => sum + entry.minutes, 0);
  const cut = entries.filter((entry) => entry.cut).length;
  const count = entries.length === 1 ? "1 pomodoro" : `${entries.length} pomodoros`;
  return `${durationLine(total)} in ${count}${cut > 0 ? ` (${cut} cut)` : ""}`;
}

function githubParts(day: ProjectDay | undefined): string[] {
  if (day === undefined) return ["GitHub not read"];
  if (day.kind === "no repo") return [`no GitHub facts: ${day.note}`];
  // The error is gh's own message, such as "HTTP 401": it says what to fix.
  if (!day.work.ok) return [`cannot read GitHub: ${day.work.error}`];
  const { prs, notListed, issuesClosed } = day.work.work;
  const milestone = day.milestone;
  const merged = prs.length + notListed;
  const count = merged === 0 ? "no pull requests merged" : `${plural(merged, "pull request")} merged`;
  // GitHub can leave some out of the list (github.ts, DayWork).
  const listed = notListed === 0 ? count : `${count}, ${prs.length} of them listed`;
  const withList = (list: string) => (prs.length === 0 ? count : `${listed}: ${list}`);
  if (milestone === "none") return [withList(numbers(prs)), "no milestone"];
  if (milestone === "unknown") return [withList(numbers(prs)), "milestone not known"];
  // The title is text from GitHub: JSON quotes it, so it reads as data.
  const title = JSON.stringify(milestone.title);
  const group = (part: readonly MergedPr[]) => (part.length === 0 ? "0" : `${part.length} (${numbers(part)})`);
  const split = withList(`${group(prs.filter((pr) => pr.inMilestone))} for milestone ${title}, ${group(prs.filter((pr) => !pr.inMilestone))} not`);
  const issues =
    typeof issuesClosed !== "number"
      ? `cannot read the closed issues of ${title}: ${issuesClosed.error}`
      : issuesClosed === 1
        ? `1 issue of ${title} closed`
        : `${issuesClosed} issues of ${title} closed`;
  return [split, issues];
}

/** "PR #9, PR #14": spelled as in the facts of the morning. */
function numbers(prs: readonly MergedPr[]): string {
  return prs.map((pr) => `PR #${pr.number}`).join(", ");
}

/**
 * What a day left open holds, in a few words, for the offer to close it.
 * `talked` says that the developer wrote to the coach that day.
 *
 *   "3 pomodoros on honk and 1 on big"
 *   "no pomodoros, a conversation with the coach"
 *   "no pomodoros, remex was only started"
 */
export function leftOpenSummary(entries: readonly PomodoroEntry[], talked: boolean): string {
  if (entries.length === 0) return talked ? "no pomodoros, a conversation with the coach" : "no pomodoros, remex was only started";
  const counts = new Map<string, number>();
  for (const { project } of entries) counts.set(project, (counts.get(project) ?? 0) + 1);
  const parts = [...counts].map(([project, n], i) => `${n}${i === 0 ? (n === 1 ? " pomodoro" : " pomodoros") : ""} on ${project}`);
  return parts.length === 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
