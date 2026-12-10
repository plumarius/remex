// How the coach's markdown looks. Each part of the markdown gets a color of the
// theme and a text style, after opencode's table in
// packages/theme/src/tui/syntax.ts. The colors are the theme's own, so the
// contrast that theme.test.ts checks holds here too. Each part also has a style
// of its own (bold, italic, underline), so color is never the only sign.

import type { StyleDefinitionInput } from "@opentui/core";
import type { Role } from "./theme.ts";

type Colors = Record<Role, StyleDefinitionInput["fg"]>;

/** The style of each markdown part, by the scope name OpenTUI's markdown asks for. */
export function markdownStyles(c: Colors): Record<string, StyleDefinitionInput> {
  const heading = { fg: c.coach, bold: true };
  return {
    default: { fg: c.text },
    // The marks that conceal hides, such as ** and #, when they show.
    conceal: { fg: c.muted },
    "markup.heading": heading,
    "markup.heading.1": { ...heading, underline: true },
    "markup.heading.2": heading,
    "markup.heading.3": heading,
    "markup.heading.4": heading,
    "markup.heading.5": heading,
    "markup.heading.6": heading,
    "markup.strong": { fg: c.text, bold: true },
    "markup.italic": { fg: c.text, italic: true },
    "markup.strikethrough": { fg: c.muted, strikethrough: true },
    "markup.raw": { fg: c.command },
    "markup.raw.block": { fg: c.command },
    "markup.link": { fg: c.you, underline: true },
    "markup.link.label": { fg: c.you, underline: true },
    "markup.link.url": { fg: c.you, underline: true },
    "markup.quote": { fg: c.muted, italic: true },
    "markup.list": { fg: c.muted },
    "markup.list.checked": { fg: c.good },
    "markup.list.unchecked": { fg: c.muted },
  };
}
