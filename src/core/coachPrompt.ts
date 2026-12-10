// The coach's system prompt: the text of src/coach-prompt.md, the folder the
// coach works in, the folders of each project it may read, and one line for
// the language, chosen in config.json.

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
 * `rules` is the text of src/coach-prompt.md.
 *
 *   ...rules...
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
  locale,
  dir,
  projects,
}: {
  rules: string;
  locale: Locale;
  dir: string;
  projects: readonly ProjectFolders[];
}): string {
  const folders = projects.map(({ name, folders }) => `- ${name}: ${folders.join(", ") || "none"}`);
  const list = folders.length === 0 ? "" : `The folders of each project, which you may read:\n${folders.join("\n")}\n\n`;
  return `${rules.trim()}\n\nYour working folder is ${dir}.\n\n${list}${LANGUAGES[locale]}\n`;
}
