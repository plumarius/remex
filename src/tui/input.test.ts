import { expect, test } from "bun:test";
import { pastedText } from "./input.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a paste keeps tabs and line breaks, with \\r made \\n", () => {
  expect(pastedText(bytes("a\r\nb\rc\nd\te"))).toBe("a\nb\nc\nd\te");
});

test("a paste loses escape sequences and control characters", () => {
  expect(pastedText(bytes("\x1b[31mred\x1b[0m and\x07 bell\x00"))).toBe("red and bell");
});
