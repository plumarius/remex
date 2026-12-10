// The pomodoro: one project and one intention for a fixed time, then a break
// that starts by itself, then nothing.
//
//   idle --/pomodoro--> work --end--> break --end--> idle
//                        |              |
//                        +----/stop-----+--> idle (a cut pomodoro counts its real minutes)
//
// When remex did not run for a while (it was stopped, or the computer slept)
// and the work ended meanwhile, the work is cut at the last time remex ran.
//
// Everything here is pure: the time comes in as an argument, and the files are
// in pomodoroStore.ts. A pomodoro never calls the model.

import { type Day, daysBetween } from "../shared/day.ts";
import type { PomodoroSettings, ProjectName } from "./config.ts";

/** One finished or cut pomodoro, as the day's record keeps it. */
export interface PomodoroEntry {
  project: ProjectName;
  intention: string;
  /** When it started, as an ISO time. Its remex day is the day it started in. */
  start: string;
  minutes: number;
  /** Stopped before the end, with /stop or by a quit. */
  cut: boolean;
}

/** What runs now. */
export type Timer =
  | { kind: "idle" }
  /** `number` is its place in its day: 2 for the second pomodoro of the day. */
  | { kind: "work"; number: number; project: ProjectName; intention: string; start: Date; end: Date }
  | { kind: "break"; end: Date };

export type Work = Extract<Timer, { kind: "work" }>;

/** The lengths from config.json's 'pomodoro' section. */
export type Lengths = Pick<PomodoroSettings, "workMinutes" | "breakMinutes">;

/** Something the user may want to hear about, such as with a notification (#8). */
export type TimerEvent =
  | { kind: "work done"; project: ProjectName; intention: string }
  | { kind: "break done" };

const MINUTE = 60_000;

/** A gap this long since remex last looked at the timer means it did not run. A tick comes every second. */
const GAP_MS = 2 * MINUTE;

/** `earlier` is how many pomodoros its day already has. */
export function startWork({
  project,
  intention,
  earlier,
  now,
  lengths,
}: {
  project: ProjectName;
  intention: string;
  earlier: number;
  now: Date;
  lengths: Lengths;
}): Work {
  const end = new Date(now.getTime() + lengths.workMinutes * MINUTE);
  return { kind: "work", number: earlier + 1, project, intention, start: now, end };
}

/**
 * The timer at `now`, after remex last ran at `seen`: work that reached its
 * end becomes a break, and a break that reached its end becomes idle. Both
 * can happen in one step. But when remex did not run for a while and the work
 * ended meanwhile, the work is cut at `seen`, with no events.
 */
export function catchUp({
  timer,
  seen,
  now,
  lengths,
}: {
  timer: Timer;
  seen: Date;
  now: Date;
  lengths: Lengths;
}): { timer: Timer; done: PomodoroEntry | null; events: TimerEvent[] } {
  if (now.getTime() - seen.getTime() <= GAP_MS) return advance(timer, now, lengths);
  // remex did not run: what ended meanwhile ends quietly, with no events, so
  // no notification comes hours late.
  if (timer.kind === "work" && now >= timer.end) return { ...stop(timer, seen < timer.end ? seen : timer.end), events: [] };
  return { ...advance(timer, now, lengths), events: [] };
}

function advance(timer: Timer, now: Date, lengths: Lengths): { timer: Timer; done: PomodoroEntry | null; events: TimerEvent[] } {
  let done: PomodoroEntry | null = null;
  const events: TimerEvent[] = [];
  if (timer.kind === "work" && now >= timer.end) {
    done = entry(timer, lengths.workMinutes, false);
    events.push({ kind: "work done", project: timer.project, intention: timer.intention });
    timer = { kind: "break", end: new Date(timer.end.getTime() + lengths.breakMinutes * MINUTE) };
  }
  if (timer.kind === "break" && now >= timer.end) {
    events.push({ kind: "break done" });
    timer = { kind: "idle" };
  }
  return { timer, done, events };
}

/** /stop at `now`: work becomes a cut pomodoro with its real minutes; a break just ends. */
export function stop(timer: Timer, now: Date): { timer: Timer; done: PomodoroEntry | null } {
  if (timer.kind !== "work") return { timer: { kind: "idle" }, done: null };
  return { timer: { kind: "idle" }, done: entry(timer, minutesBetween(timer.start, now), true) };
}

/** The minutes in each project's pomodoros, in the order they first appear. */
export function focusedMinutes(entries: readonly PomodoroEntry[]): Map<ProjectName, number> {
  const minutes = new Map<ProjectName, number>();
  for (const { project, minutes: m } of entries) minutes.set(project, (minutes.get(project) ?? 0) + m);
  return minutes;
}

/** How many days, the day itself included, a project's recent focus adds up. */
export const FOCUS_DAYS = 7;

/** How many days, the day itself included, remex looks back for a project's last pomodoro. */
export const LOOKBACK_DAYS = 90;

/** One project's recent focus, for the coach. */
export interface RecentFocus {
  /** The minutes of the FOCUS_DAYS days up to the day it is for, that day included. */
  minutes: number;
  /** The newest day with a pomodoro on the project. */
  lastDay: Day;
}

/** The days of `days` that remex looks at for the recent focus on `today`: LOOKBACK_DAYS days up to it. */
export function lookback(days: readonly Day[], today: Day): Day[] {
  return days.filter((day) => {
    const ago = daysBetween(day, today);
    return ago >= 0 && ago < LOOKBACK_DAYS;
  });
}

/**
 * Each project's recent focus on `today`, from the pomodoros of `days`. A
 * project with no pomodoro in any of them is not in the map.
 */
export function recentFocus(
  days: readonly { day: Day; entries: readonly PomodoroEntry[] }[],
  today: Day,
): Map<ProjectName, RecentFocus> {
  const focus = new Map<ProjectName, RecentFocus>();
  for (const { day, entries } of days) {
    const ago = daysBetween(day, today);
    const counts = ago >= 0 && ago < FOCUS_DAYS;
    for (const { project, minutes } of entries) {
      const before = focus.get(project);
      focus.set(project, {
        minutes: (before?.minutes ?? 0) + (counts ? minutes : 0),
        lastDay: before === undefined || before.lastDay < day ? day : before.lastDay,
      });
    }
  }
  return focus;
}

/** 75 -> "1h 15m", 40 -> "40m", 120 -> "2h". */
export function durationLine(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** 1062 seconds -> "17:42". */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The longest intention the status bar shows whole. */
const INTENTION_MAX = 30;

/**
 * The timer as the status bar says it, or null when nothing runs:
 *
 *   pomodoro 2 | honk | "server login" | 17:42
 *   break | 4:12
 */
export function timerLine(timer: Timer, now: Date): string | null {
  const left = (end: Date) => countdown((end.getTime() - now.getTime()) / 1000);
  switch (timer.kind) {
    case "idle":
      return null;
    case "work": {
      // By characters, not UTF-16 units, so an emoji is never cut in half.
      const chars = [...timer.intention];
      const intention = chars.length > INTENTION_MAX ? `${chars.slice(0, INTENTION_MAX - 3).join("")}...` : timer.intention;
      return `pomodoro ${timer.number} | ${timer.project} | ${JSON.stringify(intention)} | ${left(timer.end)}`;
    }
    case "break":
      return `break | ${left(timer.end)}`;
    default:
      return timer satisfies never;
  }
}

function entry(work: Work, minutes: number, cut: boolean): PomodoroEntry {
  return { project: work.project, intention: work.intention, start: work.start.toISOString(), minutes, cut };
}

/** Whole minutes from `from` to `to`, rounded down. */
function minutesBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / MINUTE));
}
