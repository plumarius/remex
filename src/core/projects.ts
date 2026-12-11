// What remex finds when it starts: the config, the GitHub repo of each
// project in it, the folders of each project that the coach may read, and the
// developer's notes in me.md.

import { type ConfigResult, DEFAULT_SETTINGS, fileProblem, loadConfig, type ProjectName, type Settings } from "./config.ts";
import { isAbsolute, join, relative } from "node:path";
import { readIfThere } from "./dataFiles.ts";
import { NOTES_FILE } from "./files.ts";
import { findRepo, isFolder, type ProjectRepo } from "./repo.ts";

/** A project as the sidebar shows it. */
export interface ProjectView {
  name: ProjectName;
  repo: ProjectRepo;
}

/** The config's projects with their repos, or why there are none. */
export type Startup = Exclude<ConfigResult, { kind: "ok" }> | { kind: "ok"; projects: ProjectView[]; settings: Settings };

/** The settings to use: the config's, or the defaults when there is no good config. */
export function settingsOf(startup: Startup): Settings {
  return startup.kind === "ok" ? startup.settings : DEFAULT_SETTINGS;
}

/**
 * The folders of a project that the coach may read: its path when that is a
 * folder, then its 'read' folders. A folder that holds `dir` is left out: the
 * coach may not change its folders, and it must still write in `dir`.
 */
export interface ProjectFolders {
  name: ProjectName;
  folders: string[];
}

/**
 * Reads the config in `dir`, and finds each project's repo and folders, in
 * the order of the file, and reads the developer's notes. A config remex
 * cannot use has no folders and no notes. `notes` is null when me.md is
 * missing or blank; a me.md remex cannot read makes the start "invalid".
 */
export async function loadProjects(
  dir: string,
  home: string,
): Promise<{ startup: Startup; folders: ProjectFolders[]; notes: string | null }> {
  const loaded = await loadConfig(dir, home);
  if (loaded.kind !== "ok") return { startup: loaded, folders: [], notes: null };
  const notesFile = join(dir, NOTES_FILE);
  const [found, notes] = await Promise.all([
    Promise.all(loaded.config.projects.map(async (project) => ({ ...project, repo: await findRepo(project.path) }))),
    readIfThere(notesFile).then(
      (text) => ({ ok: true, text: text?.trim() || null }) as const,
      (err: NodeJS.ErrnoException) => ({ ok: false, problem: fileProblem(err, dir) }) as const,
    ),
  ]);
  if (!notes.ok) return { startup: { kind: "invalid", file: notesFile, problem: notes.problem }, folders: [], notes: null };
  return {
    notes: notes.text,
    startup: { kind: "ok", projects: found.map(({ name, repo }) => ({ name, repo })), settings: loaded.config.settings },
    folders: found.map(({ name, path, read, repo }) => ({
      name,
      folders: (isFolder(repo) ? [path, ...read] : read).filter((folder) => !holds(folder, dir)),
    })),
  };
}

/** Whether `folder` is `inner` or a folder above it. */
function holds(folder: string, inner: string): boolean {
  const rest = relative(folder, inner);
  return rest === "" || (rest !== ".." && !rest.startsWith("../") && !isAbsolute(rest));
}
