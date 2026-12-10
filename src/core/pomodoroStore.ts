// The pomodoro record in REMEX_DIR/pomodoros/. It is the one owner of
// focused time: the sidebar and the close of the day both read it.
//
//   pomodoros/2026-12-09.jsonl   one line per finished or cut pomodoro of that day
//   pomodoros/running.json       the timer that runs now, and when remex last saw it

import { join } from "node:path";
import { type Day, dayOf } from "../shared/day.ts";
import { appendLines, listNames, readJson, readLines, removeFile, writeJson } from "./dataFiles.ts";
import { daysIn } from "./files.ts";
import type { PomodoroEntry, Timer } from "./pomodoro.ts";

/** The running timer as saved, with the last time remex was known to run. */
export interface Running {
  timer: Exclude<Timer, { kind: "idle" }>;
  seen: Date;
}

export class PomodoroStore {
  readonly #dir: string;

  /** `dir` is REMEX_DIR. */
  constructor(dir: string) {
    this.#dir = join(dir, "pomodoros");
  }

  /**
   * The pomodoros of `day`, oldest first. A line of another shape, such as
   * from a hand edit, is skipped, as a line that does not parse is.
   */
  async entries(day: Day): Promise<PomodoroEntry[]> {
    return (await readLines(this.#dayFile(day))).filter(isEntry);
  }

  /** The days with pomodoros, oldest first. */
  async days(): Promise<Day[]> {
    return daysIn(await listNames(this.#dir), ".jsonl");
  }

  /**
   * Adds `entry` to the record of the day it started in. A pomodoro already
   * there, by its start, is not added again: a quit between this write and
   * the save of running.json must not count it twice after a restart.
   */
  async record(entry: PomodoroEntry): Promise<void> {
    const day = dayOf(new Date(entry.start));
    if ((await this.entries(day)).some((e) => e.start === entry.start)) return;
    await appendLines(this.#dayFile(day), [entry]);
  }

  /** The timer that ran when remex stopped, or null. A file of another shape, such as from a hand edit, reads as none. */
  async running(): Promise<Running | null> {
    const saved = await readJson(this.#runningFile());
    if (!isSavedRunning(saved)) return null;
    const timer = saved.timer;
    const end = new Date(timer.end);
    const seen = new Date(saved.seen);
    if (timer.kind === "work") {
      return { timer: { ...timer, start: new Date(timer.start), end }, seen };
    }
    return { timer: { kind: "break", end }, seen };
  }

  /** Saves the timer that runs now, or forgets it when it is idle. */
  async saveRunning(timer: Timer, seen: Date): Promise<void> {
    if (timer.kind === "idle") {
      await removeFile(this.#runningFile());
      return;
    }
    await writeJson(this.#runningFile(), { timer, seen });
  }

  #dayFile(day: Day): string {
    return join(this.#dir, `${day}.jsonl`);
  }

  #runningFile(): string {
    return join(this.#dir, "running.json");
  }
}

function isEntry(value: unknown): value is PomodoroEntry {
  const entry = value as PomodoroEntry | null;
  return (
    typeof entry?.project === "string" &&
    typeof entry.intention === "string" &&
    typeof entry.start === "string" &&
    Number.isFinite(entry.minutes) &&
    typeof entry.cut === "boolean"
  );
}

function isSavedRunning(value: unknown): value is SavedRunning {
  const saved = value as SavedRunning | null;
  if (typeof saved?.seen !== "string" || typeof saved.timer?.end !== "string") return false;
  const timer = saved.timer;
  if (timer.kind === "break") return true;
  return (
    timer.kind === "work" &&
    typeof timer.number === "number" &&
    typeof timer.project === "string" &&
    typeof timer.intention === "string" &&
    typeof timer.start === "string"
  );
}

/** running.json as JSON gives it back: the dates are ISO strings. */
interface SavedRunning {
  timer:
    | { kind: "work"; number: number; project: PomodoroEntry["project"]; intention: string; start: string; end: string }
    | { kind: "break"; end: string };
  seen: string;
}
