import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HISTORY_SIZE, InputHistoryStore, remember } from "./inputHistory.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function store() {
  const dir = await mkdtemp(join(tmpdir(), "remex-history-"));
  dirs.push(dir);
  return { dir, store: new InputHistoryStore(dir) };
}

test("a sent line goes at the end of the history", () => {
  expect(remember(["/pomodoro honk login"], "hello")).toEqual(["/pomodoro honk login", "hello"]);
});

test("blank text and the same text twice in a row are not kept", () => {
  const history = ["hello"];
  expect(remember(history, "   ")).toBe(history);
  expect(remember(history, "hello")).toBe(history);
  expect(remember(["hello", "bye"], "hello")).toEqual(["hello", "bye", "hello"]);
});

test("the history keeps only the newest lines", () => {
  const full = Array.from({ length: HISTORY_SIZE }, (_, i) => `line ${i}`);
  const next = remember(full, "newest");
  expect(next.length).toBe(HISTORY_SIZE);
  expect(next[0]).toBe("line 1");
  expect(next.at(-1)).toBe("newest");
});

test("the saved history reads back, line breaks included", async () => {
  const { store: s } = await store();
  expect(await s.read()).toEqual([]);
  await s.save(["first", "two\nlines"]);
  expect(await s.read()).toEqual(["first", "two\nlines"]);
});

test("a history file of another shape reads as none", async () => {
  const { dir, store: s } = await store();
  await writeFile(join(dir, "input-history.json"), JSON.stringify({ lines: ["hello"] }));
  expect(await s.read()).toEqual([]);
  await writeFile(join(dir, "input-history.json"), JSON.stringify(["hello", 42]));
  expect(await s.read()).toEqual([]);
});
