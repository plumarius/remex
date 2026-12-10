import { describe, expect, test } from "bun:test";
import type { Day } from "../shared/day.ts";
import { ageLine, currentMilestone, dueLine, type Milestone, nextFactsState, progressLine } from "./facts.ts";

const day = (d: string) => d as Day;
const milestone = (number: number, due: string | null): Milestone => ({
  number,
  title: `m${number}`,
  due: due === null ? null : day(due),
  open: 1,
  closed: 1,
});

describe("the current milestone", () => {
  test("is the one with the nearest due date", () => {
    const ms = [milestone(1, "2027-03-01"), milestone(2, "2027-01-10"), milestone(3, "2027-02-01")];
    expect(currentMilestone(ms)?.number).toBe(2);
  });

  test("a milestone without a due date comes after every one with a date", () => {
    expect(currentMilestone([milestone(1, null), milestone(2, "2030-01-01")])?.number).toBe(2);
    expect(currentMilestone([milestone(1, null), milestone(2, null)])?.number).toBe(1);
  });

  test("a late milestone is still the nearest", () => {
    expect(currentMilestone([milestone(1, "2027-01-01"), milestone(2, "2026-11-01")])?.number).toBe(2);
  });

  test("two on the same date go by number, whatever GitHub's order", () => {
    expect(currentMilestone([milestone(9, "2027-01-01"), milestone(4, "2027-01-01")])?.number).toBe(4);
  });

  test("no open milestone gives null", () => {
    expect(currentMilestone([])).toBeNull();
  });
});

test.each([
  ["2027-01-08", "due in 30 days"],
  ["2026-12-10", "due tomorrow"],
  ["2026-12-09", "due today"],
  ["2026-12-08", "1 day late"],
  ["2026-12-04", "5 days late"],
  [null, "no due date"],
])("due %s -> %s", (due, line) => {
  expect(dueLine(due === null ? null : day(due), day("2026-12-09"))).toBe(line);
});

test("the progress line counts closed out of closed plus open", () => {
  expect(progressLine({ number: 1, title: "x", due: null, open: 34, closed: 11 })).toBe("11 of 45 issues closed");
});

test("the age of the last change counts remex days", () => {
  const today = day("2026-12-09");
  expect(ageLine(new Date(2026, 11, 9, 10, 0), today)).toBe("today");
  // 01:30 on the 10th still belongs to the 9th.
  expect(ageLine(new Date(2026, 11, 10, 1, 30), today)).toBe("today");
  expect(ageLine(new Date(2026, 11, 8, 23, 0), today)).toBe("yesterday");
  expect(ageLine(new Date(2026, 10, 25, 12, 0), today)).toBe("14 days ago");
  expect(ageLine(null, today)).toBe("no commits yet");
});

describe("a read of the facts", () => {
  const facts = { milestone: null, lastChange: null, ci: { ok: true as const, branch: "main", failed: [] } };
  const at = new Date(2026, 11, 9, 10, 40);
  const later = new Date(2026, 11, 9, 10, 50);

  test("that works gives fresh values", () => {
    expect(nextFactsState({ kind: "reading" }, { ok: true, facts }, at)).toEqual({ kind: "known", facts, readAt: at, stale: null });
  });

  test("that fails first says why, with no values", () => {
    expect(nextFactsState({ kind: "reading" }, { ok: false, error: "no network" }, at)).toEqual({ kind: "failed", error: "no network" });
  });

  test("that fails later keeps the last values, marked stale since their read", () => {
    const known = nextFactsState({ kind: "reading" }, { ok: true, facts }, at);
    expect(nextFactsState(known, { ok: false, error: "no network" }, later)).toEqual({
      kind: "known",
      // CI is not kept: an old red or green would mislead.
      facts: { ...facts, ci: { ok: false, error: "the read of the other facts failed" } },
      readAt: at,
      stale: "no network",
    });
  });

  test("that works again is fresh again", () => {
    const stale = { kind: "known" as const, facts, readAt: at, stale: "no network" };
    expect(nextFactsState(stale, { ok: true, facts }, later)).toEqual({ kind: "known", facts, readAt: later, stale: null });
  });
});
