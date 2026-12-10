// The facts that need attention, such as a red CI on main. Each one is its
// own read, done again at every refresh. Unlike a project's facts, a read
// that fails is never covered by an older value: an old red or green would
// mislead. Each goes on a line under its project's line in the facts block.
//
// The decisions are pure functions of plain values (failedWorkflows,
// openPulls). The reads are in github.ts.

import { type RepoSlug, sameRepo } from "./repo.ts";

/** One read: its value, or why it failed. */
export type Read<T> = { ok: true; value: T } | { ok: false; error: string };

/** What needs attention in one project. */
export interface Attention {
  ci: Read<MainCi>;
  pulls: Read<OpenPulls>;
}

/** CI on the default branch: the workflows whose newest run there failed. */
export interface MainCi {
  branch: string;
  failed: FailedRun[];
}

/** A workflow whose newest run on the default branch failed. */
export interface FailedRun {
  /** The workflow's name, from its file in the repo. */
  workflow: string;
  /** When the run ended. */
  at: Date;
}

/** A workflow run, as far as remex reads it. */
export interface Run {
  status: string;
  conclusion: string | null;
  event: string;
  /** The repo the run's commit comes from, such as "me/honk", or a fork's; "" when GitHub no longer knows it. */
  headRepo: string;
  updatedAt: Date;
}

/** One workflow and its newest runs on the default branch, newest first. */
export interface WorkflowRuns {
  /** The workflow's name, from its file in the repo. */
  name: string;
  runs: Run[];
}

/** The conclusions that count as a failure. A cancelled or skipped run does not. */
const FAILED: ReadonlySet<string | null> = new Set(["failure", "timed_out", "startup_failure"]);

/**
 * The workflows whose newest run failed. A workflow whose newest run is still
 * going adds nothing. Only runs of `repo` itself count: a pull request from a
 * fork can come from a branch named "main" too.
 */
export function failedWorkflows(workflows: readonly WorkflowRuns[], repo: RepoSlug): FailedRun[] {
  const failed: FailedRun[] = [];
  for (const { name, runs } of workflows) {
    const newest = runs.find((run) => !run.event.startsWith("pull_request") && sameRepo(run.headRepo, repo));
    if (newest?.status === "completed" && FAILED.has(newest.conclusion)) failed.push({ workflow: name, at: newest.updatedAt });
  }
  return failed;
}

/** The open pull requests of a repo. */
export interface OpenPulls {
  /** By the developer or by bots, oldest first, at most MAX_PULLS. */
  mine: Pull[];
  /** Those by the developer or by bots that did not fit in MAX_PULLS. */
  moreMine: number;
  /** By other people: only a count, since their titles are text from outside. */
  others: number;
  /** Open pull requests that were not read, the oldest of a repo with many: their authors are not known. */
  unread: number;
}

/** The most pull requests the coach sees by title, per repo. */
export const MAX_PULLS = 10;

/** The state of the checks on a pull request's newest commit. */
export type Checks = "pass" | "fail" | "running" | "none";

/** An open pull request, as the coach sees it. */
export interface Pull {
  number: number;
  /** Written by the developer, or by a bot. */
  title: string;
  opened: Date;
  draft: boolean;
  checks: Checks;
  conflicts: boolean;
}

/** An open pull request as read from GitHub, with its author. */
export interface OpenPull extends Pull {
  /** The author's login; null when the account is gone. */
  author: string | null;
  bot: boolean;
}

/**
 * Splits the open pull requests of a repo into the ones by `viewer`, the
 * login `gh` uses, or by bots, and a count of the rest. `total` counts every
 * open pull request; `pulls` can be some of them only.
 */
export function openPulls(pulls: readonly OpenPull[], total: number, viewer: string): OpenPulls {
  const mine = pulls
    .filter(({ author, bot }) => bot || author?.toLowerCase() === viewer.toLowerCase())
    .map(({ author: _, bot: __, ...pull }): Pull => pull)
    .sort((a, b) => a.opened.getTime() - b.opened.getTime());
  return {
    mine: mine.slice(0, MAX_PULLS),
    moreMine: Math.max(0, mine.length - MAX_PULLS),
    others: pulls.length - mine.length,
    unread: Math.max(0, total - pulls.length),
  };
}
