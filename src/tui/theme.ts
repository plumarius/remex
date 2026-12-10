// The colors of the screen. remex paints its own background, so it knows the
// contrast of every text color: theme.test.ts checks each one against the
// WCAG AA level. With NO_COLOR set, remex uses the terminal's own colors.

import { type ColorInput, RGBA } from "@opentui/core";

/** What a color is for. Each role is one color in a theme. */
export type Role =
  | "bg" // the background of the whole screen
  | "panel" // the background of the sidebar and the input
  | "border" // lines only: titles use "muted"
  | "text"
  | "muted" // hints, labels and secondary facts
  | "you" // the user's lines and the prompt
  | "coach" // the coach's lines
  | "command" // the prompt while the line is a command
  | "error"
  | "warn" // late dates, stale data
  | "good"; // a running pomodoro, things that went well

export interface Theme {
  colors: Record<Role, ColorInput>;
  /** False with NO_COLOR: an animation could only change colors, so none runs. */
  motion: boolean;
}

/** Colors for a dark terminal, after Tokyo Night. */
export const DARK: Record<Role, string> = {
  bg: "#1a1b26",
  panel: "#1f2335",
  border: "#737aa2",
  text: "#c0caf5",
  muted: "#9aa5ce",
  you: "#7aa2f7",
  coach: "#bb9af7",
  command: "#7dcfff",
  error: "#f7768e",
  warn: "#e0af68",
  good: "#9ece6a",
};

/** Colors for a light terminal, after Tokyo Night Day. */
export const LIGHT: Record<Role, string> = {
  bg: "#e9e9ed",
  panel: "#e1e2e7",
  border: "#5c6390",
  text: "#2f4f9e",
  muted: "#4c5a8a",
  you: "#2456b8",
  coach: "#6a35b5",
  command: "#006a83",
  error: "#a8143a",
  warn: "#704c10",
  good: "#3a5419",
};

const fg = RGBA.defaultForeground();
const bg = RGBA.defaultBackground();
const PLAIN: Record<Role, ColorInput> = {
  bg,
  panel: bg,
  border: fg,
  text: fg,
  muted: fg,
  you: fg,
  coach: fg,
  command: fg,
  error: fg,
  warn: fg,
  good: fg,
};

/**
 * The theme for this terminal. `noColor` is the NO_COLOR variable: any value but
 * the empty string turns colors off (see no-color.org). `mode` is what the terminal
 * says its background is, or null when it does not say.
 */
export function pickTheme({ noColor, mode }: { noColor: string | undefined; mode: "dark" | "light" | null }): Theme {
  if (noColor) return { colors: PLAIN, motion: false };
  return { colors: mode === "light" ? LIGHT : DARK, motion: true };
}
