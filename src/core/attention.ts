// The facts that need attention, such as a red CI on main. Each one is its
// own read, done again at every refresh. Unlike a project's facts, a read
// that fails is never covered by an older value: an old red or green would
// mislead. Each goes on a line under its project's line in the facts block.
//
// The decisions are pure functions of plain values (failedWorkflows). The
// reads are in github.ts; remex.ts puts the parts together.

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
  /** By the developer (the login `gh` uses) or by bots, oldest first. */
  mine: Pull[];
  /** By other people: only a count, since their titles are text from outside. */
  others: number;
  /** Open pull requests that were not read, the oldest of a repo with many: their authors are not known. */
  unread: number;
}

/** The state of the checks on a pull request's newest commit. */
export type Checks = "pass" | "fail" | "running" | "none";

/** An open pull request by the developer or a bot. */
export interface Pull {
  number: number;
  /** Written by the developer, or by a bot. */
  title: string;
  opened: Date;
  draft: boolean;
  checks: Checks;
  conflicts: boolean;
}

/**
 * A read that throws, such as a bug in parsing, becomes a failed read, so it
 * does not take the other parts of `Attention` with it.
 */
export function settled<T>(read: Promise<Read<T>>): Promise<Read<T>> {
  return read.catch((err) => ({ ok: false, error: String(err) }));
}
