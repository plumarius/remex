// The current project: the one the user works on now. There is always one
// when the config has projects. It is kept in REMEX_DIR/current-project.json,
// so it stays across restarts and days.

import { join } from "node:path";
import type { ProjectName } from "./config.ts";
import { readJson, writeJson } from "./dataFiles.ts";

/**
 * The current project at start: the first of `choices` that the config still
 * has, or else the first project of the config. Null only with no projects.
 *
 *   startingProject([running pomodoro's project, saved one], projects)
 */
export function startingProject(
  choices: readonly (string | null)[],
  projects: readonly { name: ProjectName }[],
): ProjectName | null {
  for (const choice of choices) {
    const found = projects.find((project) => project.name === choice);
    if (found !== undefined) return found.name;
  }
  return projects[0]?.name ?? null;
}

/**
 * Another project of the config that the intention starts with, or null.
 * Before, "/pomodoro honk login" named the project first; now "honk login"
 * is the intention, so remex points the user to /project. Remove this once
 * the old form is out of habit, a few releases after the change.
 *
 *   otherProjectNamedFirst("honk login", projects, "remex") -> "honk"
 *   otherProjectNamedFirst("fix login", projects, "remex")  -> null
 */
export function otherProjectNamedFirst(
  intention: string,
  projects: readonly { name: ProjectName }[],
  current: ProjectName,
): ProjectName | null {
  const first = intention.trim().split(/\s+/)[0];
  if (first === current) return null;
  return projects.find((project) => project.name === first)?.name ?? null;
}

export class CurrentProjectStore {
  readonly #file: string;

  /** `dir` is REMEX_DIR. */
  constructor(dir: string) {
    this.#file = join(dir, "current-project.json");
  }

  /** The saved name. No file, or a file of another shape, such as from a hand edit, reads as none. */
  async read(): Promise<string | null> {
    const saved = (await readJson(this.#file)) as { project?: unknown } | null;
    return typeof saved?.project === "string" ? saved.project : null;
  }

  async save(project: ProjectName): Promise<void> {
    await writeJson(this.#file, { project });
  }
}
