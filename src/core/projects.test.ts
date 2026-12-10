import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./config.ts";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { loadProjects } from "./projects.ts";

test("a valid config gives each project with its repo, in file order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-projects-"));
  await $`git init -q ${dir}/zeta && git -C ${dir}/zeta remote add origin https://github.com/me/zeta.git`;
  await $`mkdir ${dir}/alpha`;
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      projects: [
        { name: "zeta", path: join(dir, "zeta") },
        { name: "alpha", path: join(dir, "alpha") },
        { name: "gone", path: join(dir, "gone") },
      ],
    }),
  );
  expect(await loadProjects(dir, "/home/ada")).toEqual({
    kind: "ok",
    projects: [
      { name: "zeta", repo: { kind: "github", path: join(dir, "zeta"), repo: "me/zeta" } },
      { name: "alpha", repo: { kind: "problem", note: "not a git clone" } },
      { name: "gone", repo: { kind: "problem", note: "path not found" } },
    ],
    settings: DEFAULT_SETTINGS,
  } as never);
});

test("a config remex cannot use gives no projects, and says why", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-projects-"));
  expect(await loadProjects(dir, "/home/ada")).toEqual({ kind: "missing", file: join(dir, "config.json") });
});
