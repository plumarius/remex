import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { findRepo, parseGitHubRemote } from "./repo.ts";

test.each([
  ["https://github.com/agustingianni/honk.git", "agustingianni/honk"],
  ["https://github.com/agustingianni/honk", "agustingianni/honk"],
  ["git@github.com:plumarius/remex.git", "plumarius/remex"],
  ["ssh://git@github.com/plumarius/remex.git\n", "plumarius/remex"],
  ["ssh://git@github.com:22/plumarius/remex.git", "plumarius/remex"],
  ["https://x-access-token:abc@github.com/plumarius/remex.git", "plumarius/remex"],
  ["git@GitHub.com:plumarius/remex", "plumarius/remex"],
  ["https://gitlab.com/someone/thing.git", null],
  ["/srv/git/thing.git", null],
])("%s -> %s", (url, repo) => {
  expect(parseGitHubRemote(url)).toBe(repo as never);
});

async function scratch(): Promise<string> {
  return mkdtemp(join(tmpdir(), "remex-repo-"));
}

test("a clone with a GitHub origin gives its repo", async () => {
  const dir = await scratch();
  await $`git init -q ${dir} && git -C ${dir} remote add origin git@github.com:someone/thing.git`;
  expect(await findRepo(dir)).toEqual({ kind: "github", repo: "someone/thing" } as never);
});

test("each problem gives its note", async () => {
  const dir = await scratch();
  expect(await findRepo(join(dir, "missing"))).toEqual({ kind: "problem", note: "path not found" });
  expect(await findRepo(dir)).toEqual({ kind: "problem", note: "not a git clone" });

  await $`git init -q ${dir}`;
  expect(await findRepo(dir)).toEqual({ kind: "problem", note: "no GitHub origin" });

  await $`git -C ${dir} remote add origin https://gitlab.com/someone/thing.git`;
  expect(await findRepo(dir)).toEqual({ kind: "problem", note: "no GitHub origin" });
});

test("a file is not a folder", async () => {
  const dir = await scratch();
  await Bun.write(join(dir, "README.md"), "hi");
  expect(await findRepo(join(dir, "README.md"))).toEqual({ kind: "problem", note: "not a folder" });
});

test("a plain folder inside another clone is not a git clone", async () => {
  const dir = await scratch();
  await $`git init -q ${dir} && git -C ${dir} remote add origin git@github.com:me/dotfiles.git && mkdir -p ${dir}/code/honk`;
  expect(await findRepo(join(dir, "code/honk"))).toEqual({ kind: "problem", note: "not a git clone" });
});
