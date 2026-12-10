import { describe, expect, test } from "bun:test";
import { contrast } from "./color.ts";
import { DARK, LIGHT, pickTheme, type Role } from "./theme.ts";

// Every role but the backgrounds and the border is a text color.
const TEXT_ROLES = (Object.keys(DARK) as Role[]).filter((role) => !["bg", "panel", "border"].includes(role));

describe.each([
  ["dark", DARK],
  ["light", LIGHT],
])("the %s theme", (_name, colors) => {
  // WCAG AA asks 4.5:1 for normal text.
  test.each(TEXT_ROLES)("%s reads on both backgrounds", (role) => {
    expect(contrast(colors[role], colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors[role], colors.panel)).toBeGreaterThanOrEqual(4.5);
  });

  // WCAG AA asks 3:1 for the lines that mark out an area.
  test("the border shows on both backgrounds", () => {
    expect(contrast(colors.border, colors.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(colors.border, colors.panel)).toBeGreaterThanOrEqual(3);
  });
});

test("contrast follows WCAG: black on white is 21:1", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
  expect(contrast("#777777", "#777777")).toBe(1);
});

test("NO_COLOR turns colors and motion off, unless it is empty", () => {
  expect(pickTheme({ noColor: "1", mode: "dark" }).motion).toBe(false);
  expect(pickTheme({ noColor: "", mode: "dark" }).colors).toBe(DARK);
  expect(pickTheme({ noColor: undefined, mode: "light" }).colors).toBe(LIGHT);
  expect(pickTheme({ noColor: undefined, mode: null }).colors).toBe(DARK);
});
