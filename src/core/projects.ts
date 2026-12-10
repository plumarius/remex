// What remex finds when it starts: the config, and the GitHub repo of each
// project in it.

import { type ConfigResult, loadConfig, type ProjectName } from "./config.ts";
import { findRepo, type ProjectRepo } from "./repo.ts";

/** A project as the sidebar shows it. */
export interface ProjectView {
  name: ProjectName;
  repo: ProjectRepo;
}

/** The config's projects with their repos, or why there are none. */
export type Startup = Exclude<ConfigResult, { kind: "ok" }> | { kind: "ok"; projects: ProjectView[]; model: string };

/** Reads the config in `dir`, and finds each project's repo, in the order of the file. */
export async function loadProjects(dir: string, home: string): Promise<Startup> {
  const loaded = await loadConfig(dir, home);
  if (loaded.kind !== "ok") return loaded;
  const projects = await Promise.all(
    loaded.config.projects.map(async ({ name, path }) => ({ name, repo: await findRepo(path) })),
  );
  return { kind: "ok", projects, model: loaded.config.model };
}
