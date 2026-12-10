import { expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { parseStatus, parseWorktrees, readLocalWork, shownPath } from "./localWork.ts";

test("parseWorktrees reads each worktree, and leaves out bare and prunable ones", () => {
  const output = [
    "worktree /code/honk", "HEAD 1111111111111111111111111111111111111111", "branch refs/heads/main", "",
    "worktree /code/honk-csv", "HEAD 2222222222222222222222222222222222222222", "branch refs/heads/feat/csv", "locked", "",
    "worktree /code/honk-try", "HEAD 3333333333333333333333333333333333333333", "detached", "",
    "worktree /code/honk-new", "HEAD 0000000000000000000000000000000000000000", "branch refs/heads/new", "",
    "worktree /code/gone", "HEAD 4444444444444444444444444444444444444444", "branch refs/heads/gone", "prunable gitdir file points to non-existent location", "",
    "worktree /code/bare.git", "bare", "",
  ].join("\0");
  expect(parseWorktrees(output)).toEqual([
    { path: "/code/honk", unborn: false, branch: "main" },
    { path: "/code/honk-csv", unborn: false, branch: "feat/csv" },
    { path: "/code/honk-try", unborn: false, branch: null },
    { path: "/code/honk-new", unborn: true, branch: "new" },
  ]);
});

test("parseStatus gives each changed path, the new one for a rename", () => {
  const output = [" M src/a.ts", "R  b new.ts", "b old.ts", "?? notes/x.md", " D gone.ts", ""].join("\0");
  expect(parseStatus(output)).toEqual(["src/a.ts", "b new.ts", "notes/x.md", "gone.ts"]);
  expect(parseStatus("")).toEqual([]);
});

test.each([
  ["/home/me/code/honk", "~/code/honk"],
  ["/home/me/code/honk-csv", "../honk-csv"],
  ["/home/me/code/honk/.worktrees/try", ".worktrees/try"],
  ["/home/me/elsewhere/honk-old", "~/elsewhere/honk-old"],
  ["/tmp/honk-scratch", "/tmp/honk-scratch"],
  ["/home/me/code", "~/code"],
  ["/home/me", "~"],
])("shownPath %s -> %s", (path, shown) => {
  expect(shownPath({ path, clone: "/home/me/code/honk", home: "/home/me" })).toBe(shown);
});

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

/** A commit in `dir`, made at `at`, with the user's own signing turned off for these scratch repos. */
async function commit(dir: string, file: string, at: Date): Promise<void> {
  await writeFile(join(dir, file), String(at.getTime()));
  const date = at.toISOString();
  await $`git -C ${dir} add ${file} && git -C ${dir} -c commit.gpgsign=false commit -q -m ${file}`.env({ ...GIT_ENV, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
}

/** Sets the time of `path` to `at`. */
const touch = (path: string, at: Date) => utimes(path, at, at);

const DAY_1 = new Date(2026, 11, 1, 10, 0);
const DAY_5 = new Date(2026, 11, 5, 10, 0);
const DAY_7 = new Date(2026, 11, 7, 10, 0);
const DAY_8 = new Date(2026, 11, 8, 10, 0);

test("readLocalWork lists each worktree with changes not committed or commits not pushed", async () => {
  // A home folder with a clone, its upstream in a bare repo, and worktrees.
  const home = await realpath(await mkdtemp(join(tmpdir(), "remex-local-")));
  const honk = join(home, "code/honk");
  await $`git init -q --bare -b main ${home}/origin.git && git init -q -b main ${honk} && git -C ${honk} remote add origin ${home}/origin.git`;
  await commit(honk, "a.txt", DAY_1);
  await $`git -C ${honk} push -q -u origin main`;

  // The main checkout: one commit ahead of its upstream, and a file not committed.
  await commit(honk, "b.txt", DAY_5);
  await writeFile(join(honk, "new.txt"), "x");
  await touch(join(honk, "new.txt"), DAY_7);

  // Next to it, a branch with no upstream: only its own 2 commits count, not the one on origin/main.
  await $`git -C ${honk} worktree add -q -b csv ../honk-csv origin/main`;
  await commit(join(home, "code/honk-csv"), "c.txt", DAY_5);
  await commit(join(home, "code/honk-csv"), "d.txt", DAY_8);

  // A clean worktree adds nothing.
  await $`git -C ${honk} worktree add -q -b clean ../honk-clean origin/main`;

  // Far away, on a detached HEAD: a deleted file has the time of its folder,
  // and an untracked folder its own time.
  await $`git -C ${honk} worktree add -q --detach ${home}/elsewhere/try origin/main`;
  await rm(join(home, "elsewhere/try/a.txt"));
  await mkdir(join(home, "elsewhere/try/node_modules/x"), { recursive: true });
  await writeFile(join(home, "elsewhere/try/node_modules/x/index.js"), "x");
  await touch(join(home, "elsewhere/try/node_modules/x/index.js"), DAY_8);
  await touch(join(home, "elsewhere/try/node_modules"), DAY_1);
  await touch(join(home, "elsewhere/try"), DAY_7);

  // A branch whose upstream was deleted after its merge counts no commits.
  await $`git -C ${honk} worktree add -q -b merged ../honk-merged origin/main`;
  await commit(join(home, "code/honk-merged"), "m.txt", DAY_5);
  await $`git -C ${honk} push -q -u origin merged && git -C ${honk} push -q origin --delete merged && git -C ${honk} fetch -q --prune origin`;

  // A worktree whose folder is gone is left out, a locked one too.
  await $`git -C ${honk} worktree add -q -b gone ../honk-gone origin/main`;
  await rm(join(home, "code/honk-gone"), { recursive: true });
  await $`git -C ${honk} worktree add -q --lock -b away ../honk-away origin/main`;
  await rm(join(home, "code/honk-away"), { recursive: true });

  expect(await readLocalWork(honk, home)).toEqual({
    ok: true,
    value: [
      { path: "~/code/honk", branch: "main", uncommitted: true, unpushed: 1, newest: DAY_7 },
      { path: "../honk-csv", branch: "csv", uncommitted: false, unpushed: 2, newest: DAY_8 },
      { path: "~/elsewhere/try", branch: null, uncommitted: true, unpushed: 0, newest: DAY_7 },
    ],
  });

  // Pushed and committed, nothing is left.
  await $`git -C ${honk} push -q origin main && git -C ${honk} push -q origin csv && git -C ${honk} worktree remove --force ${home}/elsewhere/try`;
  await rm(join(honk, "new.txt"));
  expect(await readLocalWork(honk, home)).toEqual({ ok: true, value: [] });
});

test("in a clone with no remote, only changes not committed count", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "remex-local-")));
  const dir = join(home, "solo");
  await $`git init -q -b main ${dir}`;
  // No commits yet: there is nothing to push either way.
  await writeFile(join(dir, "first.txt"), "x");
  await touch(join(dir, "first.txt"), DAY_5);
  expect(await readLocalWork(dir, home)).toEqual({ ok: true, value: [{ path: "~/solo", branch: "main", uncommitted: true, unpushed: 0, newest: DAY_5 }] });

  await commit(dir, "first.txt", DAY_7);
  expect(await readLocalWork(dir, home)).toEqual({ ok: true, value: [] });
});

test("a folder that is not a git clone fails the read", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "remex-local-")));
  await mkdir(join(home, "plain"));
  const read = await readLocalWork(join(home, "plain"), home);
  expect(read).toMatchObject({ ok: false });
  expect(await readLocalWork(join(home, "missing"), home)).toMatchObject({ ok: false });
});
