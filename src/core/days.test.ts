import { expect, test } from "bun:test";
import type { Day } from "../shared/day.ts";
import { dayFile, lastDayBefore } from "./days.ts";

test("a day's file is named by its date", () => {
  expect(dayFile("2026-12-09" as Day)).toBe("days/2026-12-09.md");
});

test("the last day before today skips today, later days and other files", () => {
  const names = ["2026-12-09.md", "2026-12-01.md", "notes.md", "2026-12-07.md", "2026-12-10.md", "2026-12-08.md.bak"];
  expect(lastDayBefore(names, "2026-12-09" as Day)).toBe("days/2026-12-07.md");
  expect(lastDayBefore(["2026-12-09.md"], "2026-12-09" as Day)).toBeNull();
  expect(lastDayBefore([], "2026-12-09" as Day)).toBeNull();
});
