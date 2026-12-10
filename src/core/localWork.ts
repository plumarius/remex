// The work in a project's clone that only this computer has: changes not
// committed, and commits not pushed, in the main checkout and in each other
// worktree. remex reads it with git, with no network call.
//
// "Not pushed" means on no remote branch: `git rev-list HEAD --not --remotes`.
// With an upstream, that is the commits ahead of it. A branch with no upstream
// counts its commits that no remote branch holds, so a new branch made from
// origin/main counts only its own commits. A clone with no remote at all has
// nowhere to push, so only its changes not committed count. A branch whose
// upstream is gone, most often because its pull request was merged and the
// remote branch deleted, counts no commits either: a squash merge leaves its
// commits on no remote branch, though the work is on main.
//
// The remote branches are as the last fetch left them: remex never fetches.

import { lstat, realpath } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { type LocalWork, localWorktree, type Read, type WorktreeState } from "./attention.ts";
import { git } from "./repo.ts";

/** A worktree as `git worktree list` gives it. */
interface Worktree {
  path: string;
  /** On a branch with no commits yet. */
  unborn: boolean;
  branch: string | null;
}

/** The output of `git worktree list --porcelain -z`. Bare and prunable worktrees have no files to read: they are left out. */
export function parseWorktrees(output: string): Worktree[] {
  // Each worktree is a list of fields, and an empty field ends it.
  const records = output.split("\0\0").filter((record) => record !== "").map((record) => record.split("\0"));
  return records.flatMap((fields) => {
    const value = (key: string) => fields.find((f) => f === key || f.startsWith(`${key} `))?.slice(key.length + 1);
    const path = value("worktree");
    if (path === undefined) throw new Error(`git worktree list gave a worktree with no path: ${JSON.stringify(fields)}`);
    if (value("bare") !== undefined || value("prunable") !== undefined) return [];
    const branch = value("branch");
    return [{ path, unborn: /^0+$/.test(value("HEAD") ?? ""), branch: branch === undefined ? null : branch.replace(/^refs\/heads\//, "") }];
  });
}

/**
 * The paths in the output of `git status --porcelain=v1 -z`, relative to the
 * top of the worktree. A renamed or copied file gives its new path, and a
 * folder no file of which git tracks gives the folder, such as "notes/".
 */
export function parseStatus(output: string): string[] {
  const paths: string[] = [];
  const fields = output.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i] as string;
    if (field === "") continue;
    paths.push(field.slice(3));
    // A rename or copy is followed by the path it came from.
    if (/^[RC]|^.[RC]/.test(field)) i++;
  }
  return paths;
}

/**
 * The path as the coach sees it: a worktree inside the clone or next to it
 * relative to the clone, such as "../honk-csv"; any other with "~" for the
 * home folder, such as "~/code/honk".
 */
export function shownPath({ path, clone, home }: { path: string; clone: string; home: string }): string {
  if (path !== clone) {
    const rel = relative(clone, path);
    // At most one "..": inside the clone, or next to it.
    if (rel.split("/").filter((part) => part === "..").length <= 1 && rel !== "..") return rel;
  }
  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/** Runs git, and throws with the command when it fails. */
async function gitOut(args: string[], cwd: string): Promise<string> {
  const run = await git(args, cwd);
  if (!run.ok) throw new Error(`'git ${args.join(" ")}' failed in '${cwd}'`);
  return run.stdout;
}

/** What `read` gives, or null when there is no such file or folder. */
async function ifThere<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * When the file at `path` changed. A deleted file has no time of its own: the
 * folder that held it changed when it went, so it gives that folder's time,
 * or the time of the nearest folder above that still exists.
 */
async function changedAt(path: string, top: string): Promise<Date> {
  const stat = await (path === top ? lstat(path) : ifThere(lstat(path)));
  return stat?.mtime ?? changedAt(dirname(path), top);
}

/** The times of one worktree's changed files, and of its commits not pushed when `countUnpushed`. */
async function readWorktree(path: string, { countUnpushed }: { countUnpushed: boolean }): Promise<Pick<WorktreeState, "changed" | "unpushed">> {
  const [changed, unpushed] = await Promise.all([
    (async () => {
      // --no-optional-locks: remex only looks, and must not take the index lock from a git the developer runs.
      // An untracked folder is one path, so a big one, such as a node_modules not
      // ignored yet, costs one lstat: its time is the time its own entries changed.
      const status = await gitOut(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"], path);
      return Promise.all(parseStatus(status).map((file) => changedAt(join(path, file), path)));
    })(),
    countUnpushed ? gitOut(["log", "--format=%ct", "HEAD", "--not", "--remotes"], path) : "",
  ]);
  const commits = unpushed.split("\n").filter((line) => line !== "");
  return { changed, unpushed: commits.map((seconds) => new Date(Number(seconds) * 1000)) };
}

/** The worktrees of the clone at `clone` that hold work only this computer has. `home` shortens the paths. */
export async function readLocalWork(clone: string, home: string): Promise<Read<LocalWork>> {
  try {
    const top = await realpath(clone);
    // The paths are real paths, so the home folder must be one too, to match.
    const [realHome, list, remotes, tracks] = await Promise.all([
      ifThere(realpath(home)),
      gitOut(["worktree", "list", "--porcelain", "-z"], top),
      gitOut(["remote"], top),
      gitOut(["for-each-ref", "--format=%(refname:lstrip=2)%00%(upstream:track)", "refs/heads"], top),
    ]);
    const hasRemote = remotes.trim() !== "";
    const gone = new Set(tracks.split("\n").filter((line) => line.endsWith("\0[gone]")).map((line) => line.split("\0")[0]));
    const trees = await Promise.all(
      parseWorktrees(list).map(async ({ path: listed, unborn, branch }) => {
        // git may give a path through a link, such as /tmp for /private/tmp on macOS.
        // A locked worktree is never prunable, even when its folder is gone, such
        // as on a drive not mounted now: it has no files to read here.
        const path = await ifThere(realpath(listed));
        if (path === null) return null;
        const countUnpushed = hasRemote && !unborn && !(branch !== null && gone.has(branch));
        return { path, branch, ...(await readWorktree(path, { countUnpushed })) };
      }),
    );
    // The main checkout first, then by path: git's own order is not one remex chose.
    const sorted = trees.filter((tree) => tree !== null).sort((a, b) => Number(b.path === top) - Number(a.path === top) || (a.path < b.path ? -1 : 1));
    const work = sorted.map((tree) => localWorktree({ ...tree, path: shownPath({ path: tree.path, clone: top, home: realHome ?? home }) }));
    return { ok: true, value: work.filter((worktree) => worktree !== null) };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
