import { expect, test } from "bun:test";
import { argsHint, completions, parseInput } from "./commands.ts";

const sources = { projects: ["honk", "hotline", "remex"] };
/** The labels of the matches for `line`, with the cursor at its end. */
const labels = (line: string) => completions(line, line.length, sources).map((match) => match.label);

test("a line without '/' is chat", () => {
  expect(parseInput("  hello  ")).toEqual({ kind: "chat", text: "hello" });
});

test("/pomodoro takes a project and the rest of the line as the intention", () => {
  expect(parseInput("/pomodoro honk server  login ")).toEqual({
    kind: "command",
    command: { name: "pomodoro", project: "honk", intention: "server  login" },
  });
});

test("/pomodoro without a project or an intention shows the right form", () => {
  const use = { kind: "error", message: "use: /pomodoro <project> <intention>" } as const;
  expect(parseInput("/pomodoro")).toEqual(use);
  expect(parseInput("/pomodoro honk")).toEqual(use);
});

test("/project takes one project name", () => {
  expect(parseInput("/project remex")).toEqual({ kind: "command", command: { name: "project", project: "remex" } });
  expect(parseInput("/project")).toEqual({ kind: "error", message: "use: /project <project>" });
  expect(labels("/project h")).toEqual(["honk", "hotline"]);
});

test("commands without arguments take none", () => {
  expect(parseInput("/stop")).toEqual({ kind: "command", command: { name: "stop" } });
  expect(parseInput("/quit now")).toEqual({ kind: "error", message: "use: /quit" });
  expect(parseInput("/foo")).toEqual({ kind: "error", message: "unknown command '/foo'" });
});

test("the hint shows the part of a command still to type", () => {
  expect(argsHint("/pom")).toBe("odoro <project> <intention>");
  expect(argsHint("/pomodoro")).toBe(" <project> <intention>");
  expect(argsHint("/pomodoro ")).toBe("<project> <intention>");
  expect(argsHint("/pomodoro hon")).toBe(" <intention>");
  expect(argsHint("/pomodoro honk ")).toBe("<intention>");
  expect(argsHint("/pomodoro honk s")).toBeNull();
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
  expect(labels("/")).toEqual(["/close", "/pomodoro", "/project", "/quit", "/stop"]);
  expect(labels("/xyz")).toEqual([]);
});

test("a completed command goes in with a space after it and the cursor after the space", () => {
  const [first] = completions("/pom", 4, sources);
  expect(first).toMatchObject({ line: "/pomodoro ", cursor: 10, label: "/pomodoro", highlights: [0, 1, 2, 3] });
  expect(first?.detail).toBe("Start a focus block on a project");
  expect(completions("  /qu", 5, sources)[0]).toMatchObject({ line: "  /quit ", cursor: 8 });
});

test("Tab completes the project of /pomodoro from the config", () => {
  expect(labels("/pomodoro ho")).toEqual(["honk", "hotline"]);
  expect(labels("/pomodoro ")).toEqual(["honk", "hotline", "remex"]);
  expect(labels("/pom ho")).toEqual([]);
  expect(completions("/pomodoro ho", 12, sources)[0]).toMatchObject({ line: "/pomodoro honk ", cursor: 15, highlights: [0, 1] });
});

test("Tab completes the word at the cursor and keeps the text after it", () => {
  // The cursor is after "ho", in the middle of the line.
  const line = "/pomodoro ho fix login";
  expect(completions(line, 12, sources)[0]).toMatchObject({ line: "/pomodoro honk fix login", cursor: 14 });
  // The word goes on to the next space, as in zsh.
  expect(completions("/pomodoro hox", 11, sources).map((match) => match.label)).toEqual([]);
});

test("Tab completes nothing in chat, in the intention, or after a command without arguments", () => {
  expect(labels("hello ho")).toEqual([]);
  expect(labels("/pomodoro honk fi")).toEqual([]);
  expect(labels("/quit ho")).toEqual([]);
  expect(labels("/foo ho")).toEqual([]);
  expect(labels("say /po")).toEqual([]);
});
