import { expect, test } from "bun:test";
import type { Day } from "../shared/day.ts";
import type { ProjectName } from "./config.ts";
import { dayFile, daysIn, isClosed, lastDayBefore, notesOf, partOf, projectFile } from "./files.ts";

test("a day's file is named by its date", () => {
  expect(dayFile("2026-12-09" as Day)).toBe("days/2026-12-09.md");
});

test("the last day before today skips today, later days and other files", () => {
  const names = ["2026-12-09.md", "2026-12-01.md", "notes.md", "2026-12-07.md", "2026-12-10.md", "2026-12-08.md.bak"];
  expect(lastDayBefore(names, "2026-12-09" as Day)).toBe("days/2026-12-07.md");
  expect(lastDayBefore(["2026-12-09.md"], "2026-12-09" as Day)).toBeNull();
  expect(lastDayBefore([], "2026-12-09" as Day)).toBeNull();
});

test("a project's file is named by the project", () => {
  expect(projectFile("honk" as ProjectName)).toBe("projects/honk.md");
});

const DAY_FILE = `# 2026-12-09

## Plan
Finish the server login.
Then the logout page.

## What happened
2h 30m focused.

## Resume notes
### honk
Restart at the cookie.
`;

test("a part of a day file is the text under its heading, up to the next one", () => {
  expect(partOf(DAY_FILE, "Plan")).toBe("Finish the server login.\nThen the logout page.");
  expect(partOf(DAY_FILE, "Resume notes")).toBe("### honk\nRestart at the cookie.");
  expect(partOf(DAY_FILE, "How I saw it")).toBeNull();
  expect(partOf("## Plan\n\n## What happened\nx", "Plan")).toBeNull();
});

test("a day is closed when its file has the part What happened", () => {
  expect(isClosed(DAY_FILE)).toBe(true);
  expect(isClosed("# 2026-12-09\n\n## Plan\nFinish the login.\n")).toBe(false);
});

test("the days that file names are named after, oldest first", () => {
  expect(daysIn(["2026-12-09.jsonl", "2026-12-07.jsonl", "running.json", "notes.jsonl", "2026-12-08.md"], ".jsonl")).toEqual([
    "2026-12-07",
    "2026-12-09",
  ] as Day[]);
});

test("notesOf trims the notes, and has none for a missing or blank file", () => {
  expect(notesOf("\nOne thing at a time.\n\n")).toBe("One thing at a time.");
  expect(notesOf(" \n\n")).toBeNull();
  expect(notesOf(null)).toBeNull();
});
