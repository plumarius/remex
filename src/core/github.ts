// Reads GitHub through the `gh` CLI, with the user's own login. Every call is
// a read: remex never writes to GitHub.

import type { Day } from "../shared/day.ts";
import {
  type Attention,
  type Checks,
  failedWorkflows,
  type MainCi,
  type OpenPull,
  type OpenPulls,
  openPulls,
  type Read,
  type Run,
  type WorkflowRuns,
} from "./attention.ts";
import { currentMilestone, type FactsResult, type Milestone } from "./facts.ts";
import { type RepoSlug, sameRepo } from "./repo.ts";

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

/** What needs attention in `repo`. Each read fails on its own. */
export async function readAttention(gh: Gh, repo: RepoSlug): Promise<Attention> {
  const [ci, pulls] = await Promise.all([settled(readMainCi(gh, repo)), settled(readPulls(gh, repo))]);
  return { ci, pulls };
}

/** A read that throws is a failed read, so it does not take the other reads with it. */
function settled<T>(read: Promise<Read<T>>): Promise<Read<T>> {
  return read.catch((err) => ({ ok: false, error: String(err) }));
}

/** The most open pull requests one read sees, newest first. Older ones are counted as not read. */
const PULLS_READ = 100;

/**
 * The open pull requests of a repo, and the login `gh` uses, in one call. The
 * owner and name are GraphQL variables: no text goes into the query.
 */
const PULLS_QUERY = `query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: ${PULLS_READ}, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      nodes {
        number title createdAt isDraft mergeable
        author { __typename login }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

/** The open pull requests of `repo`. */
async function readPulls(gh: Gh, repo: RepoSlug): Promise<Read<OpenPulls>> {
  const [owner, name] = repo.split("/");
  const result = await gh(["api", "graphql", "-f", `query=${PULLS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`]);
  if (!result.ok) return result;
  let data: unknown;
  try {
    data = JSON.parse(result.stdout);
  } catch {
    return { ok: false, error: "the read of open pull requests did not answer with JSON" };
  }
  const pulls = parsePulls(data);
  if (pulls === null) return { ok: false, error: `unexpected pull requests from GitHub for '${repo}'` };
  return { ok: true, value: pulls };
}

/** GitHub's state of the checks on a commit, as the coach reads it. A commit with no checks has no state. */
const CHECKS: Record<string, Checks> = { SUCCESS: "pass", FAILURE: "fail", ERROR: "fail", PENDING: "running", EXPECTED: "running" };

/** A pull request in the GraphQL answer, as far as remex reads it. */
type PullNode = {
  number?: unknown;
  title?: unknown;
  createdAt?: unknown;
  isDraft?: unknown;
  mergeable?: unknown;
  author?: { __typename?: unknown; login?: unknown } | null;
  commits?: { nodes?: { commit?: { statusCheckRollup?: { state?: unknown } | null } }[] };
} | null;

/** The open pull requests of a GraphQL answer, or null when it is of another shape. */
function parsePulls(data: unknown): OpenPulls | null {
  const answer = (data as { data?: { viewer?: { login?: unknown }; repository?: { pullRequests?: { totalCount?: unknown; nodes?: unknown } } } })?.data;
  const viewer = answer?.viewer?.login;
  const list = answer?.repository?.pullRequests;
  if (typeof viewer !== "string" || typeof list?.totalCount !== "number" || !Array.isArray(list.nodes)) return null;
  const pulls: OpenPull[] = [];
  for (const p of list.nodes as PullNode[]) {
    const opened = new Date(typeof p?.createdAt === "string" ? p.createdAt : NaN);
    if (typeof p?.number !== "number" || typeof p.title !== "string" || Number.isNaN(opened.getTime())) return null;
    const state = p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
    pulls.push({
      number: p.number,
      title: p.title,
      opened,
      draft: p.isDraft === true,
      checks: (typeof state === "string" ? CHECKS[state] : undefined) ?? "none",
      // GitHub works out conflicts later: until then it says UNKNOWN, read as no conflicts.
      conflicts: p.mergeable === "CONFLICTING",
      // A pull request whose author's account is gone has no author.
      author: typeof p.author?.login === "string" ? p.author.login : null,
      bot: p.author?.__typename === "Bot",
    });
  }
  return openPulls(pulls, list.totalCount, viewer);
}

/**
 * CI on the default branch of `repo`: the branch's name and the active
 * workflows first, then the newest runs of each workflow on the branch, all
 * workflows at the same time. A workflow that was removed or disabled is not
 * active, so its old runs do not count.
 */
async function readMainCi(gh: Gh, repo: RepoSlug): Promise<Read<MainCi>> {
  const [about, listed] = await Promise.all([api(gh, `repos/${repo}`), api(gh, `repos/${repo}/actions/workflows?per_page=100`)]);
  if (!about.ok) return about;
  if (!listed.ok) return listed;
  const branch = (about.data as { default_branch?: unknown } | null)?.default_branch;
  if (typeof branch !== "string") return { ok: false, error: `unexpected repo from GitHub for '${repo}'` };
  const workflows = parseWorkflows(listed.data);
  if (workflows === null) return { ok: false, error: `unexpected workflows from GitHub for '${repo}'` };
  const answers = await Promise.all(
    workflows.map(async ({ id, name }) => ({
      name,
      answer: await api(gh, `repos/${repo}/actions/workflows/${id}/runs?branch=${encodeURIComponent(branch)}&per_page=10&exclude_pull_requests=true`),
    })),
  );
  const withRuns: WorkflowRuns[] = [];
  for (const { name, answer } of answers) {
    if (!answer.ok) return answer;
    const runs = parseRuns(answer.data);
    if (runs === null) return { ok: false, error: `unexpected workflow runs from GitHub for '${repo}'` };
    withRuns.push({ name, runs });
  }
  return { ok: true, value: { branch, failed: failedWorkflows(withRuns, repo) } };
}

/** The active workflows of a GitHub answer, or null when it is not a list of workflows. */
function parseWorkflows(data: unknown): { id: number; name: string }[] | null {
  const list = (data as { workflows?: unknown } | null)?.workflows;
  if (!Array.isArray(list)) return null;
  const workflows: { id: number; name: string }[] = [];
  for (const w of list) {
    if (typeof w?.id !== "number" || typeof w.name !== "string" || typeof w.state !== "string") return null;
    if (w.state === "active") workflows.push({ id: w.id, name: w.name });
  }
  return workflows;
}

/**
 * The runs of a GitHub answer, or null when it is not a list of runs. One run
 * of another shape makes the whole answer unknown: skipping it would let an
 * older run stand for the newest.
 */
function parseRuns(data: unknown): Run[] | null {
  const list = (data as { workflow_runs?: unknown } | null)?.workflow_runs;
  if (!Array.isArray(list)) return null;
  const runs: Run[] = [];
  for (const r of list) {
    if (
      typeof r?.status !== "string" ||
      typeof r.event !== "string" ||
      typeof r.updated_at !== "string" ||
      (r.conclusion !== null && typeof r.conclusion !== "string")
    ) {
      return null;
    }
    runs.push({
      status: r.status,
      conclusion: r.conclusion,
      event: r.event,
      // A run from a fork that was deleted has no head repository: it is not this repo's.
      headRepo: typeof r.head_repository?.full_name === "string" ? r.head_repository.full_name : "",
      updatedAt: new Date(r.updated_at),
    });
  }
  return runs;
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

/** What happened in a repo during one day, for the close of the day. */
export interface DayWork {
  /** Pull requests merged during the day. */
  merged: number;
  /** Of those, the ones that belong to the milestone: they have it, or an issue they close has it. */
  inMilestone: number;
  /**
   * Issues of the milestone closed during the day, or why they could not be
   * read. Its own read: when it fails, the pull requests still count.
   */
  issuesClosed: number | { error: string };
}

export type DayWorkResult = { ok: true; work: DayWork } | { ok: false; error: string };

/** The most pull requests one read counts. A day with more says "100 or more". */
export const MAX_MERGED = 100;

/**
 * The pull requests merged in one search, with the milestone of each and of
 * each issue it closes. The query is a GraphQL variable: no text from GitHub
 * or from the user goes into it.
 */
const MERGED_QUERY = `query($q: String!) {
  search(query: $q, type: ISSUE, first: ${MAX_MERGED}) {
    issueCount
    nodes {
      ... on PullRequest {
        milestone { number }
        closingIssuesReferences(first: 25) { nodes { repository { nameWithOwner } milestone { number } } }
      }
    }
  }
}`;

/**
 * What happened in `repo` from `from` to `to`, against `milestone`, the
 * current one (null when the repo has none). Two reads, run at the same time.
 */
export async function readDayWork(
  gh: Gh,
  repo: RepoSlug,
  { milestone, from, to }: { milestone: number | null; from: Date; to: Date },
): Promise<DayWorkResult> {
  // GitHub's search takes a range of times with "..", both ends included: end
  // one second before the next day starts.
  const range = `${searchTime(from)}..${searchTime(new Date(to.getTime() - 1000))}`;
  const search = gh(["api", "graphql", "-f", `query=${MERGED_QUERY}`, "-f", `q=repo:${repo} is:pr is:merged merged:${range}`]);
  const issues =
    milestone === null
      ? null
      : api(gh, `repos/${repo}/issues?milestone=${milestone}&state=closed&since=${from.toISOString()}&per_page=100`);
  const [searched, closed] = await Promise.all([search, issues]);
  if (!searched.ok) return searched;

  let data: unknown;
  try {
    data = JSON.parse(searched.stdout);
  } catch {
    return { ok: false, error: "the search for merged pull requests did not answer with JSON" };
  }
  const merged = parseMerged(data, repo, milestone);
  if (merged === null) return { ok: false, error: `unexpected search answer from GitHub for '${repo}'` };
  return { ok: true, work: { ...merged, issuesClosed: closedIssues(closed, repo, from, to) } };
}

/** The count of the closed-issues read, or its error. No milestone: none to count. */
function closedIssues(
  closed: Awaited<ReturnType<typeof api>> | null,
  repo: RepoSlug,
  from: Date,
  to: Date,
): DayWork["issuesClosed"] {
  if (closed === null) return 0;
  if (!closed.ok) return { error: closed.error };
  return countClosed(closed.data, from, to) ?? { error: `unexpected issues from GitHub for '${repo}'` };
}

/** "2026-12-09T07:00:00+00:00": the form GitHub's search takes. */
function searchTime(time: Date): string {
  return `${time.toISOString().slice(0, 19)}+00:00`;
}

/** A pull request or an issue in the search answer, as far as remex reads it. */
type SearchNode = {
  milestone?: { number?: unknown } | null;
  repository?: { nameWithOwner?: unknown };
  closingIssuesReferences?: { nodes?: SearchNode[] };
} | null;

function parseMerged(data: unknown, repo: RepoSlug, milestone: number | null): { merged: number; inMilestone: number } | null {
  const search = (data as { data?: { search?: { issueCount?: unknown; nodes?: unknown } } })?.data?.search;
  if (typeof search?.issueCount !== "number" || !Array.isArray(search.nodes)) return null;
  const has = (node: SearchNode) => milestone !== null && node?.milestone?.number === milestone;
  // A pull request can close an issue in another repo, where the same number
  // is another milestone.
  const ownIssue = (issue: SearchNode) => sameRepo(String(issue?.repository?.nameWithOwner ?? ""), repo) && has(issue);
  const prs = search.nodes as SearchNode[];
  const inMilestone = prs.filter((pr) => has(pr) || (pr?.closingIssuesReferences?.nodes ?? []).some(ownIssue)).length;
  return { merged: search.issueCount, inMilestone };
}

/** The issues in a GitHub answer closed from `from` to `to`; pull requests do not count. */
function countClosed(data: unknown, from: Date, to: Date): number | null {
  if (!Array.isArray(data)) return null;
  return data.filter((issue) => {
    if (issue?.pull_request !== undefined || typeof issue?.closed_at !== "string") return false;
    const closedAt = new Date(issue.closed_at);
    return closedAt >= from && closedAt < to;
  }).length;
}
