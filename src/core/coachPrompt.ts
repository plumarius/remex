// The coach's system prompt: the text of src/coach-prompt.md, the folder the
// coach works in, and one line for the language, chosen in config.json.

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

/** `rules` is the text of src/coach-prompt.md. */
export function systemPrompt({ rules, locale, dir }: { rules: string; locale: Locale; dir: string }): string {
  return `${rules.trim()}\n\nYour working folder is ${dir}.\n\n${LANGUAGES[locale]}\n`;
}
