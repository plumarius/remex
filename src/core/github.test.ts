import { expect, test } from "bun:test";
import { chmod, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { RepoSlug } from "./repo.ts";
import { type Gh, readFacts, spawnGh } from "./github.ts";

const repo = "me/honk" as RepoSlug;

/** A fake `gh` that answers each path from `answers`, and records the calls. */
function fakeGh(answers: Record<string, unknown>): Gh & { calls: string[][] } {
  const calls: string[][] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    const path = args[1] ?? "";
    const key = Object.keys(answers).find((k) => path.includes(k));
    return key ? { ok: true as const, stdout: JSON.stringify(answers[key]) } : { ok: false as const, error: "HTTP 404" };
  };
  return Object.assign(gh, { calls });
}

test("the facts hold the current milestone and the last commit", async () => {
  const gh = fakeGh({
    "/milestones": [
      { number: 7, title: "Later", due_on: null, open_issues: 3, closed_issues: 0 },
      { number: 5, title: "Hosted honk", due_on: "2027-01-08T08:00:00Z", open_issues: 34, closed_issues: 11 },
    ],
    "/commits": [{ commit: { committer: { date: "2026-12-09T15:00:00Z" } } }],
  });
  expect(await readFacts(gh, repo)).toEqual({
    ok: true,
    facts: {
      milestone: { number: 5, title: "Hosted honk", due: "2027-01-08", open: 34, closed: 11 },
      lastChange: new Date("2026-12-09T15:00:00Z"),
    },
  } as never);
});

test("remex makes only read-only API calls", async () => {
  const gh = fakeGh({ "/milestones": [], "/commits": [] });
  await readFacts(gh, repo);
  for (const args of gh.calls) {
    expect(args[0]).toBe("api");
    expect(args).not.toContain("--method");
    expect(args).not.toContain("-X");
  }
});

test("a repo with no milestone and no commits", async () => {
  const gh = fakeGh({ "/milestones": [], "/commits": [] });
  expect(await readFacts(gh, repo)).toEqual({ ok: true, facts: { milestone: null, lastChange: null } });
});

test("a failed call is a failed read, with gh's message", async () => {
  const gh = fakeGh({ "/commits": [] });
  expect(await readFacts(gh, repo)).toEqual({ ok: false, error: "HTTP 404" });
});

test("an answer that is not a list of milestones is a failed read", async () => {
  const gh = fakeGh({ "/milestones": { message: "rate limited" }, "/commits": [] });
  expect(await readFacts(gh, repo)).toEqual({ ok: false, error: "unexpected milestones from GitHub for 'me/honk'" });
});

// dev/fakegh is what live checks use: these tests run it as the real subprocess.
const FAKEGH = resolve(import.meta.dir, "../../dev/fakegh");

test("dev/fakegh answers with two milestones for remex-demo/big", async () => {
  const result = await readFacts(spawnGh(FAKEGH), "remex-demo/big" as RepoSlug);
  expect(result.ok && result.facts.milestone?.title).toBe("Hosted demo");
});

test("a gh that cannot run, or that fails, says so", async () => {
  expect(await spawnGh("/no/such/gh")(["api", "x"])).toEqual({
    ok: false,
    error: "cannot run '/no/such/gh': is the GitHub CLI installed?",
  });
  process.env.FAKEGH_FAIL = "1";
  try {
    expect(await spawnGh(FAKEGH)(["api", "repos/a/b/milestones"])).toEqual({ ok: false, error: "error connecting to api.github.com" });
  } finally {
    delete process.env.FAKEGH_FAIL;
  }
});

test("an empty repo has no last change, and its milestone still shows", async () => {
  const gh: Gh = async (args) =>
    args[1]?.includes("/commits")
      ? { ok: false, error: "gh: Git Repository is empty. (HTTP 409)" }
      : { ok: true, stdout: JSON.stringify([{ number: 1, title: "First", due_on: null, open_issues: 1, closed_issues: 0 }]) };
  const result = await readFacts(gh, repo);
  expect(result.ok && result.facts).toEqual({
    milestone: { number: 1, title: "First", due: null, open: 1, closed: 0 },
    lastChange: null,
  } as never);
});

test("a gh that hangs is stopped, and says so", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-gh-"));
  const hang = join(dir, "hang");
  await Bun.write(hang, "#!/bin/sh\nsleep 5\n");
  await chmod(hang, 0o755);
  expect(await spawnGh(hang, 100)(["api", "x"])).toEqual({ ok: false, error: `'${hang}' did not answer within 0.1 seconds` });
});
