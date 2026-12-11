// A Host for tests: a fixed clock, GitHub facts from a table, and a coach that
// says back what it got.

import type { Attention, GitHubAttention, LocalWork, Read } from "./attention.ts";
import type { TranscriptEntry } from "./coach.ts";
import type { Message } from "./coachMessages.ts";
import type { DayStatus } from "./files.ts";
import type { FactsResult, MilestoneIssues } from "./facts.ts";
import type { DayWorkResult } from "./github.ts";
import type { PomodoroEntry, Timer } from "./pomodoro.ts";
import type { Running } from "./pomodoroStore.ts";
import { type NewIssue, type NewMilestone, type Proposal, proposalFileText } from "./proposal.ts";
import type { Host } from "./remex.ts";
import { type Day, dayOf } from "../shared/day.ts";

/** 2026-12-09 at 10:40 local time, a Wednesday. */
export const TEST_NOW = new Date(2026, 11, 9, 10, 40);

/** Nothing needs attention: a green main, no open pull requests, and all work pushed. Tests spread it and change one part. */
export const QUIET = {
  github: {
    ci: { ok: true, value: { branch: "main", failed: [] } },
    pulls: { ok: true, value: { mine: [], others: 0, unread: 0 } },
  },
  local: { ok: true, value: [] },
} satisfies Attention;

export function testHost(
  facts: Record<string, FactsResult> = {},
): Host & {
  now: Date;
  messages: Message[];
  news: (readonly string[])[];
  transcripts: Record<string, TranscriptEntry[]>;
  statuses: Record<string, DayStatus>;
  files: Set<string>;
  pomodoroEntries: PomodoroEntry[];
  running: Running | null;
  notifications: { title: string; body: string }[];
  attention: Record<string, GitHubAttention>;
  local: Record<string, Read<LocalWork>>;
  issues: Record<string, Read<MilestoneIssues>>;
  issueCalls: { repo: string; milestone: number }[];
  dayWork: Record<string, DayWorkResult>;
  dayWorkCalls: { repo: string; milestone: number | null; from: Date; to: Date }[];
  fileTexts: Record<string, string>;
  fileChanges: Record<string, Date>;
  savedHistory: readonly string[];
  savedCurrent: string | null;
  proposalFiles: Record<string, string>;
  created: { repo: string; milestone: NewMilestone }[];
  createdIssues: { repo: string; issue: NewIssue }[];
  createFails: Set<string>;
} {
  const host = {
    now: TEST_NOW,
    /** Each message the coach got. */
    messages: [] as Message[],
    /** The news that came with each message. */
    news: [] as (readonly string[])[],
    /** What coach.transcript(day) reads, by day. */
    transcripts: {} as Record<string, TranscriptEntry[]>,
    /** Where each day stands; a day not in it is new. */
    statuses: {} as Record<string, DayStatus>,
    /** The files coach.hasFile() finds, such as "projects/honk.md". */
    files: new Set<string>(),
    /** The pomodoro record, all days. */
    pomodoroEntries: [] as PomodoroEntry[],
    /** What running.json holds. */
    running: null as Running | null,
    /** Each desktop notification sent. */
    notifications: [] as { title: string; body: string }[],
    notify: (body: string, title: string) => {
      host.notifications.push({ title, body });
      return true;
    },
    clock: { now: () => host.now },
    quit: () => {},
    readFacts: async (repo: string) => facts[repo] ?? { ok: false as const, error: `no facts for '${repo}'` },
    /** What readMainCi and readPulls answer, by repo. A repo not in it has nothing that needs attention. */
    attention: {} as Record<string, GitHubAttention>,
    readMainCi: async (repo: string) => (host.attention[repo] ?? QUIET.github).ci,
    readPulls: async (repo: string) => (host.attention[repo] ?? QUIET.github).pulls,
    /** What readLocalWork answers, by the clone's path. A clone not in it has all its work pushed. */
    local: {} as Record<string, Read<LocalWork>>,
    readLocalWork: async (clone: string) => host.local[clone] ?? QUIET.local,
    /** What readMilestoneIssues answers, by repo, and each call it got. */
    issues: {} as Record<string, Read<MilestoneIssues>>,
    issueCalls: [] as { repo: string; milestone: number }[],
    readMilestoneIssues: async (repo: string, milestone: number) => {
      host.issueCalls.push({ repo, milestone });
      return host.issues[repo] ?? { ok: false as const, error: `no issues for '${repo}'` };
    },
    /** What readDayWork answers, by repo, and each call it got. */
    dayWork: {} as Record<string, DayWorkResult>,
    dayWorkCalls: [] as { repo: string; milestone: number | null; from: Date; to: Date }[],
    readDayWork: async (repo: string, range: { milestone: number | null; from: Date; to: Date }) => {
      host.dayWorkCalls.push({ repo, ...range });
      return host.dayWork[repo] ?? { ok: false as const, error: `no day work for '${repo}'` };
    },
    /** The proposal files, by project. */
    proposalFiles: {} as Record<string, string>,
    proposals: {
      read: async (project: string) => host.proposalFiles[project] ?? null,
      write: async (project: string, proposal: Proposal) => {
        host.proposalFiles[project] = proposalFileText(proposal);
        return host.proposalFiles[project];
      },
      remove: async (project: string) => {
        delete host.proposalFiles[project];
      },
    },
    /** Each milestone createMilestone made, in order: the first gets number 101. */
    created: [] as { repo: string; milestone: NewMilestone }[],
    /** Each issue createIssue made, in order: the first gets number 201. */
    createdIssues: [] as { repo: string; issue: NewIssue }[],
    /** The titles of milestones and issues that createMilestone and createIssue fail to make, with HTTP 422. */
    createFails: new Set<string>(),
    createMilestone: async (repo: string, milestone: NewMilestone) => {
      if (host.createFails.has(milestone.title)) return { ok: false as const, error: "gh: Validation Failed (HTTP 422)" };
      host.created.push({ repo, milestone });
      return { ok: true as const, value: 100 + host.created.length };
    },
    createIssue: async (repo: string, issue: NewIssue) => {
      if (host.createFails.has(issue.title)) return { ok: false as const, error: "gh: Validation Failed (HTTP 422)" };
      host.createdIssues.push({ repo, issue });
      return { ok: true as const, value: 200 + host.createdIssues.length };
    },
    /** What coach.fileChanged() gives, by path, such as "now.md". */
    fileChanges: {} as Record<string, Date>,
    /** What coach.readFile() reads, by path, such as "days/2026-12-09.md". */
    fileTexts: {} as Record<string, string>,
    coach: {
      // Streams "heard: <text>" in two pieces, or the kind of an opening.
      turn: async ({ message, news, onText }: { message: Message; news: readonly string[]; onText: (text: string) => void }) => {
        host.messages.push(message);
        host.news.push(news);
        const answer = message.kind === "you" ? `heard: ${message.text}` : `(${message.kind})`;
        onText(answer.slice(0, 3));
        onText(answer.slice(3));
        return { ok: true as const, text: answer };
      },
      transcript: async (day: string) => host.transcripts[day] ?? [],
      dayStatus: async (day: string) => host.statuses[day] ?? "new",
      setDayStatus: async (day: string, status: DayStatus) => {
        host.statuses[day] = status;
      },
      lastDayFile: async () => null,
      hasFile: async (path: string) => host.files.has(path),
      readFile: async (path: string) => host.fileTexts[path] ?? null,
      fileChanged: async (path: string) => host.fileChanges[path] ?? null,
      transcriptDays: async () => Object.keys(host.transcripts).sort() as Day[],
    },
    pomodoros: {
      entries: async (day: string) => host.pomodoroEntries.filter((e) => dayOf(new Date(e.start)) === day),
      days: async () => [...new Set(host.pomodoroEntries.map((e) => dayOf(new Date(e.start))))].sort(),
      record: async (entry: PomodoroEntry) => {
        host.pomodoroEntries.push(entry);
      },
      running: async () => host.running,
      saveRunning: async (timer: Timer, seen: Date) => {
        host.running = timer.kind === "idle" ? null : { timer, seen };
      },
    },
    /** What input-history.json holds. */
    savedHistory: [] as readonly string[],
    /** What current-project.json holds. */
    savedCurrent: null as string | null,
    current: {
      read: async () => host.savedCurrent,
      save: async (project: string) => {
        host.savedCurrent = project;
      },
    },
    history: {
      read: async () => [...host.savedHistory],
      save: async (history: readonly string[]) => {
        host.savedHistory = history;
      },
    },
  };
  return host;
}
