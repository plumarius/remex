import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import type { ProjectName } from "../core/config.ts";
import type { Startup } from "../core/projects.ts";
import { Remex } from "../core/remex.ts";
import type { RepoSlug } from "../core/repo.ts";
import { App } from "./App.tsx";
import { DARK } from "./theme.ts";

const NO_PROJECTS: Startup = { kind: "ok", projects: [] };

async function renderApp({ size = { width: 100, height: 24 }, startup = NO_PROJECTS } = {}) {
  let quits = 0;
  const remex = new Remex({ quit: () => void quits++ }, startup);
  const setup = await testRender(<App remex={remex} theme={{ colors: DARK, motion: false }} />, size);
  const screen = async () => {
    await act(async () => setup.renderOnce());
    return setup.captureCharFrame();
  };
  const type = async (line: string) => {
    await act(async () => {
      await setup.mockInput.typeText(line);
      setup.mockInput.pressEnter();
    });
    return screen();
  };
  return { ...setup, screen, type, quits: () => quits };
}

test("the screen has the chat, the sidebar, the input and the status bar", async () => {
  const app = await renderApp();
  const screen = await app.screen();
  expect(screen).toContain("chat");
  expect(screen).toContain("projects");
  expect(screen).toContain("> ");
  expect(screen).toContain("Ctrl+C or /quit to leave");
});

test("a typed line shows in the chat as the user's line", async () => {
  const app = await renderApp();
  const screen = await app.type("hello coach");
  expect(screen).toMatch(/you\s+hello coach/);
});

test("an unknown command shows an error line, not a chat line", async () => {
  const app = await renderApp();
  const screen = await app.type("/foo bar");
  expect(screen).toMatch(/error\s+unknown command '\/foo'/);
  expect(screen).not.toMatch(/you\s+\/foo/);
});

test("/quit and Ctrl+C both quit", async () => {
  const app = await renderApp();
  await app.type("/quit");
  expect(app.quits()).toBe(1);
  await act(async () => app.mockInput.pressCtrlC());
  expect(app.quits()).toBe(2);
});

test("a narrow terminal hides the sidebar", async () => {
  const app = await renderApp({ size: { width: 70, height: 20 } });
  expect(await app.screen()).not.toContain("projects");
});

const name = (n: string) => n as ProjectName;

test("the sidebar lists the projects in file order, with a note for each problem", async () => {
  // Short enough that the list does not fit: no name may get squeezed out.
  const app = await renderApp({
    size: { width: 100, height: 16 },
    startup: {
      kind: "ok",
      projects: [
        { name: name("zeta"), repo: { kind: "github", repo: "someone/zeta" as RepoSlug } },
        { name: name("alpha"), repo: { kind: "problem", note: "not a git clone" } },
        { name: name("mid"), repo: { kind: "problem", note: "no GitHub origin" } },
        { name: name("last"), repo: { kind: "problem", note: "path not found" } },
      ],
    },
  });
  const sidebar = (await app.screen())
    .split("\n")
    .map((row) => row.slice(70))
    .join("\n");
  expect(sidebar).toMatch(/zeta[^]*alpha[^]*not a git clone[^]*mid[^]*no GitHub origin[^]*last[^]*path not found/);
});

test("no config file: the chat says where to create it, with an example", async () => {
  const app = await renderApp({
    size: { width: 110, height: 30 },
    startup: { kind: "missing", file: "/tmp/r/config.json" },
  });
  const screen = await app.screen();
  expect(screen).toMatch(/remex\s+No config file yet\. Create '\/tmp\/r\/config\.json'/);
  expect(screen).toContain('{ "name": "honk", "path": "~/code/honk" },');
  expect(screen).toContain("no projects yet");
});

test("a config with a problem shows one error line that names the file", async () => {
  const app = await renderApp({
    startup: { kind: "invalid", file: "/tmp/r/config.json", problem: "two projects are named 'a'" },
  });
  expect(await app.screen()).toMatch(/error\s+cannot use '\/tmp\/r\/config\.json': two projects are named 'a'/);
});
