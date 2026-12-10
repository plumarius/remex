import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { markdownStyles } from "./markdown.ts";
import { DARK } from "./theme.ts";

// OpenTUI's markdown grammar names the parts it styles, such as
// @markup.strong, in its highlight queries.
const ASSETS = join(dirname(Bun.resolveSync("@opentui/core", import.meta.dir)), "assets");

async function markupScopes(): Promise<string[]> {
  const scopes = new Set<string>();
  for (const grammar of ["markdown", "markdown_inline"]) {
    const query = await Bun.file(join(ASSETS, grammar, "highlights.scm")).text();
    for (const [, scope] of query.matchAll(/@(markup(?:\.[a-z0-9]+)*)/g)) scopes.add(scope!);
  }
  return [...scopes];
}

test("every markdown part OpenTUI styles has a style, but the link's brackets", async () => {
  const styles = markdownStyles(DARK);
  const missing = (await markupScopes()).filter((scope) => !(scope in styles));
  // The brackets of a link are hidden; they fall back to markup.link.
  expect(missing).toEqual(["markup.link.bracket.close"]);
});

test("each part has a style of its own besides its color", () => {
  const styles = markdownStyles(DARK);
  expect(styles["markup.strong"]).toMatchObject({ bold: true });
  expect(styles["markup.italic"]).toMatchObject({ italic: true });
  expect(styles["markup.heading"]).toMatchObject({ bold: true });
  expect(styles["markup.link.url"]).toMatchObject({ underline: true });
  expect(styles["markup.quote"]).toMatchObject({ italic: true });
});
