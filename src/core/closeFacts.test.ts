import { expect, test } from "bun:test";
import type { Day } from "../shared/day.ts";
import { awayFactsBlock, closeFactsBlock, leftOpenSummary, weekFactsBlock, type MilestoneAtClose, type ProjectDay } from "./closeFacts.ts";
import type { ProjectName } from "./config.ts";
import type { MergedPr } from "./github.ts";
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
/** Merged pull requests: those of the milestone, then the others. */
const prs = (ours: number[], others: number[] = []): MergedPr[] => [
  ...ours.map((number) => ({ number, inMilestone: true })),
  ...others.map((number) => ({ number, inMilestone: false })),
];
const read = (
  merged: readonly MergedPr[],
  issuesClosed: number,
  { notListed = 0, milestone = { title: "Hosted honk" } }: { notListed?: number; milestone?: MilestoneAtClose } = {},
): ProjectDay => ({ kind: "read", milestone, work: { ok: true, work: { prs: merged, notListed, issuesClosed } } });
/** The facts of a day with one project, honk, and nothing else. */
const honkBlock = (day: ProjectDay) =>
  closeFactsBlock({ day: DAY, projects: [github("honk")], entries: [], github: new Map([[name("honk"), day]]), plan: null, energy: null, timer: IDLE });

test("the facts of a full day: focused time, the split by milestone, the issues, and the plan", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk"), github("big")],
    entries: [entry("honk", 25), entry("honk", 25), entry("honk", 12, true), entry("honk", 25), entry("honk", 25), entry("honk", 38)],
    github: new Map([
      [name("honk"), read(prs([12], [9, 14]), 3)],
      [name("big"), read(prs([], [7]), 0, { milestone: "none" })],
    ]),
    plan: "Finish the server login.",
    energy: "Good, slept well.",
    timer: IDLE,
  });
  expect(block).toBe(
    [
      "The day 2026-12-09, from 04:00 to 04:00 the next morning.",
      "Focused in total: 2h 30m in 6 pomodoros (1 cut).",
      'honk | focused 2h 30m in 6 pomodoros (1 cut) | 3 pull requests merged: 1 (PR #12) for milestone "Hosted honk", 2 (PR #9, PR #14) not | 3 issues of "Hosted honk" closed',
      "big | no focused time | 1 pull request merged: PR #7 | no milestone",
      "The plan of the day:",
      "Finish the server login.",
      "The energy of the day:",
      "Good, slept well.",
    ].join("\n"),
  );
});

test("a day with nothing in it says so", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk")],
    entries: [],
    github: new Map([[name("honk"), read([], 0)]]),
    plan: null,
    energy: null,
    timer: IDLE,
  });
  expect(block).toBe(
    [
      "The day 2026-12-09, from 04:00 to 04:00 the next morning.",
      "Focused in total: none: no pomodoros.",
      'honk | no focused time | no pull requests merged | 0 issues of "Hosted honk" closed',
      "No plan was saved for the day.",
      "No energy was saved for the day.",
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
      [name("waiting"), read(prs([], [601, 771]), 0, { milestone: "unknown" })],
    ]),
    plan: null,
    energy: null,
    timer: IDLE,
  });
  expect(block.split("\n").slice(2, 5)).toEqual([
    "failed | no focused time | cannot read GitHub: HTTP 502",
    "local | focused 25m in 1 pomodoro | no GitHub facts: no GitHub origin",
    "waiting | no focused time | 2 pull requests merged: PR #601, PR #771 | milestone not known",
  ]);
});

test("pull requests left out of the list: the line says how many it lists", () => {
  const first = prs([1, 2], [3]);
  expect(honkBlock(read(first, 0, { notListed: 127 }))).toContain(
    '130 pull requests merged, 3 of them listed: 2 (PR #1, PR #2) for milestone "Hosted honk", 1 (PR #3) not',
  );
  expect(honkBlock(read(first, 0, { notListed: 127, milestone: "none" }))).toContain(
    "130 pull requests merged, 3 of them listed: PR #1, PR #2, PR #3 | no milestone",
  );
});

test("pull requests counted with none listed: the line has only the count", () => {
  expect(honkBlock(read([], 0, { notListed: 2 }))).toContain('honk | no focused time | 2 pull requests merged | 0 issues of "Hosted honk" closed');
  expect(honkBlock(read([], 0, { notListed: 2, milestone: "none" }))).toContain("honk | no focused time | 2 pull requests merged | no milestone");
});

test("a milestone with no pull requests of the day says 0", () => {
  expect(honkBlock(read(prs([], [5]), 0))).toContain('1 pull request merged: 0 for milestone "Hosted honk", 1 (PR #5) not');
});

test("pomodoros of a project not in the config get their own line, and a running one is named", () => {
  const block = closeFactsBlock({
    day: DAY,
    projects: [github("honk")],
    entries: [entry("honk", 25), entry("old", 25)],
    github: new Map([[name("honk"), read([], 0)]]),
    plan: null,
    energy: null,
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
    work: { ok: true, work: { prs: prs([4], [6]), notListed: 0, issuesClosed: { error: "HTTP 502" } } },
  };
  const block = closeFactsBlock({ day: DAY, projects: [github("honk")], entries: [], github: new Map([[name("honk"), day]]), plan: null, energy: null, timer: IDLE });
  expect(block).toContain('honk | no focused time | 2 pull requests merged: 1 (PR #4) for milestone "Hosted honk", 1 (PR #6) not | cannot read the closed issues of "Hosted honk": HTTP 502');
});

test("the summary of a day left open", () => {
  expect(leftOpenSummary([entry("honk", 25), entry("honk", 25), entry("honk", 12, true), entry("big", 25)], false)).toBe(
    "3 pomodoros on honk and 1 on big",
  );
  expect(leftOpenSummary([entry("honk", 25)], true)).toBe("1 pomodoro on honk");
  expect(leftOpenSummary([], true)).toBe("no pomodoros, a conversation with the coach");
  expect(leftOpenSummary([], false)).toBe("no pomodoros, remex was only started");
});

test("the facts of the week have the same lines for each project, under their 7 days", () => {
  const block = weekFactsBlock({
    from: "2026-12-03" as Day,
    to: DAY,
    projects: [github("honk")],
    entries: [entry("honk", 25), entry("honk", 25)],
    github: new Map([[name("honk"), read(prs([7]), 2)]]),
    timer: IDLE,
  });
  expect(block).toBe(
    [
      "The 7 days from 2026-12-03 to 2026-12-09, today included.",
      "Focused in total: 50m in 2 pomodoros.",
      'honk | focused 50m in 2 pomodoros | 1 pull request merged: 1 (PR #7) for milestone "Hosted honk", 0 not | 2 issues of "Hosted honk" closed',
    ].join("\n"),
  );
});

test("the facts of the time away: how long ago, and what moved on GitHub in each project", () => {
  const block = awayFactsBlock({
    lastDay: "2026-12-01" as Day,
    today: "2026-12-10" as Day,
    projects: [github("honk"), github("big")],
    github: new Map([
      [name("honk"), read(prs([], [775, 776]), 0, { milestone: "none" })],
      [name("big"), read([], 0, { milestone: "none" })],
    ]),
  });
  expect(block).toBe(
    [
      "The last day with remex was 2026-12-01, 9 days ago. On GitHub since then:",
      "honk | 2 pull requests merged: PR #775, PR #776 | no milestone",
      "big | no pull requests merged | no milestone",
    ].join("\n"),
  );
});
