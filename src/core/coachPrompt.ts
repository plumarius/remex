// The coach's system prompt: the text of src/coach-prompt.md, the folder the
// coach works in, and one line for the language, chosen by REMEX_LOCALE.

/** The languages the coach speaks. */
const LANGUAGES = {
  en: "Answer in English.",
  "es-AR":
    'Answer in Rioplatense Spanish, as people speak it in Buenos Aires: use "vos" and its verb forms ("vos tenés", "querés"), never "tú".',
} as const;

export type Locale = keyof typeof LANGUAGES;

/**
 * The locale in REMEX_LOCALE. Not set, or set to one remex does not know,
 * means "en"; the second also gives a problem to show.
 *
 *   parseLocale("es-AR") -> { locale: "es-AR", problem: null }
 *   parseLocale("fr")    -> { locale: "en", problem: "unknown REMEX_LOCALE 'fr': use 'en' or 'es-AR'. ..." }
 */
export function parseLocale(value: string | undefined): { locale: Locale; problem: string | null } {
  if (value === undefined || value === "") return { locale: "en", problem: null };
  if (Object.hasOwn(LANGUAGES, value)) return { locale: value as Locale, problem: null };
  const known = Object.keys(LANGUAGES).map((l) => `'${l}'`);
  return {
    locale: "en",
    problem: `unknown REMEX_LOCALE '${value}': use ${known.join(" or ")}. The coach answers in English.`,
  };
}

/** `rules` is the text of src/coach-prompt.md. */
export function systemPrompt({ rules, locale, dir }: { rules: string; locale: Locale; dir: string }): string {
  return `${rules.trim()}\n\nYour working folder is ${dir}.\n\n${LANGUAGES[locale]}\n`;
}
