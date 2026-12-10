// Reads GitHub through the `gh` CLI, with the user's own login. Every call is
// a read: remex never writes to GitHub.

import type { Day } from "../shared/day.ts";
import { currentMilestone, type FactsResult, type Milestone } from "./facts.ts";
import type { RepoSlug } from "./repo.ts";

/** Runs `gh` with `args`. Passed in, so tests never call the real `gh`. */
export type Gh = (args: string[]) => Promise<{ ok: true; stdout: string } | { ok: false; error: string }>;

/**
 * A `gh` call that takes longer than this is stopped. The next refresh waits
 * for this one, so one hung call would otherwise stop every later refresh.
 */
const GH_TIMEOUT_MS = 60_000;

/** The real `gh`, or the program in REMEX_GH_BIN, such as dev/fakegh. */
export function spawnGh(bin: string, timeoutMs = GH_TIMEOUT_MS): Gh {
  return async (args) => {
    let proc: Bun.Subprocess<"ignore", "pipe", "pipe">;
    try {
      // env: Bun's default is the environment at start, without later changes.
      proc = Bun.spawn([bin, ...args], {
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env },
        timeout: timeoutMs,
      });
    } catch {
      return { ok: false, error: `cannot run '${bin}': is the GitHub CLI installed?` };
    }
    // Read the output while gh runs, so a full pipe cannot block it.
    const output = Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const code = await proc.exited;
    // The timeout stops gh with SIGTERM. Do not wait for the output then: a
    // child of gh may still hold the pipe open. proc.killed does not tell
    // either: with a timeout set, Bun sets it after a normal exit too.
    if (proc.signalCode !== null) {
      return { ok: false, error: `'${bin}' did not answer within ${timeoutMs / 1000} seconds` };
    }
    const [stdout, stderr] = await output;
    if (code === 0) return { ok: true, stdout };
    return { ok: false, error: firstLine(stderr) || `'${bin}' exited with code ${code}` };
  };
}

function firstLine(text: string): string {
  return text.trim().split("\n")[0]?.trim() ?? "";
}

/** One GET of the GitHub API, parsed as JSON. */
async function api(gh: Gh, path: string): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const result = await gh(["api", path]);
  if (!result.ok) return result;
  try {
    return { ok: true, data: JSON.parse(result.stdout) };
  } catch {
    return { ok: false, error: `'gh api ${path}' did not answer with JSON` };
  }
}

/** The facts of `repo`: two reads, run at the same time. */
export async function readFacts(gh: Gh, repo: RepoSlug): Promise<FactsResult> {
  const [milestones, commits] = await Promise.all([
    api(gh, `repos/${repo}/milestones?state=open&per_page=100`),
    api(gh, `repos/${repo}/commits?per_page=1`),
  ]);
  if (!milestones.ok) return milestones;
  // For a repo with no commits, GitHub answers the commits call with HTTP 409
  // ("Git Repository is empty."). gh ends its message with the status.
  const empty = !commits.ok && commits.error.includes("(HTTP 409)");
  if (!commits.ok && !empty) return commits;

  const parsed = parseMilestones(milestones.data);
  if (parsed === null) return { ok: false, error: `unexpected milestones from GitHub for '${repo}'` };
  const lastChange = commits.ok ? parseLastChange(commits.data) : null;
  return { ok: true, facts: { milestone: currentMilestone(parsed), lastChange } };
}

/** The milestones of a GitHub API answer, or null when it is not a list of milestones. */
function parseMilestones(data: unknown): Milestone[] | null {
  if (!Array.isArray(data)) return null;
  const milestones: Milestone[] = [];
  for (const m of data) {
    if (typeof m?.number !== "number" || typeof m.title !== "string") return null;
    milestones.push({
      number: m.number,
      title: m.title,
      // GitHub gives the due date as a time, such as "2026-12-31T08:00:00Z". Its date is the day.
      due: typeof m.due_on === "string" ? (m.due_on.slice(0, 10) as Day) : null,
      open: Number(m.open_issues) || 0,
      closed: Number(m.closed_issues) || 0,
    });
  }
  return milestones;
}

function parseLastChange(data: unknown): Date | null {
  const date = Array.isArray(data) ? data[0]?.commit?.committer?.date : undefined;
  return typeof date === "string" ? new Date(date) : null;
}
