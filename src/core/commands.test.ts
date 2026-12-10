import { expect, test } from "bun:test";
import { argsHint, parseInput } from "./commands.ts";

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
