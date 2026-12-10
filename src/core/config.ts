// The user's config file, REMEX_DIR/config.json. The user edits it by hand;
// EXAMPLE_CONFIG below shows its form.
//
// parseConfig checks the text and builds the config. It does no I/O, so it is
// tested with plain strings. loadConfig reads the file.

import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

/** The name the user types in commands and the sidebar shows, such as "honk". */
export type ProjectName = string & { readonly __brand: "ProjectName" };

interface ProjectConfig {
  name: ProjectName;
  /** The local git clone, with "~" already turned into the home folder. */
  path: string;
}

interface Config {
  /** In the order of the file. Names are unique. */
  projects: ProjectConfig[];
  settings: Settings;
}

/** The keys of config.json besides the projects. Each has a default. */
export interface Settings {
  /** The Claude model the coach uses, such as "sonnet". */
  model: string;
  /** The length of a pomodoro's work part. */
  pomodoroMinutes: number;
  /** The length of the break after it. */
  breakMinutes: number;
  /** Whether the end of a pomodoro and of a break shows a desktop notification. */
  notifications: boolean;
}

/** The settings when the config leaves them out, or when there is no config. */
export const DEFAULT_SETTINGS: Settings = { model: "sonnet", pomodoroMinutes: 25, breakMinutes: 5, notifications: true };

/** The example the chat shows when there is no config file. */
export const EXAMPLE_CONFIG = `{
  "projects": [
    { "name": "honk", "path": "~/code/honk" },
    { "name": "other", "path": "~/code/other" }
  ]
}`;

export type ConfigResult =
  | { kind: "ok"; config: Config }
  | { kind: "missing"; file: string }
  | { kind: "invalid"; file: string; problem: string };

/** The folder that holds all of the user's data: REMEX_DIR, or ~/.remex. */
export function remexDir(env: Record<string, string | undefined>, home: string): string {
  return env.REMEX_DIR ? expandHome(env.REMEX_DIR, home) : join(home, ".remex");
}

/** "~/code/honk" -> "/Users/me/code/honk". Other paths stay as they are. */
function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? join(home, path.slice(2)) : path;
}

/**
 * The config in `text`, or the first problem with it. `file` is the path the
 * problem names.
 *
 *   parseConfig('{"projects": []}', ...)  -> { kind: "ok", ... }
 *   parseConfig('{"projects": [{}]}', ...) -> { kind: "invalid", problem: "project 1 has no 'name'" }
 */
export function parseConfig(text: string, { file, home }: { file: string; home: string }): ConfigResult {
  const invalid = (problem: string): ConfigResult => ({ kind: "invalid", file, problem });

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return invalid(`not valid JSON: ${(err as Error).message}`);
  }
  if (!isObject(data)) return invalid("expected an object with 'projects'");
  if (!Array.isArray(data.projects)) return invalid("expected a list in 'projects'");

  const projects: ProjectConfig[] = [];
  for (const [i, entry] of data.projects.entries()) {
    const which = `project ${i + 1}`;
    if (!isObject(entry)) return invalid(`${which} is not an object`);
    const { name: rawName = "", path: rawPath = "" } = entry;
    if (typeof rawName !== "string") return invalid(`expected text in 'name' of ${which}`);
    const name = rawName.trim();
    if (name === "") return invalid(`${which} has no 'name'`);
    if (typeof rawPath !== "string") return invalid(`expected text in 'path' of project '${name}'`);
    const path = expandHome(rawPath.trim(), home);
    if (path === "") return invalid(`project '${name}' has no 'path'`);
    // A relative path would depend on the folder remex starts in.
    if (!isAbsolute(path)) return invalid(`project '${name}' needs a full 'path', such as '~/code/${name}'`);
    // The name is part of a file name, such as projects/honk.md.
    if (/[/\\]/.test(name) || name === "." || name === "..") {
      return invalid(`project '${name}' needs a plain 'name', without '/' or '\\', such as 'honk'`);
    }
    // macOS file names ignore case, so "Honk" and "honk" would share a file.
    if (projects.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      return invalid(`two projects are named '${name}'`);
    }
    projects.push({ name: name as ProjectName, path });
  }
  const {
    model = DEFAULT_SETTINGS.model,
    pomodoroMinutes = DEFAULT_SETTINGS.pomodoroMinutes,
    breakMinutes = DEFAULT_SETTINGS.breakMinutes,
    notifications = DEFAULT_SETTINGS.notifications,
  } = data;
  if (typeof model !== "string" || model.trim() === "") return invalid("expected text in 'model', such as 'sonnet'");
  for (const [key, value] of [
    ["pomodoroMinutes", pomodoroMinutes],
    ["breakMinutes", breakMinutes],
  ] as const) {
    if (!Number.isInteger(value) || (value as number) < 1) return invalid(`expected a whole number of minutes in '${key}', such as 25`);
  }
  if (typeof notifications !== "boolean") return invalid("expected true or false in 'notifications'");
  const settings = {
    model: model.trim(),
    pomodoroMinutes: pomodoroMinutes as number,
    breakMinutes: breakMinutes as number,
    notifications,
  };
  return { kind: "ok", config: { projects, settings } };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Makes the folder `dir` when it is missing, then reads and checks its config.json. */
export async function loadConfig(dir: string, home: string): Promise<ConfigResult> {
  const file = join(dir, "config.json");
  try {
    await mkdir(dir, { recursive: true });
    return parseConfig(await readFile(file, "utf8"), { file, home });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") return { kind: "missing", file };
    return { kind: "invalid", file, problem: fileProblem(error, dir) };
  }
}

/** A file system error, said as what the user can fix. */
function fileProblem(err: NodeJS.ErrnoException, dir: string): string {
  switch (err.code) {
    case "EEXIST":
    case "ENOTDIR":
      return `'${dir}' is not a folder`;
    case "EACCES":
    case "EPERM":
      return "permission denied";
    case "EISDIR":
      return "it is a folder, not a file";
    default:
      return err.message;
  }
}
