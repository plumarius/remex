// Text that leaves remex outside of what OpenTUI draws, such as a desktop
// notification. OpenTUI cleans only the text it draws itself. After honk's
// src/safeText.ts.

/** The longest body of an escape sequence: a sequence with no end within it keeps its body. */
const MAX_SEQUENCE = 512;

/** CSI: ESC [ or U+009B, parameter bytes, intermediate bytes, one final byte. */
const CSI = String.raw`(?:\x1b\[|\x9b)[\x30-\x3f]{0,${MAX_SEQUENCE}}[\x20-\x2f]{0,${MAX_SEQUENCE}}[\x40-\x7e]`;
/** OSC: ESC ] or U+009D, up to BEL, ESC \ or U+009C. */
const OSC = String.raw`(?:\x1b\]|\x9d)[^]{0,${MAX_SEQUENCE}}?(?:\x07|\x1b\\|\x9c)`;
/** DCS, SOS, PM and APC: ESC P, X, ^ or _, or U+0090, U+0098, U+009E or U+009F, up to ESC \ or U+009C. */
const STRING = String.raw`(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^]{0,${MAX_SEQUENCE}}?(?:\x1b\\|\x9c)`;
/** Any other ESC, then intermediate bytes and one final byte, such as ESC c (a reset). */
const ESCAPE = String.raw`\x1b(?![\[\]PX^_])[\x20-\x2f]{0,${MAX_SEQUENCE}}[\x30-\x7e]`;
const SEQUENCES = new RegExp([CSI, OSC, STRING, ESCAPE].join("|"), "g");

/**
 * Control characters, C0 and C1, and bidi controls. ESC starts a terminal
 * sequence, such as a clipboard write; U+202E (RIGHT-TO-LEFT OVERRIDE) turns
 * the text after it around.
 */
const CONTROLS = /[\p{Cc}\p{Bidi_Control}]/gu;

/**
 * `text` on one line, without terminal escape sequences, control characters
 * and bidi controls. A line break becomes a space, so words stay apart:
 *
 *   safeLine("server\x1b]52;c;aGk=\x07 login") -> "server login"
 *   safeLine("one\ntwo")                        -> "one two"
 */
export function safeLine(text: string): string {
  return text
    .replace(SEQUENCES, "")
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(CONTROLS, "");
}
