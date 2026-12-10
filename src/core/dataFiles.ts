// Reading and writing remex's own data files in REMEX_DIR: JSON files that
// remex rewrites whole, and JSON Lines files that it only appends to.

import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** The text of `file`, or null when there is no such file. */
export async function readIfThere(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * The value in a JSON file of remex's own, or null when there is none. Only a
 * hand edit can break such a file (writes go through a rename), and null keeps
 * remex working: it loses that one file's state.
 */
export async function readJson(file: string): Promise<unknown> {
  const text = await readIfThere(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Writes `value` as JSON, with writeText. */
export async function writeJson(file: string, value: unknown): Promise<void> {
  await writeText(file, jsonText(value));
}

/** The text of a JSON file of remex's own that holds `value`. */
export function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Writes a new file, then renames it: a quit halfway never leaves half a file. */
export async function writeText(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.next`, text);
  await rename(`${file}.next`, file);
}

/** The names of the files in `dir`, or none when there is no such folder, or a file in its place. */
export async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
}

/** Removes `file`, if it is there. */
export async function removeFile(file: string): Promise<void> {
  await rm(file, { force: true });
}

/**
 * The values in a JSON Lines file, one per line. A quit during a write can
 * leave half a line at the end: a line that does not parse is skipped, so one
 * bad line does not hide the rest.
 */
export async function readLines(file: string): Promise<unknown[]> {
  const text = await readIfThere(file);
  return (text ?? "").split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/** Adds `values` to a JSON Lines file, one per line. */
export async function appendLines(file: string, values: readonly unknown[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, values.map((value) => `${JSON.stringify(value)}\n`).join(""));
}
