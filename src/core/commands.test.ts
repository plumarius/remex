import { expect, test } from "bun:test";
import { argsHint, completions, parseInput } from "./commands.ts";

const sources = { projects: ["honk", "hotline", "remex"] };
/** The labels of the matches for `line`, with the cursor at its end. */
const labels = (line: string) => completions(line, line.length, sources).map((match) => match.label);

test("a line without '/' is chat", () => {
  expect(parseInput("  hello  ")).toEqual({ kind: "chat", text: "hello" });
});

test("/pomodoro takes the rest of the line as the intention", () => {
  expect(parseInput("/pomodoro server  login ")).toEqual({
    kind: "command",
    command: { name: "pomodoro", intention: "server  login" },
  });
  // A word that is also a project name is part of the intention now.
  expect(parseInput("/pomodoro honk login")).toEqual({
    kind: "command",
    command: { name: "pomodoro", intention: "honk login" },
  });
});

test("/pomodoro without an intention leaves it to the Now", () => {
  expect(parseInput("/pomodoro")).toEqual({ kind: "command", command: { name: "pomodoro", intention: null } });
  expect(parseInput("/pomodoro  ")).toEqual({ kind: "command", command: { name: "pomodoro", intention: null } });
});

test("/project takes one project name", () => {
  expect(parseInput("/project remex")).toEqual({ kind: "command", command: { name: "project", project: "remex" } });
  expect(parseInput("/project")).toEqual({ kind: "error", message: "use: /project <project>" });
  expect(labels("/project h")).toEqual(["honk", "hotline"]);
});

test("commands without arguments take none", () => {
  expect(parseInput("/stop")).toEqual({ kind: "command", command: { name: "stop" } });
  expect(parseInput("/create")).toEqual({ kind: "command", command: { name: "create" } });
  expect(parseInput("/drop")).toEqual({ kind: "command", command: { name: "drop" } });
  expect(parseInput("/quit now")).toEqual({ kind: "error", message: "use: /quit" });
  expect(parseInput("/foo")).toEqual({ kind: "error", message: "unknown command '/foo'" });
});

test("the hint shows the part of a command still to type", () => {
  expect(argsHint("/pom")).toBe("odoro <intention>");
  expect(argsHint("/pomodoro")).toBe(" <intention>");
  expect(argsHint("/pomodoro ")).toBe("<intention>");
  expect(argsHint("/pomodoro s")).toBeNull();
  expect(argsHint("/project ")).toBe("<project>");
  expect(argsHint("/s")).toBe("top");
  expect(argsHint("/stop")).toBeNull();
  expect(argsHint("/")).toBeNull();
  expect(argsHint("/foo ")).toBeNull();
  expect(argsHint("hello")).toBeNull();
});

test("Tab completes a command name, prefix matches first, then fuzzy ones", () => {
  expect(labels("/po")).toEqual(["/pomodoro", "/project"]);
  expect(labels("/sp")).toEqual(["/stop"]);
  expect(labels("/s")).toEqual(["/stop", "/close"]);
  expect(labels("/QU")).toEqual(["/quit"]);
  expect(labels("/")).toEqual(["/close", "/create", "/drop", "/pomodoro", "/project", "/quit", "/stop", "/week"]);
  expect(labels("/xyz")).toEqual([]);
});

test("a completed command goes in with a space after it and the cursor after the space", () => {
  const [first] = completions("/pom", 4, sources);
  expect(first).toMatchObject({ line: "/pomodoro ", cursor: 10, label: "/pomodoro", highlights: [0, 1, 2, 3] });
  expect(first?.detail).toBe("Start a focus block on the current project");
  expect(completions("  /qu", 5, sources)[0]).toMatchObject({ line: "  /quit ", cursor: 8 });
});

test("Tab completes the project of /project from the config", () => {
  expect(labels("/project ho")).toEqual(["honk", "hotline"]);
  expect(labels("/project ")).toEqual(["honk", "hotline", "remex"]);
  expect(labels("/proj ho")).toEqual([]);
  expect(completions("/project ho", 11, sources)[0]).toMatchObject({ line: "/project honk ", cursor: 14, highlights: [0, 1] });
});

test("Tab completes the word at the cursor and keeps the text after it", () => {
  // The cursor is after "ho", in the middle of the line.
  expect(completions("/project ho x", 11, sources)[0]).toMatchObject({ line: "/project honk x", cursor: 13 });
  // The word goes on to the next space, as in zsh.
  expect(completions("/project hox", 10, sources).map((match) => match.label)).toEqual([]);
});

test("Tab completes nothing in chat, in the intention, or after a command without arguments", () => {
  expect(labels("hello ho")).toEqual([]);
  expect(labels("/pomodoro ho")).toEqual([]);
  expect(labels("/quit ho")).toEqual([]);
  expect(labels("/foo ho")).toEqual([]);
  expect(labels("say /po")).toEqual([]);
});
