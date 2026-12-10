import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "./config.ts";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { loadProjects } from "./projects.ts";

test("a valid config gives each project with its repo and its folders, in file order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-projects-"));
  await $`git init -q ${dir}/zeta && git -C ${dir}/zeta remote add origin https://github.com/me/zeta.git`;
  await $`mkdir ${dir}/alpha ${dir}/notes`;
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      projects: [
        { name: "zeta", path: join(dir, "zeta") },
        { name: "alpha", path: join(dir, "alpha") },
        { name: "gone", path: join(dir, "gone"), read: [join(dir, "notes")] },
      ],
    }),
  );
  expect(await loadProjects(dir, "/home/ada")).toEqual({
    startup: {
      kind: "ok",
      projects: [
        { name: "zeta", repo: { kind: "github", path: join(dir, "zeta"), repo: "me/zeta" } },
        { name: "alpha", repo: { kind: "problem", note: "not a git clone" } },
        { name: "gone", repo: { kind: "problem", note: "path not found" } },
      ],
      settings: DEFAULT_SETTINGS,
    },
    // A path that does not exist is left out; one that is not a clone is still read.
    folders: [
      { name: "zeta", folders: [join(dir, "zeta")] },
      { name: "alpha", folders: [join(dir, "alpha")] },
      { name: "gone", folders: [join(dir, "notes")] },
    ],
  } as never);
});

test("a config remex cannot use gives no projects, and says why", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-projects-"));
  expect(await loadProjects(dir, "/home/ada")).toEqual({
    startup: { kind: "missing", file: join(dir, "config.json") },
    folders: [],
  });
});

test("a folder that holds the data folder is left out of the folders the coach reads", async () => {
  const top = await mkdtemp(join(tmpdir(), "remex-projects-"));
  const dir = join(top, "dotfiles", ".remex");
  await $`mkdir -p ${dir} ${top}/dotfiles-notes`;
  await writeFile(
    join(dir, "config.json"),
    JSON.stringify({
      projects: [{ name: "dotfiles", path: join(top, "dotfiles"), read: [join(top, "dotfiles-notes"), dir] }],
    }),
  );
  const { folders } = await loadProjects(dir, "/home/ada");
  expect(folders).toEqual([{ name: "dotfiles", folders: [join(top, "dotfiles-notes")] }] as never);
});
