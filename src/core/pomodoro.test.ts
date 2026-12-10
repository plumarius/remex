import { expect, test } from "bun:test";
import { type Day, dayOf } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";
import {
  catchUp,
  countdown,
  durationLine,
  focusedMinutes,
  type PomodoroEntry,
  recentFocus,
  startWork,
  stop,
  type Timer,
  timerLine,
} from "./pomodoro.ts";

const LENGTHS = { workMinutes: 25, breakMinutes: 5 };
const honk = "honk" as ProjectName;
/** 10:00 plus `minutes`, on 2026-12-09. */
const at = (minutes: number, seconds = 0) => new Date(2026, 11, 9, 10, minutes, seconds);
/** One tick at `now`, a second after the one before. */
const tick = (timer: Timer, now: Date) => catchUp({ timer, seen: new Date(now.getTime() - 1000), now, lengths: LENGTHS });
const work = startWork({ project: honk, intention: "server login", earlier: 1, now: at(0), lengths: LENGTHS });

test("a pomodoro starts with its number in the day and its end", () => {
  expect(work).toEqual({ kind: "work", number: 2, project: honk, intention: "server login", start: at(0), end: at(25) });
});

test("a full pomodoro: work, then the break by itself, then nothing", () => {
  expect(tick(work, at(24, 59))).toEqual({ timer: work, done: null, events: [] });

  const atEnd = tick(work, at(25));
  expect(atEnd.timer).toEqual({ kind: "break", end: at(30) });
  expect(atEnd.done).toEqual({ project: honk, intention: "server login", start: at(0).toISOString(), minutes: 25, cut: false });
  expect(atEnd.events).toEqual([{ kind: "work done", project: honk, intention: "server login" }]);

  expect(tick(atEnd.timer, at(30))).toEqual({ timer: { kind: "idle" }, done: null, events: [{ kind: "break done" }] });
});

test("a tick that comes late, but within 2 minutes, still records the work whole and ends the break", () => {
  const { timer, done, events } = catchUp({ timer: work, seen: at(29), now: at(31), lengths: LENGTHS });
  expect(timer).toEqual({ kind: "idle" });
  expect(done).toMatchObject({ minutes: 25, cut: false });
  expect(events.map((e) => e.kind)).toEqual(["work done", "break done"]);
});

test("/stop cuts the work with its real minutes, rounded down", () => {
  expect(stop(work, at(12, 40))).toEqual({
    timer: { kind: "idle" },
    done: { project: honk, intention: "server login", start: at(0).toISOString(), minutes: 12, cut: true },
  });
});

test("/stop during a break just ends it", () => {
  expect(stop({ kind: "break", end: at(30) }, at(27))).toEqual({ timer: { kind: "idle" }, done: null });
});

test("a restart before the end goes on with the same pomodoro", () => {
  expect(catchUp({ timer: work, seen: at(10), now: at(15), lengths: LENGTHS })).toEqual({ timer: work, done: null, events: [] });
});

test("a restart or a wake after the end records the pomodoro as cut, up to when remex last ran", () => {
  const { timer, done, events } = catchUp({ timer: work, seen: at(10), now: at(40), lengths: LENGTHS });
  expect(timer).toEqual({ kind: "idle" });
  expect(done).toMatchObject({ minutes: 10, cut: true });
  expect(events).toEqual([]);
});

test("a restart during a break: the break goes on, or is over", () => {
  const breakNow = { kind: "break", end: at(30) } as const;
  const restart = (now: Date) => catchUp({ timer: breakNow, seen: at(26), now, lengths: LENGTHS });
  expect(restart(at(28))).toEqual({ timer: breakNow, done: null, events: [] });
  expect(restart(at(31))).toEqual({ timer: { kind: "idle" }, done: null, events: [] });
});

test("a pomodoro across 4:00 belongs to the day it started in", () => {
  const late = startWork({ project: honk, intention: "late", earlier: 0, now: new Date(2026, 11, 10, 3, 50), lengths: LENGTHS });
  const { done } = tick(late, new Date(2026, 11, 10, 4, 15));
  expect(dayOf(new Date(done?.start ?? ""))).toBe("2026-12-09" as Day);
});

test("the focused minutes add up finished and cut pomodoros per project", () => {
  const entry = (project: string, minutes: number, cut: boolean): PomodoroEntry => ({
    project: project as ProjectName,
    intention: "x",
    start: at(0).toISOString(),
    minutes,
    cut,
  });
  const minutes = focusedMinutes([entry("honk", 25, false), entry("big", 10, true), entry("honk", 12, true)]);
  expect(Object.fromEntries(minutes)).toEqual({ honk: 37, big: 10 });
  expect([...minutes.keys()]).toEqual(["honk", "big"] as ProjectName[]);
});

test("the lines the screen shows", () => {
  expect(durationLine(75)).toBe("1h 15m");
  expect(durationLine(40)).toBe("40m");
  expect(durationLine(120)).toBe("2h");
  expect(countdown(1062)).toBe("17:42");
  expect(countdown(0.2)).toBe("0:01");
  expect(countdown(-3)).toBe("0:00");

  expect(timerLine({ kind: "idle" }, at(0))).toBeNull();
  expect(timerLine(work, at(7, 18))).toBe('pomodoro 2 | honk | "server login" | 17:42');
  expect(timerLine({ kind: "break", end: at(30) }, at(25, 48))).toBe("break | 4:12");
  const long = { ...work, intention: "a very long intention that goes on and on" };
  expect(timerLine(long, at(0))).toBe('pomodoro 2 | honk | "a very long intention that ..." | 25:00');
});

test("a break that ended while remex did not run ends quietly", () => {
  const breakNow = { kind: "break", end: at(30) } as const;
  expect(catchUp({ timer: breakNow, seen: at(26), now: at(240), lengths: LENGTHS })).toEqual({
    timer: { kind: "idle" },
    done: null,
    events: [],
  });
});

test("recent focus adds up the 7 days up to today and keeps the newest day of each project", () => {
  const day = (d: string, ...entries: [string, number][]) => ({
    day: d as Day,
    entries: entries.map(([project, minutes]) => ({ project: project as ProjectName, intention: "x", start: "", minutes, cut: false })),
  });
  const days = [day("2026-12-01", ["old", 30]), day("2026-12-02", ["honk", 50]), day("2026-12-03", ["honk", 40], ["big", 5])];
  // 2026-12-02 is 7 days before 2026-12-09: outside the 7 days, but still the last day of a project.
  expect(Object.fromEntries(recentFocus(days, "2026-12-09" as Day))).toEqual({
    old: { minutes: 0, lastDay: "2026-12-01" as Day },
    honk: { minutes: 40, lastDay: "2026-12-03" as Day },
    big: { minutes: 5, lastDay: "2026-12-03" as Day },
  });

  // Today's pomodoros go on top of the days before, without changing them.
  const before = recentFocus(days, "2026-12-09" as Day);
  const now = recentFocus([day("2026-12-09", ["honk", 25])], "2026-12-09" as Day, before);
  expect(now.get(honk)).toEqual({ minutes: 65, lastDay: "2026-12-09" as Day });
  expect(before.get(honk)).toEqual({ minutes: 40, lastDay: "2026-12-03" as Day });
});
