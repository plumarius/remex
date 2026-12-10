// The lines the user sent, oldest first, for Up and Down in the input. They are
// kept in REMEX_DIR/input-history.json, so they are still there after a restart.

import { join } from "node:path";
import { readJson, writeJson } from "./dataFiles.ts";

/** How many sent lines the history keeps. */
export const HISTORY_SIZE = 100;

/**
 * The history after the user sent `text`. Blank text is not kept, and neither
 * is the same text twice in a row. The oldest lines go past HISTORY_SIZE.
 * Returns the same array when nothing changes.
 */
export function remember(history: readonly string[], text: string): readonly string[] {
  if (text.trim() === "" || history.at(-1) === text) return history;
  return [...history, text].slice(-HISTORY_SIZE);
}

export class InputHistoryStore {
  readonly #file: string;

  /** `dir` is REMEX_DIR. */
  constructor(dir: string) {
    this.#file = join(dir, "input-history.json");
  }

  /** The saved lines, oldest first. No file, or a file of another shape, such as from a hand edit, reads as none. */
  async read(): Promise<string[]> {
    const saved = await readJson(this.#file);
    if (!Array.isArray(saved) || !saved.every((line) => typeof line === "string")) return [];
    return saved.slice(-HISTORY_SIZE);
  }

  async save(history: readonly string[]): Promise<void> {
    await writeJson(this.#file, history);
  }
}
