import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { Remex } from "../core/remex.ts";
import { App } from "./App.tsx";
import { DARK } from "./theme.ts";

async function renderApp(size = { width: 100, height: 24 }) {
  let quits = 0;
  const remex = new Remex({ quit: () => void quits++ });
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
  const app = await renderApp({ width: 70, height: 20 });
  expect(await app.screen()).not.toContain("projects");
});
