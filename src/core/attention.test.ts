import { expect, test } from "bun:test";
import { failedWorkflows, localWorktree, type Run } from "./attention.ts";
import type { RepoSlug } from "./repo.ts";

const repo = "me/honk" as RepoSlug;

/** One run as remex keeps it: on me/honk, from a push, passed. */
function run(overrides: Partial<Run> = {}): Run {
  return {
    status: "completed",
    conclusion: "success",
    event: "push",
    headRepo: "me/honk",
    updatedAt: new Date("2026-12-09T13:00:00Z"),
    ...overrides,
  };
}

test("a workflow failed when its newest run on the branch failed", () => {
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 9, hour));
  expect(
    failedWorkflows(
      [
        // Newest first, as GitHub lists them.
        { name: "ci", runs: [run({ conclusion: "failure", updatedAt: at(14) }), run({ updatedAt: at(12) })] },
        { name: "release", runs: [run({ updatedAt: at(13) }), run({ conclusion: "failure", updatedAt: at(11) })] },
        { name: "nightly", runs: [run({ conclusion: "timed_out", updatedAt: at(10) })] },
        { name: "docs", runs: [run({ conclusion: "cancelled" })] },
        { name: "new", runs: [] },
      ],
      repo,
    ),
  ).toEqual([
    { workflow: "ci", at: at(14) },
    { workflow: "nightly", at: at(10) },
  ]);
});

test("a run still going adds nothing, even after a failure", () => {
  const runs = [run({ status: "in_progress", conclusion: null }), run({ conclusion: "failure" })];
  expect(failedWorkflows([{ name: "ci", runs }], repo)).toEqual([]);
});

test("runs from a fork or a pull request do not count", () => {
  const fromOthers = [
    run({ conclusion: "failure", headRepo: "stranger/honk" }),
    run({ conclusion: "failure", event: "pull_request_target" }),
    run({ conclusion: "failure", headRepo: "" }),
  ];
  expect(failedWorkflows([{ name: "ci", runs: [...fromOthers, run()] }], repo)).toEqual([]);
  // GitHub's repo names ignore case.
  expect(failedWorkflows([{ name: "ci", runs: [run({ conclusion: "failure", headRepo: "Me/Honk" })] }], repo)).toHaveLength(1);
});

test("a worktree needs attention for changes not committed, commits not pushed, or both, as of the newest", () => {
  const base = { path: "~/code/honk", branch: "main" };
  const early = new Date(2026, 11, 7, 9, 0);
  const late = new Date(2026, 11, 9, 9, 0);
  expect(localWorktree({ ...base, changed: [], unpushed: [] })).toBeNull();
  expect(localWorktree({ ...base, changed: [early, late], unpushed: [] })).toEqual({ ...base, uncommitted: true, unpushed: 0, newest: late });
  expect(localWorktree({ ...base, changed: [], unpushed: [late, early] })).toEqual({ ...base, uncommitted: false, unpushed: 2, newest: late });
  expect(localWorktree({ ...base, changed: [early], unpushed: [late] })).toEqual({ ...base, uncommitted: true, unpushed: 1, newest: late });
  expect(localWorktree({ ...base, changed: [late], unpushed: [early] })?.newest).toEqual(late);
});
