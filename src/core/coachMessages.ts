// What remex sends the coach on each turn: the facts block, and the prompt
// for a typed line, the opening of the day, or the welcome back.
//
// Every number the coach uses comes from here: the model never counts.

import { clockTime, type Day, dayOf } from "../shared/day.ts";
import { dayFile } from "./days.ts";
import { ageLine, dueLine, type FactsState, progressLine } from "./facts.ts";
import type { ProjectView } from "./projects.ts";
import type { ProjectName } from "./config.ts";

/** One turn of the coach. */
export type Message =
  /** A line the user typed. */
  | { kind: "you"; text: string; at: Date; facts: string }
  /**
   * The first start of remex on a day: the coach speaks first. `lastDay` is
   * the newest day file before it, such as "days/2026-12-08.md".
   */
  | { kind: "opening"; at: Date; facts: string; lastDay: string | null }
  /** A later start on the same day. */
  | { kind: "welcome back"; at: Date; facts: string };

/**
 * One line per project, in the order of the config:
 *
 *   honk | milestone "Hosted honk" | due in 30 days | 11 closed, 34 open | last commit: today
 *   other | no milestone | last commit: 14 days ago
 */
export function factsBlock({
  projects,
  facts,
  today,
}: {
  projects: readonly ProjectView[];
  facts: ReadonlyMap<ProjectName, FactsState>;
  today: Day;
}): string {
  if (projects.length === 0) return "No projects in the config.";
  return projects.map((project) => [project.name, ...projectFacts(project, facts.get(project.name), today)].join(" | ")).join("\n");
}

function projectFacts({ repo }: ProjectView, state: FactsState | undefined, today: Day): string[] {
  if (repo.kind === "problem") return [`no facts: ${repo.note}`];
  if (state === undefined || state.kind === "reading") return ["facts not read yet"];
  if (state.kind === "failed") return ["cannot read GitHub"];
  const { milestone, lastChange } = state.facts;
  const parts = milestone
    ? [
        // The title is text from GitHub: JSON quotes it, so it reads as data.
        `milestone ${JSON.stringify(milestone.title)}`,
        dueLine(milestone.due, today),
        progressLine(milestone),
      ]
    : ["no milestone"];
  parts.push(`last commit: ${ageLine(lastChange, today)}`);
  if (state.stale !== null) parts.push(`stale: last read at ${clockTime(state.readAt)}`);
  return parts;
}

/** The prompt for `message`. */
export function promptFor(message: Message): string {
  const time = `[${clockTime(message.at)}]`;
  const facts = `Facts from remex:\n${message.facts}`;
  switch (message.kind) {
    case "you":
      return `${facts}\n\n${time} ${message.text}`;
    case "opening": {
      const day = dayOf(message.at);
      const read = ["context.md", ...(message.lastDay === null ? [] : [message.lastDay])];
      return [
        `${time} remex started. This is the first start of the day ${day}.`,
        facts,
        `Open the day. First read ${read.join(" and ")}, if ${read.length === 1 ? "it exists" : "they exist"}.`,
        "Then say 2 to 4 sentences: one concrete fact about the first project, one line for each other project, and one question: what does the developer want done by the end of today?",
        "When a project's facts could not be read, say so in plain words, with no numbers for it.",
        `The developer's answer is the plan of the day: save it under "## Plan" in ${dayFile(day)}.`,
      ].join("\n\n");
    }
    case "welcome back":
      return [
        `${time} remex started again, later the same day.`,
        facts,
        "Welcome the developer back in at most 2 short sentences, such as one about the plan of the day. Do not open the day again, and do not repeat the facts.",
      ].join("\n\n");
    default:
      return message satisfies never;
  }
}
