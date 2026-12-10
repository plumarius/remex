// Which GitHub repo a project is: remex reads it from the clone's "origin"
// remote, so the user never types it.

import { stat } from "node:fs/promises";

/** A GitHub repo as "owner/name", such as "agustingianni/honk". */
export type RepoSlug = string & { readonly __brand: "RepoSlug" };

/** Whether `name`, such as "Me/Honk" from GitHub, is `repo`. GitHub's repo names ignore case. */
export function sameRepo(name: string, repo: RepoSlug): boolean {
  return name.toLowerCase() === repo.toLowerCase();
}

/**
 * A project's GitHub repo. `path` is the top of the git clone, so a clone
 * with no GitHub origin is still read with git. A path that is not a clone
 * gets the short note the sidebar shows.
 */
export type ProjectRepo =
  | { kind: "github"; path: string; repo: RepoSlug }
  | { kind: "local"; path: string }
  | { kind: "problem"; note: RepoProblem };

type RepoProblem = FolderProblem | "not a git clone";

/** Why a path is not a folder remex can read. */
type FolderProblem = "path not found" | "not a folder" | "cannot read path";

/** Whether the project's path is a folder, a git clone or not. */
export function isFolder(repo: ProjectRepo): boolean {
  if (repo.kind !== "problem") return true;
  switch (repo.note) {
    case "not a git clone":
      return true;
    case "path not found":
    case "not a folder":
    case "cannot read path":
      return false;
    default:
      return repo.note satisfies never;
  }
}

/** The short note for a project with no GitHub repo, such as "no GitHub origin". */
export function repoNote(repo: Exclude<ProjectRepo, { kind: "github" }>): string {
  return repo.kind === "local" ? "no GitHub origin" : repo.note;
}

/**
 * The repo of a GitHub remote URL, or null for any other host:
 *
 *   https://github.com/owner/name.git        -> owner/name
 *   https://user:token@github.com/owner/name -> owner/name
 *   git@github.com:owner/name.git            -> owner/name
 *   ssh://git@github.com:22/owner/name       -> owner/name
 *   https://gitlab.com/owner/name            -> null
 */
export function parseGitHubRemote(url: string): RepoSlug | null {
  const match = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?github\.com(?::\d+)?[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return match ? (`${match[1]}/${match[2]}` as RepoSlug) : null;
}

/** Runs git with `args` in `cwd`. A git that cannot start counts as a failed run. */
export async function git(args: string[], cwd: string): Promise<{ ok: true; stdout: string } | { ok: false }> {
  try {
    const proc = Bun.spawn(["git", ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
    const stdout = await new Response(proc.stdout).text();
    return (await proc.exited) === 0 ? { ok: true, stdout } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/** Whether `path` is a folder, or the note for why it is not. */
export async function checkFolder(path: string): Promise<"folder" | FolderProblem> {
  try {
    return (await stat(path)).isDirectory() ? "folder" : "not a folder";
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? "path not found" : "cannot read path";
  }
}

/** The GitHub repo of the clone at `path`. */
export async function findRepo(path: string): Promise<ProjectRepo> {
  const folder = await checkFolder(path);
  if (folder !== "folder") return { kind: "problem", note: folder };

  // The path must be the top of a clone: a plain folder inside some other repo
  // would print that repo's prefix, such as "code/honk/".
  const prefix = await git(["rev-parse", "--show-prefix"], path);
  if (!prefix.ok || prefix.stdout.trim() !== "") return { kind: "problem", note: "not a git clone" };

  const origin = await git(["remote", "get-url", "origin"], path);
  const repo = origin.ok ? parseGitHubRemote(origin.stdout) : null;
  return repo ? { kind: "github", path, repo } : { kind: "local", path };
}
