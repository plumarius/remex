import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Day } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";
import type { PomodoroEntry } from "./pomodoro.ts";
import { PomodoroStore } from "./pomodoroStore.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function store() {
  const dir = await mkdtemp(join(tmpdir(), "remex-pomodoros-"));
  dirs.push(dir);
  return { dir, store: new PomodoroStore(dir) };
}

const honk = "honk" as ProjectName;
const entry = (start: Date, minutes = 25): PomodoroEntry => ({
  project: honk,
  intention: "server login",
  start: start.toISOString(),
  minutes,
  cut: false,
});

test("each pomodoro goes in the file of the day it started in, also before 4:00", async () => {
  const { dir, store: s } = await store();
  await s.record(entry(new Date(2026, 11, 9, 10, 0)));
  await s.record(entry(new Date(2026, 11, 10, 3, 50), 12));
  await s.record(entry(new Date(2026, 11, 10, 9, 0)));

  expect((await readdir(join(dir, "pomodoros"))).sort()).toEqual(["2026-12-09.jsonl", "2026-12-10.jsonl"]);
  expect((await s.entries("2026-12-09" as Day)).map((e) => e.minutes)).toEqual([25, 12]);
  expect(await s.entries("2026-12-11" as Day)).toEqual([]);
});

test("the running timer comes back with its dates, and idle removes it", async () => {
  const { store: s } = await store();
  expect(await s.running()).toBeNull();

  const timer = {
    kind: "work",
    number: 1,
    project: honk,
    intention: "server login",
    start: new Date(2026, 11, 9, 10, 0),
    end: new Date(2026, 11, 9, 10, 25),
  } as const;
  const seen = new Date(2026, 11, 9, 10, 7);
  await s.saveRunning(timer, seen);
  expect(await s.running()).toEqual({ timer, seen });

  const breakTimer = { kind: "break", end: new Date(2026, 11, 9, 10, 30) } as const;
  await s.saveRunning(breakTimer, seen);
  expect(await s.running()).toEqual({ timer: breakTimer, seen });

  await s.saveRunning({ kind: "idle" }, seen);
  expect(await s.running()).toBeNull();
});

test("a pomodoro already in the record is not added twice", async () => {
  const { store: s } = await store();
  const start = new Date(2026, 11, 9, 10, 0);
  await s.record(entry(start));
  await s.record({ ...entry(start, 24), cut: true });
  expect(await s.entries("2026-12-09" as Day)).toEqual([entry(start)]);
});

test("a running.json of another shape reads as no timer", async () => {
  const { dir, store: s } = await store();
  await Bun.write(join(dir, "pomodoros", "running.json"), "{}");
  expect(await s.running()).toBeNull();
});

test("a line of another shape in a day's record is skipped, as a broken line is", async () => {
  const { dir, store: s } = await store();
  const good = entry(new Date(2026, 11, 9, 10, 0));
  const lines = [JSON.stringify(good), "null", "{}", JSON.stringify({ ...good, minutes: "25" }), "{half"];
  await Bun.write(join(dir, "pomodoros", "2026-12-09.jsonl"), `${lines.join("\n")}\n`);
  expect(await s.entries("2026-12-09" as Day)).toEqual([good]);
});

test("the days with pomodoros, oldest first, and none before the first", async () => {
  const { store: s } = await store();
  expect(await s.days()).toEqual([]);
  await s.record(entry(new Date(2026, 11, 9, 10, 0)));
  await s.record(entry(new Date(2026, 11, 7, 10, 0)));
  await s.saveRunning({ kind: "break", end: new Date(2026, 11, 9, 10, 30) }, new Date(2026, 11, 9, 10, 26));
  expect(await s.days()).toEqual(["2026-12-07", "2026-12-09"] as Day[]);
});
