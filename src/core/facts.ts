// The facts about each project, from GitHub: its current milestone and its
// last change. remex gathers them with code, and no model is involved. The
// sidebar, the coach's opening and the close of the day all read this shape.
//
// The decisions are pure functions of plain values (currentMilestone,
// dueLine, ...). readFacts does the I/O, through a `gh` that is passed in.

import { type Day, dayOf, daysAgoLine, daysBetween } from "../shared/day.ts";
import type { RepoSlug } from "./repo.ts";

/** An open GitHub milestone, as remex keeps it. */
export interface Milestone {
  number: number;
  title: string;
  /** The due date, or null when the milestone has none. */
  due: Day | null;
  open: number;
  closed: number;
}

/** What remex knows about one project's repo at one moment. */
export interface Facts {
  /** The open milestone with the nearest due date, or null when there is none. */
  milestone: Milestone | null;
  /** Every open milestone, by number: a proposed issue may name one of them. */
  openMilestones: readonly Milestone[];
  /** When the newest commit on the default branch was made, or null for an empty repo. */
  lastChange: Date | null;
}

/**
 * The current milestone: the open one with the nearest due date. A milestone
 * without a due date comes after every one that has a date. Two with the same
 * date go by their number, so the order never depends on GitHub's.
 */
export function currentMilestone(milestones: readonly Milestone[]): Milestone | null {
  const sorted = [...milestones].sort((a, b) => {
    if (a.due !== b.due) {
      if (a.due === null) return 1;
      if (b.due === null) return -1;
      return a.due < b.due ? -1 : 1;
    }
    return a.number - b.number;
  });
  return sorted[0] ?? null;
}

/** Whether a milestone due on `due` is late on `today`. */
export function isLate(due: Day | null, today: Day): boolean {
  return due !== null && daysBetween(today, due) < 0;
}

/** "due in 30 days", "due tomorrow", "due today", "1 day late", "5 days late", or "no due date". */
export function dueLine(due: Day | null, today: Day): string {
  if (due === null) return "no due date";
  const days = daysBetween(today, due);
  if (isLate(due, today)) return `${plural(-days, "day")} late`;
  if (days === 0) return "due today";
  if (days === 1) return "due tomorrow";
  return `due in ${days} days`;
}

/** All the issues of a milestone: closed plus open. */
export function issueCount(milestone: Milestone): number {
  return milestone.closed + milestone.open;
}

/** "11 of 45 issues closed". */
export function progressLine(milestone: Milestone): string {
  return `${milestone.closed} of ${issueCount(milestone)} issues closed`;
}

/** "today", "yesterday", "14 days ago", or "no commits yet". */
export function ageLine(time: Date | null, today: Day): string {
  return time === null ? "no commits yet" : daysAgoLine(dayOf(time), today);
}

/** "1 day", "3 days". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The open issues of a milestone: the oldest few, and how many there are in all. */
export interface MilestoneIssues {
  /** The milestone's title. */
  title: string;
  /** The oldest open issues, oldest first. */
  oldest: OpenIssue[];
  /** All the open issues of the milestone. */
  total: number;
}

/**
 * An open issue. Its title is text from GitHub, so only an issue by someone
 * with access to the repo carries it: a stranger's title never reaches the coach.
 */
export type OpenIssue =
  /** By the repo's owner, a member of its organization, or a collaborator. */
  | { author: "inside"; number: number; title: string; labels: string[] }
  | { author: "outside"; number: number; labels: string[] };

/** One read of a project's facts from GitHub. */
export type FactsResult = { ok: true; facts: Facts } | { ok: false; error: string };

/** What the sidebar knows about one project's facts. */
export type FactsState =
  /** The first read has not ended yet. */
  | { kind: "reading" }
  /** The first read failed, so there are no values to show. */
  | { kind: "failed"; error: string }
  /** `stale` is the error of the last read when it failed, or null when the values are fresh. */
  | { kind: "known"; facts: Facts; readAt: Date; stale: string | null };

/**
 * The state after one read. A failed read keeps the last values and marks
 * them stale, so the sidebar can say since when.
 */
export function nextFactsState(
  previous: FactsState,
  read: FactsResult,
  now: Date,
): FactsState {
  if (read.ok) return { kind: "known", facts: read.facts, readAt: now, stale: null };
  if (previous.kind === "known") return { ...previous, stale: read.error };
  return { kind: "failed", error: read.error };
}
