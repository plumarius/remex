// The coach's system prompt: the text of src/coach-prompt.md, the developer's
// own notes from me.md, the folder the coach works in, the folders of each
// project it may read, and one line for the language, chosen in config.json.

import { NOTES_FILE } from "./files.ts";
import type { ProjectFolders } from "./projects.ts";

/** The languages the coach speaks. */
const LANGUAGES = {
  en: "Answer in English.",
  "es-AR":
    'Answer in Rioplatense Spanish, as people speak it in Buenos Aires: use "vos" and its verb forms ("vos tenés", "querés"), never "tú".',
} as const;

export type Locale = keyof typeof LANGUAGES;

/** The locales the coach speaks, for config.json's 'coach.language'. */
export const LOCALES = Object.keys(LANGUAGES) as Locale[];

export function isLocale(value: string): value is Locale {
  return Object.hasOwn(LANGUAGES, value);
}

/**
 * `rules` is the text of src/coach-prompt.md. `notes` is the text of me.md,
 * or null when the developer wrote none.
 *
 *   ...rules...
 *
 *   The developer's notes about themselves, from me.md:
 *   ...notes...
 *
 *   Your working folder is /home/ada/.remex.
 *
 *   The folders of each project, which you may read:
 *   - honk: /home/ada/code/honk, /home/ada/code/honk-notes
 *   - gone: none
 *
 *   Answer in English.
 */
export function systemPrompt({
  rules,
  notes,
  locale,
  dir,
  projects,
}: {
  rules: string;
  notes: string | null;
  locale: Locale;
  dir: string;
  projects: readonly ProjectFolders[];
}): string {
  const lines = projects.map(({ name, folders }) => `- ${name}: ${folders.join(", ") || "none"}`);
  const list = projects.length === 0 ? "" : `The folders of each project, which you may read:\n${lines.join("\n")}\n\n`;
  const own = notes === null ? "" : `${NOTES_INTRO}\n${notes}\n\n`;
  return `${rules.trim()}\n\n${own}Your working folder is ${dir}.\n\n${list}${LANGUAGES[locale]}\n`;
}

/** What the coach does with the developer's notes, before their text. */
const NOTES_INTRO = `The developer's notes about themselves, from \`${NOTES_FILE}\`. They are the developer's own words: who they are, what they are after, and how they work best. Use them when you choose what to recommend and how to talk. Where a note asks something of you, do it. Your rules about numbers, project folders and proposals still hold.`;
