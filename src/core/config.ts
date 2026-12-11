// The user's config file, REMEX_DIR/config.json. The user edits it by hand.
// It has one section for each feature, and every key but `projects` has a
// default:
//
//   {
//     "projects": [{ "name": "honk", "path": "~/code/honk", "read": ["~/code/honk-notes"] }],
//     "coach": { "model": "sonnet", "language": "en" },
//     "pomodoro": { "workMinutes": 25, "breakMinutes": 5, "notifications": true }
//   }
//
// parseConfig checks the text and builds the config. It does no I/O, so it is
// tested with plain strings. loadConfig reads the file, and checks that each
// folder in 'read' exists.

import { mkdir, readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { isLocale, type Locale, LOCALES } from "./coachPrompt.ts";
import { checkFolder } from "./repo.ts";

/** The name the user types in commands and the sidebar shows, such as "honk". */
export type ProjectName = string & { readonly __brand: "ProjectName" };

interface ProjectConfig {
  name: ProjectName;
  /** The local git clone, with "~" already turned into the home folder. */
  path: string;
  /** More folders the coach may read, from 'read', with "~" turned into the home folder. */
  read: string[];
}

interface Config {
  /** In the order of the file. Names are unique. */
  projects: ProjectConfig[];
  settings: Settings;
}

/** The sections of config.json besides the projects, one per feature. */
export interface Settings {
  coach: CoachSettings;
  pomodoro: PomodoroSettings;
}

export interface CoachSettings {
  /** The Claude model the coach uses, such as "sonnet". */
  model: string;
  /** The language the coach answers in. */
  language: Locale;
}

export interface PomodoroSettings {
  /** The length of a pomodoro's work part. */
  workMinutes: number;
  /** The length of the break after it. */
  breakMinutes: number;
  /** Whether the end of a pomodoro and of a break shows a desktop notification. */
  notifications: boolean;
}

/** The settings when the config leaves them out, or when there is no config. */
export const DEFAULT_SETTINGS: Settings = {
  coach: { model: "sonnet", language: "en" },
  pomodoro: { workMinutes: 25, breakMinutes: 5, notifications: true },
};

/** The keys of an older config.json, and where they went. */
const MOVED_KEYS: Record<string, string> = {
  model: "coach.model",
  pomodoroMinutes: "pomodoro.workMinutes",
  breakMinutes: "pomodoro.breakMinutes",
  notifications: "pomodoro.notifications",
};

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
  return env.REMEX_DIR ? resolve(expandHome(env.REMEX_DIR, home)) : join(home, ".remex");
}

/** "~/code/honk" -> "/Users/me/code/honk". Other paths stay as they are. */
function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? join(home, path.slice(2)) : path;
}

/**
 * A folder from config.json as a full, normalized path, or null for a
 * relative one, which would depend on the folder remex starts in.
 *
 *   fullPath("~/code/honk/", "/Users/me") -> "/Users/me/code/honk"
 *   fullPath("code/honk", "/Users/me")    -> null
 */
function fullPath(raw: string, home: string): string | null {
  const path = expandHome(raw, home);
  return isAbsolute(path) ? resolve(path) : null;
}

/**
 * The config in `text`, or the first problem with it. `file` is the path the
 * problem names.
 *
 *   parseConfig('{"projects": []}', ...)  -> { kind: "ok", ... }
 *   parseConfig('{"projects": [{}]}', ...) -> { kind: "invalid", problem: "project 1 has no 'name'" }
 */
export function parseConfig(text: string, { file, home }: { file: string; home: string }): ConfigResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { kind: "invalid", file, problem: `not valid JSON: ${(err as Error).message}` };
  }
  try {
    if (!isObject(data)) fail("expected an object with 'projects'");
    for (const key of Object.keys(data)) {
      const moved = MOVED_KEYS[key];
      if (moved !== undefined) fail(`'${key}' moved to '${moved}'`);
    }
    onlyKeys(data, ["projects", "coach", "pomodoro"], (key) => `'${key}'`);
    const projects = readProjects(data.projects, home);
    const settings = { coach: readCoach(sectionOf(data, "coach")), pomodoro: readPomodoro(sectionOf(data, "pomodoro")) };
    return { kind: "ok", config: { projects, settings } };
  } catch (err) {
    if (err instanceof ConfigProblem) return { kind: "invalid", file, problem: err.message };
    throw err;
  }
}

/** The first problem in config.json, said so the user can fix it. */
class ConfigProblem extends Error {}

function fail(problem: string): never {
  throw new ConfigProblem(problem);
}

function readProjects(value: unknown, home: string): ProjectConfig[] {
  if (!Array.isArray(value)) fail("expected a list in 'projects'");
  const projects: ProjectConfig[] = [];
  for (const [i, entry] of value.entries()) {
    const which = `project ${i + 1}`;
    if (!isObject(entry)) fail(`${which} is not an object`);
    onlyKeys(entry, ["name", "path", "read"], (key) => `'${key}' in ${which}`);
    const { name: rawName = "", path: rawPath = "" } = entry;
    if (typeof rawName !== "string") fail(`expected text in 'name' of ${which}`);
    const name = rawName.trim();
    if (name === "") fail(`${which} has no 'name'`);
    if (typeof rawPath !== "string") fail(`expected text in 'path' of project '${name}'`);
    if (rawPath.trim() === "") fail(`project '${name}' has no 'path'`);
    const path = fullPath(rawPath.trim(), home) ?? fail(`project '${name}' needs a full 'path', such as '~/code/${name}'`);
    // The name is part of a file name, such as projects/honk.md.
    if (/[/\\]/.test(name) || name === "." || name === "..") {
      fail(`project '${name}' needs a plain 'name', without '/' or '\\', such as 'honk'`);
    }
    // A name is one word: Tab completes the word at the cursor, so it could not put 'my app' in.
    if (/\s/.test(name)) fail(`project '${name}' needs a name without spaces, such as '${name.replace(/\s+/g, "-")}'`);
    // macOS file names ignore case, so "Honk" and "honk" would share a file.
    if (projects.some((p) => p.name.toLowerCase() === name.toLowerCase())) fail(`two projects are named '${name}'`);
    projects.push({ name: name as ProjectName, path, read: readFolders(entry.read, name, home) });
  }
  return projects;
}

/** The folders of a project's 'read' list, full and with "~" expanded. */
function readFolders(value: unknown, project: string, home: string): string[] {
  if (value === undefined) return [];
  const example = `such as ["~/code/${project}-notes"]`;
  if (!Array.isArray(value)) fail(`expected a list of folders in 'read' of project '${project}', ${example}`);
  return value.map((folder: unknown) => {
    const raw = typeof folder === "string" ? folder.trim() : "";
    if (raw === "") fail(`expected a folder in each entry of 'read' of project '${project}', ${example}`);
    return fullPath(raw, home) ?? fail(`project '${project}' needs a full folder in 'read', such as '~/${raw}': '${raw}'`);
  });
}

function readCoach(section: Record<string, unknown>): CoachSettings {
  onlyKeys(section, ["model", "language"], (key) => `'coach.${key}'`);
  const { model = DEFAULT_SETTINGS.coach.model, language = DEFAULT_SETTINGS.coach.language } = section;
  if (typeof model !== "string" || model.trim() === "") fail("expected text in 'coach.model', such as 'sonnet'");
  if (typeof language !== "string" || !isLocale(language)) {
    fail(`expected ${LOCALES.map((l) => `'${l}'`).join(" or ")} in 'coach.language'`);
  }
  return { model: model.trim(), language };
}

function readPomodoro(section: Record<string, unknown>): PomodoroSettings {
  onlyKeys(section, ["workMinutes", "breakMinutes", "notifications"], (key) => `'pomodoro.${key}'`);
  const {
    workMinutes = DEFAULT_SETTINGS.pomodoro.workMinutes,
    breakMinutes = DEFAULT_SETTINGS.pomodoro.breakMinutes,
    notifications = DEFAULT_SETTINGS.pomodoro.notifications,
  } = section;
  return {
    workMinutes: wholeMinutes(workMinutes, "pomodoro.workMinutes"),
    breakMinutes: wholeMinutes(breakMinutes, "pomodoro.breakMinutes"),
    notifications: typeof notifications === "boolean" ? notifications : fail("expected true or false in 'pomodoro.notifications'"),
  };
}

function wholeMinutes(value: unknown, key: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    fail(`expected a whole number of minutes in '${key}', such as 25`);
  }
  return value;
}

/** The section `key` of the file, or an empty one when it is left out. */
function sectionOf(data: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = data[key];
  if (value === undefined) return {};
  if (!isObject(value)) fail(`expected an object in '${key}'`);
  return value;
}

/**
 * Fails on the first key of `object` that is not in `known`, so a typo is
 * never ignored. `named` says the key in the message, such as
 * "'pomodoro.workMinute'".
 */
function onlyKeys(object: Record<string, unknown>, known: readonly string[], named: (key: string) => string): void {
  for (const key of Object.keys(object)) {
    if (!known.includes(key)) fail(`unknown key ${named(key)}: use ${known.map((k) => `'${k}'`).join(", ")}`);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Makes the folder `dir` when it is missing, then reads and checks its
 * config.json, and checks that each folder in 'read' exists.
 */
export async function loadConfig(dir: string, home: string): Promise<ConfigResult> {
  const file = join(dir, "config.json");
  let parsed: ConfigResult;
  try {
    await mkdir(dir, { recursive: true });
    parsed = parseConfig(await readFile(file, "utf8"), { file, home });
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") return { kind: "missing", file };
    return { kind: "invalid", file, problem: fileProblem(error, dir) };
  }
  if (parsed.kind !== "ok") return parsed;
  const problem = await readFolderProblem(parsed.config.projects);
  return problem === null ? parsed : { kind: "invalid", file, problem };
}

/** The first folder in a 'read' list that is not a folder remex can open, said so the user can fix it. */
async function readFolderProblem(projects: ProjectConfig[]): Promise<string | null> {
  for (const { name, read } of projects) {
    for (const folder of read) {
      const where = `in 'read' of project '${name}'`;
      const found = await checkFolder(folder);
      switch (found) {
        case "folder":
          continue;
        case "path not found":
          return `folder '${folder}' ${where} does not exist`;
        case "not a folder":
          return `'${folder}' ${where} is not a folder`;
        case "cannot read path":
          return `cannot read '${folder}' ${where}`;
        default:
          return found satisfies never;
      }
    }
  }
  return null;
}

/** A file system error, said as what the user can fix. */
export function fileProblem(err: NodeJS.ErrnoException, dir: string): string {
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
