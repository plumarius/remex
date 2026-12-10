import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, loadConfig, parseConfig, remexDir } from "./config.ts";

const where = { file: "/data/config.json", home: "/home/ada" };

test("a valid file lists the projects in file order, with ~ expanded", () => {
  const text = `{"projects": [
    {"name": "honk", "path": "~/code/honk", "read": ["~/notes", "/srv/docs/"]},
    {"name": "other", "path": "/srv/other"}
  ]}`;
  expect(parseConfig(text, where)).toEqual({
    kind: "ok",
    config: {
      projects: [
        { name: "honk", path: "/home/ada/code/honk", read: ["/home/ada/notes", "/srv/docs"] },
        { name: "other", path: "/srv/other", read: [] },
      ],
      settings: DEFAULT_SETTINGS,
    },
  } as never);
});

test.each([
  ["{ not json", "not valid JSON"],
  ["[]", "expected an object with 'projects'"],
  ['{"projects": {}}', "expected a list in 'projects'"],
  ['{"projects": [1]}', "project 1 is not an object"],
  ['{"projects": [{"path": "~/x"}]}', "project 1 has no 'name'"],
  ['{"projects": [{"name": "  ", "path": "~/x"}]}', "project 1 has no 'name'"],
  ['{"projects": [{"name": "honk"}]}', "project 'honk' has no 'path'"],
  ['{"projects": [{"name": "a", "path": "/a"}, {"name": "a", "path": "/b"}]}', "two projects are named 'a'"],
  ['{"projects": [{"name": "a", "path": "/a"}, {"name": "A", "path": "/b"}]}', "two projects are named 'A'"],
  ['{"projects": [{"name": "web/app", "path": "/a"}]}', "project 'web/app' needs a plain 'name', without '/' or '\\', such as 'honk'"],
  ['{"projects": [{"name": "..", "path": "/a"}]}', "project '..' needs a plain 'name', without '/' or '\\', such as 'honk'"],
  ['{"projects": [{"name": "my app", "path": "/a"}]}', "project 'my app' needs a name without spaces, such as 'my-app'"],
  ['{"projects": [{"name": "my\\tapp", "path": "/a"}]}', "project 'my\tapp' needs a name without spaces, such as 'my-app'"],
  ['{"projects": [{"name": 42, "path": "/a"}]}', "expected text in 'name' of project 1"],
  ['{"projects": [{"name": "honk", "path": ["/a"]}]}', "expected text in 'path' of project 'honk'"],
  ['{"projects": [{"name": "honk", "path": "/a", "pat": "/b"}]}', "unknown key 'pat' in project 1: use 'name', 'path', 'read'"],
  ['{"projects": [{"name": "honk", "path": "/a", "read": "/b"}]}', "expected a list of folders in 'read' of project 'honk', such as [\"~/code/honk-notes\"]"],
  ['{"projects": [{"name": "honk", "path": "/a", "read": [""]}]}', "expected a folder in each entry of 'read' of project 'honk'"],
  ['{"projects": [{"name": "honk", "path": "/a", "read": [3]}]}', "expected a folder in each entry of 'read' of project 'honk'"],
  ['{"projects": [{"name": "honk", "path": "/a", "read": ["notes"]}]}', "project 'honk' needs a full folder in 'read', such as '~/notes': 'notes'"],
  ['{"projects": [], "coach": "opus"}', "expected an object in 'coach'"],
  ['{"projects": [], "coach": {"model": 4}}', "expected text in 'coach.model', such as 'sonnet'"],
  ['{"projects": [], "coach": {"model": " "}}', "expected text in 'coach.model', such as 'sonnet'"],
  ['{"projects": [], "coach": {"language": "fr"}}', "expected 'en' or 'es-AR' in 'coach.language'"],
  ['{"projects": [], "coach": {"modle": "opus"}}', "unknown key 'coach.modle': use 'model', 'language'"],
  ['{"projects": [], "pomodoro": []}', "expected an object in 'pomodoro'"],
  ['{"projects": [], "pomodoro": {"workMinutes": 0}}', "expected a whole number of minutes in 'pomodoro.workMinutes', such as 25"],
  ['{"projects": [], "pomodoro": {"breakMinutes": "5"}}', "expected a whole number of minutes in 'pomodoro.breakMinutes', such as 25"],
  ['{"projects": [], "pomodoro": {"breakMinutes": 2.5}}', "expected a whole number of minutes in 'pomodoro.breakMinutes', such as 25"],
  ['{"projects": [], "pomodoro": {"notifications": "no"}}', "expected true or false in 'pomodoro.notifications'"],
  ['{"projects": [], "pomodoro": {"workMinute": 50}}', "unknown key 'pomodoro.workMinute': use 'workMinutes', 'breakMinutes', 'notifications'"],
  ['{"projects": [], "theme": "dark"}', "unknown key 'theme': use 'projects', 'coach', 'pomodoro'"],
  ['{"projects": [], "model": "opus"}', "'model' moved to 'coach.model'"],
  ['{"projects": [], "pomodoroMinutes": 50}', "'pomodoroMinutes' moved to 'pomodoro.workMinutes'"],
  ['{"projects": [], "breakMinutes": 10}', "'breakMinutes' moved to 'pomodoro.breakMinutes'"],
  ['{"projects": [], "notifications": false}', "'notifications' moved to 'pomodoro.notifications'"],
  ['{"projects": [{"name": "honk", "path": "code/honk"}]}', "project 'honk' needs a full 'path', such as '~/code/honk'"],
])("%s is invalid: %s", (text, problem) => {
  const result = parseConfig(text, where);
  expect(result.kind).toBe("invalid");
  if (result.kind === "invalid") {
    expect(result.problem).toStartWith(problem);
    expect(result.file).toBe("/data/config.json");
  }
});

test("REMEX_DIR picks the data folder, and ~/.remex is the default", () => {
  expect(remexDir({}, "/home/ada")).toBe("/home/ada/.remex");
  expect(remexDir({ REMEX_DIR: "/tmp/scratch" }, "/home/ada")).toBe("/tmp/scratch");
  expect(remexDir({ REMEX_DIR: "~/r" }, "/home/ada")).toBe("/home/ada/r");
});

test("loadConfig says when the file is missing, and reads it when it is there", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-config-"));
  expect(await loadConfig(dir, "/home/ada")).toEqual({ kind: "missing", file: join(dir, "config.json") });

  await writeFile(join(dir, "config.json"), '{"projects": []}');
  expect(await loadConfig(dir, "/home/ada")).toEqual({ kind: "ok", config: { projects: [], settings: DEFAULT_SETTINGS } });

  await writeFile(join(dir, "config.json"), '{"projects": [], "coach": {"model": " opus "}}');
  expect(await loadConfig(dir, "/home/ada")).toEqual({
    kind: "ok",
    config: { projects: [], settings: { ...DEFAULT_SETTINGS, coach: { model: "opus", language: "en" } } },
  });
});

test("a folder in 'read' must exist and be a folder", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-config-"));
  const config = (read: string) => JSON.stringify({ projects: [{ name: "fowl", path: "/code/fowl", read: [dir, read] }] });
  const file = join(dir, "config.json");

  await writeFile(file, config(join(dir, "puzzles")));
  expect(await loadConfig(dir, "/home/ada")).toEqual({
    kind: "invalid",
    file,
    problem: `folder '${join(dir, "puzzles")}' in 'read' of project 'fowl' does not exist`,
  });

  await writeFile(file, config(file));
  expect(await loadConfig(dir, "/home/ada")).toEqual({
    kind: "invalid",
    file,
    problem: `'${file}' in 'read' of project 'fowl' is not a folder`,
  });

  await writeFile(file, config(dir));
  expect((await loadConfig(dir, "/home/ada")).kind).toBe("ok");
});

test("each section has its own keys, and a key left out keeps its default", () => {
  const text = `{
    "projects": [],
    "coach": { "language": "es-AR" },
    "pomodoro": { "workMinutes": 50, "notifications": false }
  }`;
  expect(parseConfig(text, where)).toEqual({
    kind: "ok",
    config: {
      projects: [],
      settings: {
        coach: { model: "sonnet", language: "es-AR" },
        pomodoro: { workMinutes: 50, breakMinutes: 5, notifications: false },
      },
    },
  });
});

test("a REMEX_DIR that is a file gets a message the user can act on", async () => {
  const dir = await mkdtemp(join(tmpdir(), "remex-config-"));
  const file = join(dir, "not-a-folder");
  await writeFile(file, "");
  expect(await loadConfig(file, "/home/ada")).toEqual({
    kind: "invalid",
    file: join(file, "config.json"),
    problem: `'${file}' is not a folder`,
  });
});
