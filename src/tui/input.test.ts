import { expect, test } from "bun:test";
import { inputAction, pastedText } from "./input.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a paste keeps tabs and line breaks, with \\r made \\n", () => {
  expect(pastedText(bytes("a\r\nb\rc\nd\te"))).toBe("a\nb\nc\nd\te");
});

test("a paste loses escape sequences and control characters", () => {
  expect(pastedText(bytes("\x1b[31mred\x1b[0m and\x07 bell\x00"))).toBe("red and bell");
});

test("inputAction names what INPUT_KEYS does with a key", () => {
  expect(inputAction({ name: "return" })).toBe("submit");
  expect(inputAction({ name: "kpenter" })).toBe("submit");
  expect(inputAction({ name: "return", shift: true })).toBe("newline");
  expect(inputAction({ name: "return", meta: true })).toBe("newline");
  expect(inputAction({ name: "kpenter", meta: true })).toBe("newline");
  expect(inputAction({ name: "a" })).toBeNull();
});
