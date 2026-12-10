import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, loadConfig, parseConfig, remexDir } from "./config.ts";

const where = { file: "/data/config.json", home: "/home/ada" };

test("a valid file lists the projects in file order, with ~ expanded", () => {
  const text = `{"projects": [
    {"name": "honk", "path": "~/code/honk"},
    {"name": "other", "path": "/srv/other"}
  ]}`;
  expect(parseConfig(text, where)).toEqual({
    kind: "ok",
    config: {
      projects: [
        { name: "honk", path: "/home/ada/code/honk" },
        { name: "other", path: "/srv/other" },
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
  ['{"projects": [{"name": 42, "path": "/a"}]}', "expected text in 'name' of project 1"],
  ['{"projects": [{"name": "honk", "path": ["/a"]}]}', "expected text in 'path' of project 'honk'"],
  ['{"projects": [], "model": 4}', "expected text in 'model', such as 'sonnet'"],
  ['{"projects": [], "model": " "}', "expected text in 'model', such as 'sonnet'"],
  ['{"projects": [], "pomodoroMinutes": 0}', "expected a whole number of minutes in 'pomodoroMinutes', such as 25"],
  ['{"projects": [], "breakMinutes": "5"}', "expected a whole number of minutes in 'breakMinutes', such as 25"],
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

  await writeFile(join(dir, "config.json"), '{"projects": [], "model": " opus "}');
  expect(await loadConfig(dir, "/home/ada")).toEqual({ kind: "ok", config: { projects: [], settings: { ...DEFAULT_SETTINGS, model: "opus" } } });

  await writeFile(join(dir, "config.json"), '{"projects": [], "pomodoroMinutes": 50, "breakMinutes": 10}');
  expect(await loadConfig(dir, "/home/ada")).toEqual({
    kind: "ok",
    config: { projects: [], settings: { ...DEFAULT_SETTINGS, pomodoroMinutes: 50, breakMinutes: 10 } },
  });
});

test("'notifications' is true or false", async () => {
  const parse = (text: string) => parseConfig(text, { file: "config.json", home: "/home/ada" });
  expect(parse('{"projects": [], "notifications": false}')).toMatchObject({ config: { settings: { notifications: false } } });
  expect(parse('{"projects": [], "notifications": "no"}')).toEqual({
    kind: "invalid",
    file: "config.json",
    problem: "expected true or false in 'notifications'",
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
