import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectName } from "./config.ts";
import { CurrentProjectStore, otherProjectNamedFirst, startingProject } from "./currentProject.ts";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const projects = [{ name: "honk" as ProjectName }, { name: "remex" as ProjectName }];

test("an intention that starts with another project's name names that project", () => {
  const remex = "remex" as ProjectName;
  expect(otherProjectNamedFirst("honk login", projects, remex)).toBe("honk" as ProjectName);
  expect(otherProjectNamedFirst("honk", projects, remex)).toBe("honk" as ProjectName);
  expect(otherProjectNamedFirst("remex login", projects, remex)).toBeNull();
  expect(otherProjectNamedFirst("fix honk login", projects, remex)).toBeNull();
  expect(otherProjectNamedFirst("honky login", projects, remex)).toBeNull();
});

test("the starting project is the first choice the config still has, or else the first project", () => {
  expect(startingProject(["remex"], projects)).toBe("remex" as ProjectName);
  expect(startingProject([null], projects)).toBe("honk" as ProjectName);
  expect(startingProject(["gone"], projects)).toBe("honk" as ProjectName);
  // A running pomodoro's project comes before the saved one, while the config has it.
  expect(startingProject(["remex", "honk"], projects)).toBe("remex" as ProjectName);
  expect(startingProject(["gone", "remex"], projects)).toBe("remex" as ProjectName);
  expect(startingProject(["remex"], [])).toBeNull();
});

test("the current project is saved and read back; no file or another shape reads as none", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-current-"));
  dirs.push(dir);
  const store = new CurrentProjectStore(dir);
  expect(await store.read()).toBeNull();
  await store.save("remex" as ProjectName);
  expect(await store.read()).toBe("remex");
  await Bun.write(join(dir, "current-project.json"), '"remex"');
  expect(await store.read()).toBeNull();
});
