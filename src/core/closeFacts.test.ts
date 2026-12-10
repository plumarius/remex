import { expect, test } from "bun:test";
import type { Day } from "../shared/day.ts";
import { closeFactsBlock, leftOpenSummary, type ProjectDay } from "./closeFacts.ts";
import type { ProjectName } from "./config.ts";
import type { PomodoroEntry } from "./pomodoro.ts";
import type { ProjectView } from "./projects.ts";
import type { RepoSlug } from "./repo.ts";

const DAY = "2026-12-09" as Day;
const IDLE = { kind: "idle" } as const;
const name = (text: string) => text as ProjectName;
const github = (text: string): ProjectView => ({ name: name(text), repo: { kind: "github", path: `/code/${text}`, repo: `me/${text}` as RepoSlug } });
const entry = (project: string, minutes: number, cut = false): PomodoroEntry => ({
  project: name(project),
  intention: "x",
  start: new Date(2026, 11, 9, 10, 0).toISOString(),
  minutes,
  cut,
});
const read = (merged: number, inMilestone: number, issuesClosed: number): ProjectDay => ({
  kind: "read",
  milestone: { title: "Hosted honk" },
  work: { ok: true, work: { merged, inMilestone, issuesClosed } },
});

test("the facts of a full day: focused time, the split by milestone, the issues, and the plan", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk"), github("big")],
    entries: [entry("honk", 25), entry("honk", 25), entry("honk", 12, true), entry("honk", 25), entry("honk", 25), entry("honk", 38)],
    github: new Map([
      [name("honk"), read(31, 4, 3)],
      [name("big"), { kind: "read", milestone: "none", work: { ok: true, work: { merged: 1, inMilestone: 0, issuesClosed: 0 } } }],
    ]),
    plan: "Finish the server login.",
    timer: IDLE,
  });
  expect(block).toBe(
    [
      "The day 2026-12-09, from 04:00 to 04:00 the next morning.",
      "Focused in total: 2h 30m in 6 pomodoros (1 cut).",
      'honk | focused 2h 30m in 6 pomodoros (1 cut) | 31 pull requests merged: 4 for milestone "Hosted honk", 27 not | 3 issues of "Hosted honk" closed',
      "big | no focused time | 1 pull request merged | no milestone",
      "The plan of the morning:",
      "Finish the server login.",
    ].join("\n"),
  );
});

test("a day with nothing in it says so", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk")],
    entries: [],
    github: new Map([[name("honk"), read(0, 0, 0)]]),
    plan: null,
    timer: IDLE,
  });
  expect(block).toBe(
    [
      "The day 2026-12-09, from 04:00 to 04:00 the next morning.",
      "Focused in total: none: no pomodoros.",
      'honk | no focused time | no pull requests merged | 0 issues of "Hosted honk" closed',
      "No plan was saved this morning.",
    ].join("\n"),
  );
});

test("a failed read, a project without GitHub, and a milestone not known say so, with no numbers", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("failed"), { name: name("local"), repo: { kind: "local", path: "/code/local" } }, github("waiting")],
    entries: [entry("local", 25)],
    github: new Map<ProjectName, ProjectDay>([
      [name("failed"), { kind: "read", milestone: { title: "M" }, work: { ok: false, error: "HTTP 502" } }],
      [name("local"), { kind: "no repo", note: "no GitHub origin" }],
      [name("waiting"), { kind: "read", milestone: "unknown", work: { ok: true, work: { merged: 2, inMilestone: 0, issuesClosed: 0 } } }],
    ]),
    plan: null,
    timer: IDLE,
  });
  expect(block.split("\n").slice(2, 5)).toEqual([
    "failed | no focused time | cannot read GitHub: HTTP 502",
    "local | focused 25m in 1 pomodoro | no GitHub facts: no GitHub origin",
    "waiting | no focused time | 2 pull requests merged | milestone not known",
  ]);
});

test("more pull requests than one read counts: the split says of how many", () => {
  const block = closeFactsBlock({ day: DAY, projects: [github("honk")], entries: [], github: new Map([[name("honk"), read(130, 40, 0)]]), plan: null, timer: IDLE });
  expect(block).toContain('130 pull requests merged: 40 for milestone "Hosted honk", 60 not (of the first 100)');
});

test("pomodoros of a project not in the config get their own line, and a running one is named", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk")],
    entries: [entry("honk", 25), entry("old", 25)],
    github: new Map([[name("honk"), read(0, 0, 0)]]),
    plan: null,
    timer: { kind: "work", number: 3, project: name("honk"), intention: "x", start: new Date(), end: new Date() },
  });
  expect(block).toContain("Focused in total: 50m in 2 pomodoros.");
  expect(block).toContain("old | focused 25m in 1 pomodoro | not in the config");
  expect(block).toContain("A pomodoro on honk is running now; it is not counted yet.");
});

test("a failed read of the closed issues keeps the pull requests", () => {
  const day: ProjectDay = {
    kind: "read",
    milestone: { title: "Hosted honk" },
    work: { ok: true, work: { merged: 2, inMilestone: 1, issuesClosed: { error: "HTTP 502" } } },
  };
  const block = closeFactsBlock({ day: DAY, projects: [github("honk")], entries: [], github: new Map([[name("honk"), day]]), plan: null, timer: IDLE });
  expect(block).toContain('honk | no focused time | 2 pull requests merged: 1 for milestone "Hosted honk", 1 not | cannot read the closed issues of "Hosted honk": HTTP 502');
});

test("the summary of a day left open", () => {
  expect(leftOpenSummary([entry("honk", 25), entry("honk", 25), entry("honk", 12, true), entry("big", 25)], false)).toBe(
    "3 pomodoros on honk and 1 on big",
  );
  expect(leftOpenSummary([entry("honk", 25)], true)).toBe("1 pomodoro on honk");
  expect(leftOpenSummary([], true)).toBe("no pomodoros, a conversation with the coach");
  expect(leftOpenSummary([], false)).toBe("no pomodoros, remex was only started");
});
