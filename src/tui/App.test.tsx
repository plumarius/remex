import { expect, test } from "bun:test";
import { MouseButton, TextAttributes } from "@opentui/core";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import { DEFAULT_SETTINGS, type ProjectName } from "../core/config.ts";
import type { FactsResult, Milestone } from "../core/facts.ts";
import type { Day } from "../shared/day.ts";
import type { Startup } from "../core/projects.ts";
import type { TurnResult } from "../core/coach.ts";
import { Remex } from "../core/remex.ts";
import { TEST_NOW, testHost } from "../core/testHost.ts";
import type { RepoSlug } from "../core/repo.ts";
import { App } from "./App.tsx";
import { DARK } from "./theme.ts";

const NO_PROJECTS: Startup = { kind: "ok", projects: [], settings: DEFAULT_SETTINGS };

async function renderApp({ size = { width: 100, height: 24 }, startup = NO_PROJECTS, host = testHost() } = {}) {
  let quits = 0;
  const remex = await Remex.start({ ...host, quit: () => void quits++ }, startup);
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
  return { ...setup, remex, screen, type, quits: () => quits };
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
    size: { width: 100, height: 18 },
    startup: {
      kind: "ok",
      settings: DEFAULT_SETTINGS,
      projects: [
        { name: name("zeta"), repo: { kind: "github", path: "/code/zeta", repo: "someone/zeta" as RepoSlug } },
        { name: name("alpha"), repo: { kind: "problem", note: "not a git clone" } },
        { name: name("mid"), repo: { kind: "local", path: "/code/mid" } },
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

const facts = (milestone: Partial<Milestone> | null, lastChange: Date) => ({
  ok: true as const,
  facts: {
    milestone: milestone && { number: 1, title: "Hosted honk", due: null, open: 34, closed: 11, ...milestone },
    openMilestones: [],
    lastChange,
  },
});

async function sidebarAfterRead(results: Record<string, FactsResult>, host = testHost(results)) {
  const remex = await Remex.start(host, {
    kind: "ok",
    settings: DEFAULT_SETTINGS,
    projects: [
      { name: name("honk"), repo: { kind: "github", path: "/code/honk", repo: "me/honk" as RepoSlug } },
      { name: name("other"), repo: { kind: "github", path: "/code/other", repo: "me/other" as RepoSlug } },
    ],
  });
  await remex.refreshFacts();
  const setup = await testRender(<App remex={remex} theme={{ colors: DARK, motion: false }} />, { width: 100, height: 30 });
  const screen = async () => {
    await act(async () => setup.renderOnce());
    return setup
      .captureCharFrame()
      .split("\n")
      .map((row) => row.slice(72, 98).trimEnd())
      .filter((row) => row.trim() !== "")
      .join("\n");
  };
  return { remex, host, screen };
}

test("the sidebar shows four lines for a milestone, and two without one", async () => {
  const { screen } = await sidebarAfterRead({
    "me/honk": facts({ due: "2027-01-08" as Day }, new Date(2026, 11, 9, 9, 0)),
    "me/other": facts(null, new Date(2026, 10, 25, 12, 0)),
  });
  expect(await screen()).toContain(
    ["honk", "  Hosted honk", "  due in 30 days", "  11 of 45 issues closed"].join("\n"),
  );
  expect(await screen()).toContain("> honk\n  Hosted honk");
  expect(await screen()).toContain("  last change: today\n  other\n  no milestone\n  last change: 14 days ago");
});

test("a late milestone says how late", async () => {
  const { screen } = await sidebarAfterRead({
    "me/honk": facts({ due: "2026-12-04" as Day }, new Date(2026, 11, 9, 9, 0)),
    "me/other": facts(null, new Date(2026, 11, 9, 9, 0)),
  });
  expect(await screen()).toContain("  5 days late");
});

test("a failed read keeps the last values and says since when they are stale", async () => {
  const results: Record<string, FactsResult> = {
    "me/honk": facts({}, new Date(2026, 11, 9, 9, 0)),
  };
  const { remex, host, screen } = await sidebarAfterRead(results);
  expect(await screen()).toContain("  cannot read GitHub:\n  no facts for 'me/other'");

  results["me/honk"] = { ok: false, error: "no network" };
  host.now = new Date(2026, 11, 9, 10, 50);
  await act(async () => remex.refreshFacts());
  const after = await screen();
  expect(after).toContain("  Hosted honk");
  expect(after).toContain("  stale since 10:40:\n  no network");
});

test("a read that throws shows like a failed read", async () => {
  const host = testHost();
  host.readFacts = async () => {
    throw new Error("parse bug");
  };
  const remex = await Remex.start(host, { kind: "ok", projects: [{ name: name("honk"), repo: { kind: "github", path: "/code/honk", repo: "me/honk" as RepoSlug } }], settings: DEFAULT_SETTINGS });
  await remex.refreshFacts();
  expect(remex.snapshot().facts.get(name("honk"))).toEqual({ kind: "failed", error: "Error: parse bug" });
});

test("a typed line goes to the coach with its time, and the answer shows in the chat", async () => {
  const host = testHost();
  const app = await renderApp({ host });
  const screen = await app.type("hello coach");
  expect(host.messages).toEqual([{ kind: "you", text: "hello coach", at: TEST_NOW, facts: "No projects in the config.", issues: null, newProject: null }]);
  expect(screen).toMatch(/you\s+hello coach/);
  expect(screen).toMatch(/coach\s+heard: hello coach/);
});

/** A coach whose turn sends `pieces`, then waits until the test calls `finish`. */
function slowCoach(host: ReturnType<typeof testHost>, pieces = ["Let me", " think."]) {
  let finish: (result: TurnResult) => void = () => {};
  let signal: AbortSignal | null = null;
  host.coach.turn = (input) => {
    signal = input.signal;
    for (const piece of pieces) input.onText(piece);
    return new Promise((resolve) => (finish = resolve));
  };
  return { finish: (result: TurnResult) => act(async () => finish(result)), signal: () => signal };
}

test("while the coach answers, the status bar says it is thinking", async () => {
  const host = testHost();
  const slow = slowCoach(host);
  const app = await renderApp({ host });
  const during = await app.type("hi");
  expect(during).toContain("coach is thinking");
  expect(during).toMatch(/coach\s+Let me think\./);
  expect(app.remex.snapshot().lines.at(-1)).toEqual({ kind: "coach", text: "Let me think.", streaming: true });
  await slow.finish({ ok: true, text: "Let me think." });
  expect(await app.screen()).not.toContain("coach is thinking");
  expect(app.remex.snapshot().lines.at(-1)).toEqual({ kind: "coach", text: "Let me think." });
});

/** The spans of the screen whose text holds `text`. */
function spansWith(app: Awaited<ReturnType<typeof renderApp>>, text: string) {
  return app.captureSpans().lines.flatMap((line) => line.spans.filter((span) => span.text.includes(text)));
}

test("the coach's markdown shows with its marks hidden", async () => {
  const host = testHost();
  const answer = "The plan was **finish the login**, with *care*.\n\n- the logout page\n- the cookie test";
  host.coach.turn = async (input) => {
    input.onText(answer);
    return { ok: true, text: answer };
  };
  const app = await renderApp({ host });
  const screen = await app.type("hi");
  expect(screen).toMatch(/coach\s+The plan was finish the login, with care\./);
  expect(screen).toContain("- the logout page");
  expect(screen).toContain("- the cookie test");
  expect(screen).not.toContain("*");
  const bold = spansWith(app, "finish the login");
  expect(bold.length).toBeGreaterThan(0);
  expect(bold.every((span) => (span.attributes & TextAttributes.BOLD) !== 0)).toBe(true);
});

test("a long answer wraps inside the chat, also beside the scrollbar", async () => {
  const host = testHost();
  const answer = "What do you want done by the end of today, and what is left of the login page?";
  host.coach.turn = async (input) => {
    input.onText(answer);
    return { ok: true, text: answer };
  };
  // Three turns fill this small chat, so its scrollbar shows.
  const app = await renderApp({ host, size: { width: 80, height: 16 } });
  for (const line of ["one", "two", "three"]) await app.type(line);
  const screen = await app.screen();
  expect(screen).toMatch(/[▄█]/);
  expect(screen).toMatch(/by the end of\s+│?\s*│[^]*today, and what is left/);
  expect(screen).not.toMatch(/end of to[▄█ ]*│/);
});

test("an answer still arriving draws an open bold as bold, with no marks", async () => {
  const host = testHost();
  slowCoach(host, ["The plan was **finish", " the lo"]);
  const app = await renderApp({ host });
  const screen = await app.type("hi");
  expect(screen).toMatch(/coach\s+The plan was finish the lo/);
  expect(screen).not.toContain("*");
});

test("the user's lines and remex's notes stay plain text", async () => {
  const app = await renderApp();
  expect(await app.type("**not bold**")).toMatch(/you\s+\*\*not bold\*\*/);
});

test("a turn that fails says so, keeps what arrived, and the next line still works", async () => {
  const host = testHost();
  const slow = slowCoach(host);
  const app = await renderApp({ host });
  await app.type("hi");
  await slow.finish({ ok: false, error: "API Error: overloaded" });
  const screen = await app.screen();
  expect(screen).toMatch(/coach\s+Let me think\./);
  expect(screen).toMatch(/error\s+the coach stopped: API Error: overloaded/);
  slow.finish = async () => {};
  host.coach.turn = testHost().coach.turn;
  expect(await app.type("again")).toMatch(/coach\s+heard: again/);
});

test("quitting during a turn stops it, with no error line", async () => {
  const host = testHost();
  const slow = slowCoach(host);
  const app = await renderApp({ host });
  await app.type("hi");
  await act(async () => app.mockInput.pressCtrlC());
  expect(slow.signal()?.aborted).toBe(true);
  await slow.finish({ ok: false, error: "aborted" });
  // Ctrl+C also ends the test renderer, so read the lines from remex.
  expect(app.remex.snapshot().lines.map((line) => line.kind)).toEqual(["you", "coach"]);
});

test("today's conversation so far shows on start", async () => {
  const host = testHost();
  host.transcripts["2026-12-09"] = [
    { from: "you", text: "morning", at: "2026-12-09T09:10:00.000Z" },
    { from: "coach", text: "Morning. The milestone is due in 7 days.", at: "2026-12-09T09:10:05.000Z" },
  ];
  const app = await renderApp({ host });
  const screen = await app.screen();
  expect(screen).toMatch(/you\s+morning[^]*coach\s+Morning\. The milestone is due in 7 days\./);
});

const HONK: Startup = {
  kind: "ok",
  settings: DEFAULT_SETTINGS,
  projects: [{ name: name("honk"), repo: { kind: "local", path: "/code/honk" } }],
};

test("a pomodoro counts down in the status bar, and its minutes show in the sidebar", async () => {
  const host = testHost();
  const app = await renderApp({ startup: HONK, host });
  await app.type("/pomodoro server login");
  host.now = new Date(TEST_NOW.getTime() + (7 * 60 + 18) * 1000);
  await act(async () => void app.remex.tick());
  const running = await app.screen();
  expect(running).toContain('remex  pomodoro 1 | honk | "server login" | 17:42');
  expect(running).not.toContain("today:");

  host.now = new Date(TEST_NOW.getTime() + 12 * 60_000);
  await app.type("/stop");
  await act(() => new Promise((done) => setTimeout(done, 0)));
  const stopped = await app.screen();
  expect(stopped).toMatch(/honk\s*│?\s*\n.*today: 12m/);
  expect(stopped).toContain("Ctrl+C or /quit to leave");
});

test("a command shows the arguments still to type, dimmed after the cursor", async () => {
  const app = await renderApp({ startup: HONK });
  await act(async () => app.mockInput.typeText("/pomodoro"));
  expect(await app.screen()).toContain("> /pomodoro <intention>");
  await act(async () => app.mockInput.typeText(" server"));
  expect(await app.screen()).not.toContain("<intention>");
});

test("the input is under the chat, as wide as it, and the sidebar runs the full height", async () => {
  const app = await renderApp();
  const rows = (await app.screen()).split("\n");
  const chatTop = rows.find((row) => row.includes("─ chat ─"))!;
  const inputRow = rows.findIndex((row) => row.includes("> Write to remex"));
  // The input box ends where the chat box ends, and the sidebar's border goes on beside it.
  expect(rows[inputRow - 1]!.indexOf("╮")).toBe(chatTop.indexOf("╮"));
  expect(rows[inputRow]!.slice(chatTop.indexOf("╮") + 1)).toMatch(/^│\s+│\s*$/);
});

test("Ctrl+J and Alt+Enter start a new line, the box grows, and Enter sends the whole text", async () => {
  const app = await renderApp();
  await act(async () => {
    await app.mockInput.typeText("first");
    app.mockInput.pressKey("j", { ctrl: true });
    await app.mockInput.typeText("second");
    app.mockInput.pressEnter({ meta: true });
    await app.mockInput.typeText("third");
  });
  expect(await app.screen()).toMatch(/> first[^]*\n[^\n]*second[^]*\n[^\n]*third/);
  await act(async () => app.mockInput.pressEnter());
  expect(app.remex.snapshot().lines[0]).toEqual({ kind: "you", text: "first\nsecond\nthird" });
  expect(await app.screen()).toContain("> Write to remex");
});

test("a long line wraps in the input instead of scrolling", async () => {
  const app = await renderApp();
  const long = "word ".repeat(30).trim();
  await act(async () => app.mockInput.typeText(long));
  const screen = await app.screen();
  expect(screen).toMatch(/> word word/);
  // All 30 words show, over more than one row.
  expect(screen.match(/word/g)?.length).toBe(30);
});

test("a paste with \\r line breaks gives real line breaks", async () => {
  const app = await renderApp();
  await act(async () => {
    await app.mockInput.pasteBracketedText("one\r\ntwo\rthree");
    app.mockInput.pressEnter();
  });
  expect(app.remex.snapshot().lines[0]).toEqual({ kind: "you", text: "one\ntwo\nthree" });
});

test("after a click in the chat, typed keys still go to the input", async () => {
  const app = await renderApp();
  await app.type("hello coach");
  const rows = (await app.screen()).split("\n");
  const chatRow = rows.findIndex((row) => row.includes("hello coach"));
  await act(async () => app.mockMouse.click(10, chatRow));
  await app.type("still here");
  expect(app.remex.snapshot().lines).toContainEqual({ kind: "you", text: "still here" });
});

test("the placeholder fits on one line in an 80 column terminal", async () => {
  const app = await renderApp({ size: { width: 80, height: 24 } });
  expect(await app.screen()).toContain("> Write to remex, or /pomodoro, /close, /quit");
});

/** The text in the input box, from the screen: the rows after "> ", up to the box's border. */
async function inputText(app: Awaited<ReturnType<typeof renderApp>>): Promise<string> {
  const rows = (await app.screen()).split("\n");
  // At the start of a row: the sidebar marks the current project with "> " too.
  const first = rows.findIndex((row) => row.startsWith("│ > "));
  const out: string[] = [];
  for (let i = first; rows[i]!.startsWith("│"); i++) out.push(rows[i]!.slice(4).split("│")[0]!.trimEnd());
  return out.join("\n");
}

test("Up brings back the lines sent before, and Down goes back to what was being typed", async () => {
  const app = await renderApp();
  await app.type("first line");
  await app.type("/foo");
  await act(async () => {
    await app.mockInput.typeText("half");
    app.mockInput.pressArrow("up"); // to the start of "half"
    app.mockInput.pressArrow("up");
  });
  expect(await inputText(app)).toBe("/foo");
  await act(async () => app.mockInput.pressArrow("up"));
  expect(await inputText(app)).toBe("first line");
  await act(async () => app.mockInput.pressArrow("up"));
  expect(await inputText(app)).toBe("first line");

  // One Down for each step back, and then the text that was being typed.
  await act(async () => app.mockInput.pressArrow("down"));
  expect(await inputText(app)).toBe("/foo");
  await act(async () => app.mockInput.pressArrow("down"));
  expect(await inputText(app)).toBe("half");
});

test("a line brought back with Up has the cursor at its end", async () => {
  const app = await renderApp();
  await app.type("/pomodoro honk server");
  await act(async () => {
    app.mockInput.pressArrow("up");
    await app.mockInput.typeText(" login");
  });
  expect(await inputText(app)).toBe("/pomodoro honk server login");
});

test("after an edit of a line brought back, Up goes to its start before it moves on", async () => {
  const app = await renderApp();
  await app.type("older");
  await app.type("newer");
  await act(async () => {
    app.mockInput.pressArrow("up");
    await app.mockInput.typeText("!");
    app.mockInput.pressArrow("up");
  });
  expect(await inputText(app)).toBe("newer!");
  await act(async () => app.mockInput.pressArrow("up"));
  expect(await inputText(app)).toBe("older");
});

test("in a text of several lines, Up moves the cursor up before it goes to the history", async () => {
  const app = await renderApp();
  await app.type("sent before");
  await act(async () => {
    await app.mockInput.typeText("one");
    app.mockInput.pressKey("j", { ctrl: true });
    await app.mockInput.typeText("two");
    app.mockInput.pressArrow("up");
    await app.mockInput.typeText("!");
  });
  expect(await inputText(app)).toBe("one!\ntwo");
  await act(async () => {
    app.mockInput.pressArrow("up");
    app.mockInput.pressArrow("up");
  });
  expect(await inputText(app)).toBe("sent before");
});

test("a line brought back with Up is sent with Enter", async () => {
  const app = await renderApp();
  await app.type("again please");
  await act(async () => {
    app.mockInput.pressArrow("up");
    app.mockInput.pressEnter();
  });
  const yours = app.remex.snapshot().lines.filter((line) => line.kind === "you");
  expect(yours).toEqual([
    { kind: "you", text: "again please" },
    { kind: "you", text: "again please" },
  ]);
});

const TWO_PROJECTS: Startup = {
  kind: "ok",
  settings: DEFAULT_SETTINGS,
  projects: [
    { name: name("honk"), repo: { kind: "problem", note: "not a git clone" } },
    { name: name("hotline"), repo: { kind: "problem", note: "not a git clone" } },
  ],
};

/** The screen left of the sidebar, where the Tab list shows, with the input row left out. */
async function chatSide(app: Awaited<ReturnType<typeof renderApp>>): Promise<string> {
  const rows = (await app.screen()).split("\n").map((row) => row.slice(0, 70));
  return rows.filter((row) => !row.startsWith("│ > ")).join("\n");
}

/** Types `text`, then presses each of `keys`: "tab", "shift+tab", "up", "down", "escape" or "enter". */
async function typeAndPress(app: Awaited<ReturnType<typeof renderApp>>, text: string, ...keys: string[]) {
  await act(async () => {
    await app.mockInput.typeText(text);
    for (const key of keys) {
      if (key === "tab") app.mockInput.pressTab();
      else if (key === "shift+tab") app.mockInput.pressTab({ shift: true });
      else if (key === "up" || key === "down") app.mockInput.pressArrow(key);
      else if (key === "escape") app.mockInput.pressEscape();
      else if (key === "enter") app.mockInput.pressEnter();
    }
  });
}

test("Tab with one match puts it in at once, with a space, and shows no list", async () => {
  const app = await renderApp();
  await typeAndPress(app, "/pom", "tab");
  // The hint starts after the space: the cursor is after it.
  expect(await inputText(app)).toBe("/pomodoro <intention>");
  expect(await chatSide(app)).not.toContain("Start a focus block");
});

test("Tab with several matches puts the best in and lists them all, with each summary", async () => {
  const app = await renderApp();
  await typeAndPress(app, "/s", "tab");
  expect(await inputText(app)).toBe("/stop");
  const screen = await app.screen();
  expect(screen).toMatch(/│> \/stop\s+Stop the pomodoro or the break/);
  expect(screen).toMatch(/│ {2}\/close\s+Close the day with a summary/);
});

test("Tab, Shift+Tab, Up and Down move through the matches, and the input history waits", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await app.type("sent before");
  const shown = () => inputText(app);
  await typeAndPress(app, "/project ho", "tab");
  expect(await shown()).toBe("/project honk");
  await typeAndPress(app, "", "tab");
  expect(await shown()).toBe("/project hotline");
  await typeAndPress(app, "", "tab"); // round to the first again
  expect(await shown()).toBe("/project honk");
  await typeAndPress(app, "", "shift+tab");
  expect(await shown()).toBe("/project hotline");
  await typeAndPress(app, "", "up");
  expect(await shown()).toBe("/project honk");
  await typeAndPress(app, "", "down");
  expect(await shown()).toBe("/project hotline");
});

test("typing after a match goes on from it and closes the list", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await typeAndPress(app, "/project ho", "tab");
  await act(async () => app.mockInput.typeText("fix login"));
  expect(await inputText(app)).toBe("/project honk fix login");
  expect(await chatSide(app)).not.toContain("hotline");
});

test("Enter closes the list and keeps the match, without sending", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await typeAndPress(app, "/project ho", "tab", "tab", "enter");
  expect(await inputText(app)).toBe("/project hotline");
  expect(app.remex.snapshot().lines.filter((line) => line.kind === "you")).toEqual([]);
  expect(await chatSide(app)).not.toContain("honk");
});

test("Esc puts back what was typed", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await typeAndPress(app, "/project ho", "tab", "tab", "escape");
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(await inputText(app)).toBe("/project ho");
  expect(await chatSide(app)).not.toContain("hotline");
});

test("Tab in chat text does nothing", async () => {
  const app = await renderApp();
  await typeAndPress(app, "hello", "tab");
  expect(await inputText(app)).toBe("hello");
});

test("with the list open, Alt+Enter closes it and still starts a new line", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await typeAndPress(app, "/project ho", "tab");
  await act(async () => {
    app.mockInput.pressEnter({ meta: true });
    await app.mockInput.typeText("more");
  });
  expect(await inputText(app)).toBe("/project honk\nmore");
  expect(await chatSide(app)).not.toContain("hotline");
});

test("a paste with the list open closes it, and a later Tab keeps the paste", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  await typeAndPress(app, "/project ho", "tab");
  await act(async () => app.mockInput.pasteBracketedText("fix login"));
  await typeAndPress(app, "", "tab");
  expect(await inputText(app)).toBe("/project honk fix login");
});

test("the list lines up with the word, also on a second line", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  // An empty first line, then the command: the word's column is not its index in the text.
  await act(async () => {
    app.mockInput.pressKey("j", { ctrl: true });
    await app.mockInput.typeText("/project ho");
    app.mockInput.pressTab();
  });
  const rows = (await app.screen()).split("\n");
  const word = rows.find((row) => row.includes("│   /project honk"))!.indexOf("honk");
  // The list's row, not the sidebar's: the sidebar marks the current project with "> " too.
  const listRow = rows.find((row) => row.includes("> honk") && row.indexOf("> honk") < word)!;
  expect(listRow.indexOf("honk")).toBe(word);
});

test("a click on a project in the sidebar selects it, and the sidebar marks it with '>'", async () => {
  const app = await renderApp({ startup: TWO_PROJECTS });
  const rows = (await app.screen()).split("\n");
  expect(rows.some((row) => row.includes("│ > honk"))).toBe(true);
  // Its second line, not its name: the whole block is the target.
  const y = rows.findIndex((row) => row.includes("  hotline")) + 1;
  const x = rows[y]!.indexOf("not a git clone");
  await act(async () => app.mockMouse.click(x, y));
  const after = await app.screen();
  expect(after).toContain("│ > hotline");
  expect(after).toContain("│   honk");
  expect(after).toContain("current project: hotline");

  // A right click selects nothing.
  const honkY = rows.findIndex((row) => row.includes("│ > honk"));
  await act(async () => app.mockMouse.click(rows[honkY]!.indexOf("honk"), honkY, MouseButton.RIGHT));
  expect(await app.screen()).toContain("│ > hotline");
});
