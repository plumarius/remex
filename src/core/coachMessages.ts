// What remex sends the coach on each turn: the facts block, and the prompt
// for a typed line, the opening of the day, the welcome back, or the close.
//
// Every number the coach uses comes from here: the model never counts.

import { clockTime, type Day, dayOf, daysAgoLine, daysBetween } from "../shared/day.ts";
import { dayFile, DONE_FILE, NOW_FILE, projectFile } from "./files.ts";
import type { Attention, LocalWork, MainCi, OpenPulls, Read } from "./attention.ts";
import { ageLine, currentMilestone, dueLine, type FactsState, type MilestoneIssues, plural, progressLine } from "./facts.ts";
import { durationLine, FOCUS_DAYS, LOOKBACK_DAYS, type RecentFocus } from "./pomodoro.ts";
import type { ProjectView } from "./projects.ts";
import type { ProjectName } from "./config.ts";
import { repoNote } from "./repo.ts";

/** One turn of the coach. */
export type Message =
  /**
   * A line the user typed. `issues` is the current project's list from
   * issuesList when it differs from the list the coach got last, such as
   * after a switch to another project; otherwise null. `newProject` is the
   * current project when the coach has not heard about it yet today, such as
   * after a switch; otherwise null.
   */
  | { kind: "you"; text: string; at: Date; facts: string; issues: string | null; newProject: ProjectName | null }
  /**
   * The first start of remex on a day: the coach speaks first. `lastDay` is
   * the newest day file before it, such as "days/2026-12-08.md". `issues` is
   * the current project's list from issuesList.
   */
  | {
      kind: "opening";
      at: Date;
      facts: string;
      issues: string | null;
      lastDay: string | null;
      destination: Destination;
      leftOpen: LeftOpen | null;
      away: Away | null;
    }
  /** A later start on the same day. */
  | { kind: "welcome back"; at: Date; facts: string }
  /**
   * /close: the facts of `day`, from closeFactsBlock. `closed` says that its
   * day file already holds the record, from an earlier /close.
   */
  | { kind: "close"; at: Date; facts: string; day: Day; dayFacts: string; closed: boolean }
  /** /week: the facts of the last 7 days, `from` to today, from weekFactsBlock. */
  | { kind: "week"; at: Date; facts: string; from: Day; weekFacts: string };

/** The most recent day remex was used on, when it was never closed: the opening offers to close it. */
export interface LeftOpen {
  day: Day;
  /** What it holds, such as "3 pomodoros on honk". */
  summary: string;
  /** Its facts, from closeFactsBlock, for a close. */
  dayFacts: string;
}

/** Days away from remex, AWAY_DAYS or more: the opening first says what moved meanwhile. */
export interface Away {
  /** What moved on GitHub since the last day with remex, from awayFactsBlock. */
  facts: string;
}

/** The current project, and whether its destination file exists yet. */
export interface Destination {
  project: ProjectName;
  exists: boolean;
}

/**
 * The current project, then one line per project, in the order of the config.
 * What needs attention goes on lines under its project's line:
 *
 *   current project: honk
 *   honk | milestone #5 "Hosted honk" | due in 30 days | 11 of 45 issues closed | last commit: today | 7 days: 3h 10m | last pomodoro: today
 *     main: "ci" failed today at 14:05
 *     PR #25 "chore: release 0.4.0" | opened 3 days ago | checks pass
 *     PR #33 "feat: export as CSV" | opened today | draft | checks fail | conflicts
 *     2 pull requests by others are open
 *     ../honk-csv (csv): changes not committed | 2 commits not pushed | last change yesterday
 *   other | no milestone | last commit: 14 days ago | no pomodoro in 90 days
 *
 * `focus` is null when the pomodoro record could not be read. `nowChanged` is
 * when now.md last changed, or null without one: a Now that has not moved in
 * STUCK_DAYS days or more gets a line after the current project, such as
 * "now.md: not changed in 4 days".
 */
export function factsBlock({
  projects,
  facts,
  attention,
  focus,
  today,
  current,
  nowChanged,
}: {
  projects: readonly ProjectView[];
  facts: ReadonlyMap<ProjectName, FactsState>;
  /** What needs attention in each project; a project not in it has not been read yet. */
  attention: ReadonlyMap<ProjectName, Attention>;
  focus: ReadonlyMap<ProjectName, RecentFocus> | null;
  today: Day;
  current: ProjectName | null;
  nowChanged: Date | null;
}): string {
  if (projects.length === 0) return "No projects in the config.";
  const lines = projects.flatMap((project) => {
    const line = [project.name, ...projectFacts(project, facts.get(project.name), today), ...focusFacts(focus, project.name, today)];
    const needs = attention.get(project.name);
    return [line.join(" | "), ...(needs === undefined ? [] : attentionLines(needs, today)).map((text) => `  ${text}`)];
  });
  return [...(current === null ? [] : [`current project: ${current}`]), ...nowLine(nowChanged, today), ...lines].join("\n");
}

/** How many days without a change make the Now look stuck to the coach. */
const STUCK_DAYS = 3;

/** "now.md: not changed in 4 days", when the Now has not moved in STUCK_DAYS days or more. */
function nowLine(changed: Date | null, today: Day): string[] {
  if (changed === null) return [];
  const days = daysBetween(dayOf(changed), today);
  return days < STUCK_DAYS ? [] : [`${NOW_FILE}: not changed in ${days} days`];
}

/** The lines under a project's line, one for each thing that needs attention, such as 'main: "ci" failed today at 14:05'. */
function attentionLines({ github, local }: Attention, today: Day): string[] {
  const lines = github === null ? [] : [ciLine(github.ci, today), ...pullLines(github.pulls, today)].filter((line) => line !== null);
  return [...lines, ...localLines(local, today)];
}

/**
 * "../honk-csv (csv): changes not committed | 2 commits not pushed | last change yesterday"
 * for each worktree with work only this computer has. The path and the branch
 * name come from the developer's own clone, though a branch made by
 * `gh pr checkout` has the name its author chose on GitHub. No file name is shown.
 */
function localLines(local: Read<LocalWork>, today: Day): string[] {
  if (!local.ok) return [couldNotRead("local changes", local.error)];
  return local.value.map(({ path, branch, uncommitted, unpushed, newest }) => {
    const parts = [uncommitted && "changes not committed", unpushed > 0 && `${plural(unpushed, "commit")} not pushed`, `last change ${ageLine(newest, today)}`];
    return `${path} (${branch ?? "detached HEAD"}): ${parts.filter((part) => part !== false).join(" | ")}`;
  });
}

/** The most pull requests the coach sees by title, per project. */
const MAX_PULLS = 10;

/**
 * 'PR #25 "chore: release 0.4.0" | opened 3 days ago | checks pass' for each
 * open pull request by the developer or a bot, then a count of the others.
 */
function pullLines(pulls: Read<OpenPulls>, today: Day): string[] {
  if (!pulls.ok) return [couldNotRead("pull requests", pulls.error)];
  const { mine, others, unread } = pulls.value;
  const lines = mine.slice(0, MAX_PULLS).map(({ number, title, opened, draft, checks, conflicts }) => {
    // A title is text from GitHub: JSON quotes it, so it reads as data.
    const parts = [`PR #${number} ${JSON.stringify(title)}`, `opened ${daysAgoLine(dayOf(opened), today)}`, draft && "draft", `checks ${checks}`, conflicts && "conflicts"];
    return parts.filter((part) => part !== false).join(" | ");
  });
  const more = mine.length - MAX_PULLS;
  if (more > 0) lines.push(areOpen(more, "more pull request", "you or bots"));
  if (others > 0) lines.push(areOpen(others, "pull request", "others"));
  if (unread > 0) lines.push(`${plural(unread, "older pull request")} not read`);
  return lines;
}

/** "1 pull request by others is open", "2 more pull requests by you or bots are open". */
function areOpen(n: number, what: string, by: string): string {
  return `${plural(n, what)} by ${by} ${n === 1 ? "is" : "are"} open`;
}

/** 'main: "ci" failed today at 14:05', "ci: could not read (HTTP 502)", or null when no workflow failed. */
function ciLine(ci: Read<MainCi>, today: Day): string | null {
  if (!ci.ok) return couldNotRead("ci", ci.error);
  const { branch, failed } = ci.value;
  if (failed.length === 0) return null;
  // A workflow's name is text from the repo: JSON quotes it, so it reads as data.
  const runs = failed.map(({ workflow, at }) => {
    const day = dayOf(at);
    const when = day === today ? `today at ${clockTime(at)}` : daysAgoLine(day, today);
    return `${JSON.stringify(workflow)} failed ${when}`;
  });
  return `${branch}: ${runs.join(", ")}`;
}

/**
 * "ci: could not read (HTTP 502)", or "ci: could not read" with no status.
 * gh's whole message can hold text from GitHub's answer: only the status goes to the coach.
 */
function couldNotRead(what: string, error: string): string {
  const status = httpStatus(error);
  return status === null ? `${what}: could not read` : `${what}: could not read (${status})`;
}

/**
 * The HTTP status in gh's error, such as "HTTP 502", or null. gh's whole
 * message can hold text from GitHub's answer: only the status goes to the coach.
 */
export function httpStatus(error: string): string | null {
  return /HTTP \d{3}/.exec(error)?.[0] ?? null;
}

/**
 * The open issues of a project's current milestone, oldest first, one line
 * each. Only an issue by someone with access to the repo shows its title:
 *
 *   honk, milestone "Hosted honk", open issues (2 of 34, oldest first):
 *     #31 "Tell the coach when CI on main fails" [ready-for-agent]
 *     #40 (opened by someone outside the repo) [needs-triage]
 *
 * Null when there is nothing to list: the project has no milestone, or no
 * repo on GitHub, or was not read yet.
 */
export function issuesList(project: ProjectName, read: Read<MilestoneIssues | null> | undefined): string | null {
  if (read === undefined) return null;
  if (!read.ok) return `${project}, ${couldNotRead("open issues of the milestone", read.error)}`;
  if (read.value === null) return null;
  const { title, oldest, total } = read.value;
  // The title is text from GitHub: JSON quotes it, so it reads as data.
  const milestone = `${project}, milestone ${JSON.stringify(title)}`;
  if (total === 0) return `${milestone}: no open issues`;
  const lines = oldest.map((issue) => {
    const what = issue.author === "inside" ? JSON.stringify(issue.title) : "(opened by someone outside the repo)";
    const labels = issue.labels.length === 0 ? "" : ` [${issue.labels.join(", ")}]`;
    return `  #${issue.number} ${what}${labels}`;
  });
  return [`${milestone}, open issues (${oldest.length} of ${total}, oldest first):`, ...lines].join("\n");
}

/** "7 days: 3h 10m | last pomodoro: yesterday", from the pomodoro record. */
function focusFacts(read: ReadonlyMap<ProjectName, RecentFocus> | null, project: ProjectName, today: Day): string[] {
  if (read === null) return ["pomodoros: could not read"];
  const focus = read.get(project);
  if (focus === undefined) return [`no pomodoro in ${LOOKBACK_DAYS} days`];
  return [`${FOCUS_DAYS} days: ${durationLine(focus.minutes)}`, `last pomodoro: ${daysAgoLine(focus.lastDay, today)}`];
}

function projectFacts({ repo }: ProjectView, state: FactsState | undefined, today: Day): string[] {
  if (repo.kind !== "github") return [`no facts: ${repoNote(repo)}`];
  if (state === undefined || state.kind === "reading") return ["facts not read yet"];
  if (state.kind === "failed") return ["cannot read GitHub"];
  const { openMilestones, lastChange } = state.facts;
  const milestone = currentMilestone(openMilestones);
  const parts = milestone
    ? [
        // The title is text from GitHub: JSON quotes it, so it reads as data.
        // The number lets the coach propose an issue in it.
        `milestone #${milestone.number} ${JSON.stringify(milestone.title)}`,
        dueLine(milestone.due, today),
        progressLine(milestone),
      ]
    : ["no milestone"];
  parts.push(`last commit: ${ageLine(lastChange, today)}`);
  if (state.stale !== null) parts.push(`stale: last read at ${clockTime(state.readAt)}`);
  return parts;
}

/** Whether the coach speaks first for `message`, with no line from the developer to answer. */
export function speaksFirst(message: Message): boolean {
  switch (message.kind) {
    case "opening":
    case "welcome back":
      return true;
    case "you":
    case "close":
    case "week":
      return false;
    default:
      return message satisfies never;
  }
}

/**
 * The prompt for `message`. `news` is what remex has to tell the coach since
 * its last message, such as a /create: it goes right after the facts.
 */
export function promptFor(message: Message, news: readonly string[]): string {
  const time = `[${clockTime(message.at)}]`;
  const facts = [`Facts from remex:\n${message.facts}`, ...newsPart(news)].join("\n\n");
  switch (message.kind) {
    case "you":
      return [
        facts,
        ...issuesPart(message.issues),
        ...newProjectPart(message.newProject),
        `${time} ${message.text}`,
      ].join("\n\n");
    case "opening": {
      const day = dayOf(message.at);
      const { destination } = message;
      const file = projectFile(destination.project);
      const read = [
        NOW_FILE,
        ...(message.lastDay === null ? [] : [message.lastDay]),
        ...(destination.exists ? [file] : []),
      ];
      const { leftOpen, away } = message;
      return [
        `${time} remex started. This is the first start of the day ${day}.`,
        facts,
        ...issuesPart(message.issues),
        ...(leftOpen === null ? [] : leftOpenLines(leftOpen)),
        `${leftOpen === null ? "Open the day" : "Today's opening, after the developer answered the offer"}. First read ${listed(read)}, if ${read.length === 1 ? "it exists" : "they exist"}.`,
        ...(away === null ? [] : awayLines(away)),
        `Then bring the plan of the day, already in order, as your rules describe: a numbered list of at most 3 items, each one line with its project and the action. The item for the Now is its exact next step: from the Now in ${NOW_FILE}${message.lastDay === null ? "" : `, or else from the resume notes in ${message.lastDay}`}. With no Now, that item recommends one, with what counts as done in a few words and its first step: a yes to the plan sets it, as your rules describe. Do not list the other projects: only items that ask for an action. Before the list, at most one short line. After it, no other option: the developer asks when they want one.`,
        `End with one short question: how much time and energy does the developer have today? Do not size the plan before the answer. When the facts say that ${NOW_FILE} has not changed in days, ask first what got stuck, as your rules describe, and bring the list and the question after its answer.`,
        "When a project's facts could not be read and it matters today, say so in plain words, with no numbers for it.",
        "After the answer, cut the list to that time and energy: say which items fit today, which wait, and what counts as done. A quick stop takes minutes: keep it, unless the developer has almost no time.",
        `What the developer accepts or decides is the plan of the day: save it under "## Plan" in ${dayFile(day)}.`,
        destination.exists
          ? `${file} says where ${destination.project} is going. Set new ideas against it today.`
          : `${destination.project} has no ${file} yet. ${destinationOffer(destination.project)}`,
      ].join("\n\n");
    }
    case "welcome back":
      return [
        `${time} remex started again, later the same day.`,
        facts,
        `Welcome the developer back in at most 2 short sentences, such as one about the plan of the day: read it under "## Plan" in ${dayFile(dayOf(message.at))}, if it exists, and the next step in ${NOW_FILE}. Do not open the day again, and do not repeat the facts. If the day has no plan yet, suggest one task, as your rules describe, and save what the developer decides as the plan.`,
      ].join("\n\n");
    case "close": {
      const file = dayFile(message.day);
      return [
        `${time} The developer typed /close: close the day ${message.day}.`,
        facts,
        `The facts of the day ${message.day}, from remex:\n${message.dayFacts}`,
        message.closed
          ? `${file} already holds the record of this day. Show the record as it is, and ask whether to redo it. Redo it only after a yes, as your rules describe.`
          : `Close the day as your rules describe. Start with the facts of the day next to the plan, then ask what is left and the exact next step. First read ${NOW_FILE}: when its next step was given or confirmed today, show it and ask only whether it still holds. The record goes in ${file}.`,
      ].join("\n\n");
    }
    case "week":
      return [
        `${time} The developer typed /week: show what moved in the 7 days from ${message.from} to today.`,
        facts,
        `The facts of the 7 days, from remex:\n${message.weekFacts}`,
        `First read ${DONE_FILE}, if it exists, and name each Now finished from ${message.from} on, with its date. Then, in a short list, the numbers above that are not zero, by project. Facts only: no praise, no grade, and no word for a project with nothing. When nothing moved at all, say so in one sentence, and ask what got in the way.`,
      ].join("\n\n");
    default:
      return message satisfies never;
  }
}

/** The offer to define a missing destination: the same in the opening and after a switch. */
function destinationOffer(project: ProjectName): string {
  return `Once the plan is saved, offer to define where ${project} is going, as described in your rules. Make the offer in one sentence. If the developer declines it, do not offer it again today.`;
}

/**
 * What the coach does about the destination of a project it hears about
 * after the opening, such as after a switch, as a part of a prompt: none
 * when null. The coach looks for the file itself: remex reads nothing here,
 * so two lines typed at once keep their order.
 */
function newProjectPart(project: ProjectName | null): string[] {
  if (project === null) return [];
  const file = projectFile(project);
  return [
    `${project} is now the current project. Read ${NOW_FILE}: when it holds a Now in another project, ask first what happens with that Now, as your rules describe.`,
    `Read ${file}, if it exists, and set new ideas against it. If it does not exist: ${destinationOffer(project)}`,
  ];
}

/**
 * What remex has to tell the coach, as a part of a prompt: none when empty.
 *
 *   News from remex:
 *   The proposal for honk has an error: item 1 has no title.
 */
function newsPart(news: readonly string[]): string[] {
  return news.length === 0 ? [] : [["News from remex:", ...news].join("\n")];
}

/** The list of open issues as a part of a prompt, right after the facts: none when null. */
function issuesPart(issues: string | null): string[] {
  return issues === null ? [] : [issues];
}

/** The offer to close a day left open, which comes before today's opening. */
function leftOpenLines({ day, summary, dayFacts }: LeftOpen): string[] {
  return [
    `The day ${day} was left open: ${summary}, and no record saved. Before today's opening, offer to close it, in one sentence with that fact, such as "${day} was left open: ${summary}, no record saved. Do you want to close it now?" Ask only that, and stop.`,
    `If the developer says yes, close the day ${day} as your rules describe, with its facts below, and save its record in ${dayFile(day)}. Once it is saved, go on with today's opening. If the developer says no, do not offer it again, and go on with today's opening.`,
    `The facts of the day ${day}, from remex:\n${dayFacts}`,
  ];
}

/** The summary of the time away, which starts today's opening. */
function awayLines({ facts }: Away): string[] {
  return [
    `The developer was away from remex. ${facts}`,
    "Start with at most 2 short sentences about the time away: how long ago the last day with remex was, and what moved on GitHub, only numbers that are not zero. No list: name the current project, and at most one other project, the one where the most moved. When nothing moved, say so in a few words. No judgment: a pause is not a failure. Then the plan, with no other line before the list.",
  ];
}

/** "a", "a and b", "a, b and c". */
export function listed(items: readonly string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}
