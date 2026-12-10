// Checks that each source file imports only from the layers its own layer may
// use. See "Layers" in AGENTS.md:
//
//   app  ->  tui  ->  core  ->  shared
//
// A file's layer comes from its folder: src/tui/, src/core/, src/shared/, and
// app for the rest of src/. A layer may import its own layer and any layer to
// its right: ALLOWED lists them.

import { expect, test } from "bun:test";
import { posix, resolve, sep } from "node:path";
import { Glob } from "bun";

type Layer = "app" | "tui" | "core" | "shared";

const ALLOWED: Record<Layer, Layer[]> = {
  app: ["app", "tui", "core", "shared"],
  tui: ["tui", "core", "shared"],
  core: ["core", "shared"],
  shared: ["shared"],
};

function layerOf(path: string): Layer {
  if (path.startsWith("src/tui/")) return "tui";
  if (path.startsWith("src/core/")) return "core";
  if (path.startsWith("src/shared/")) return "shared";
  return "app";
}

// Tests may import anything.
const isTest = (path: string) => /\.test\.tsx?$/.test(path);

// Each import or export with a "from", and each dynamic import().
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** Every import that crosses a layer the wrong way, in `files` ({ path: source }). */
function findBreaks(files: Record<string, string>): string[] {
  const breaks: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    if (isTest(file)) continue;
    const from = layerOf(file);
    for (const [, spec] of source.matchAll(IMPORT)) {
      if (!spec?.startsWith(".")) continue; // a package, such as react
      const target = posix.join(posix.dirname(file), spec);
      const to = layerOf(target);
      if (!ALLOWED[from].includes(to)) breaks.push(`${file} (${from}) imports ${target} (${to})`);
    }
  }
  return breaks.sort();
}

// Paths are relative to the repo root, wherever bun test runs from.
const ROOT = resolve(import.meta.dir, "..");

async function sourceFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for await (const file of new Glob("src/**/*.{ts,tsx}").scan(ROOT)) {
    // On Windows, scan gives "src\\tui\\App.tsx": the layers use "/".
    files[file.split(sep).join("/")] = await Bun.file(resolve(ROOT, file)).text();
  }
  return files;
}

test("no import crosses a layer the wrong way", async () => {
  expect(findBreaks(await sourceFiles())).toEqual([]);
});

test("the check finds a break", () => {
  expect(
    findBreaks({
      "src/shared/clock.ts": `import { App } from "../tui/App.tsx";`,
      "src/core/remex.ts": `import type { Theme } from "../tui/theme.ts";`,
      "src/tui/App.tsx": `import type { ChatLine } from "../core/remex.ts";`,
      "src/index.tsx": `import { App } from "./tui/App.tsx";`,
    }),
  ).toEqual([
    "src/core/remex.ts (core) imports src/tui/theme.ts (tui)",
    "src/shared/clock.ts (shared) imports src/tui/App.tsx (tui)",
  ]);
});
