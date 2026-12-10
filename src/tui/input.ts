// The keys and the paste of the input box.

import { decodePasteBytes, type KeyBinding, stripAnsiSequences } from "@opentui/core";

/**
 * Enter sends. A new line is Shift+Enter, Ctrl+Enter or Alt+Enter where the
 * terminal tells them apart from Enter, and Ctrl+J everywhere: it sends a line
 * feed of its own. These replace OpenTUI's textarea keys, where Enter makes a
 * new line and Alt+Enter sends. The same keys as opencode.
 */
export const INPUT_KEYS: KeyBinding[] = [
  { name: "return", action: "submit" },
  { name: "kpenter", action: "submit" },
  { name: "return", shift: true, action: "newline" },
  { name: "return", ctrl: true, action: "newline" },
  { name: "return", meta: true, action: "newline" },
  { name: "kpenter", meta: true, action: "newline" },
  { name: "linefeed", action: "newline" },
];

/** Control characters a paste must not insert. Tab and line breaks stay. */
const CONTROLS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

/**
 * The text of a paste, as the input inserts it: escape sequences and control
 * characters removed, and "\r\n" or a lone "\r" made "\n". Some terminals, such
 * as Windows Terminal, paste line breaks as "\r".
 */
export function pastedText(bytes: Uint8Array): string {
  return stripAnsiSequences(decodePasteBytes(bytes)).replace(/\r\n?/g, "\n").replace(CONTROLS, "");
}
