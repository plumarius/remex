import { expect, test } from "bun:test";
import { parseLocale, systemPrompt } from "./coachPrompt.ts";

test("REMEX_LOCALE picks the coach's language, English when not set", () => {
  expect(parseLocale(undefined)).toEqual({ locale: "en", problem: null });
  expect(parseLocale("")).toEqual({ locale: "en", problem: null });
  expect(parseLocale("es-AR")).toEqual({ locale: "es-AR", problem: null });
  expect(parseLocale("fr")).toEqual({
    locale: "en",
    problem: "unknown REMEX_LOCALE 'fr': use 'en' or 'es-AR'. The coach answers in English.",
  });
});

test("the system prompt is the rules, the folder, and the language line", () => {
  const prompt = systemPrompt({ rules: "Be a coach.\n", locale: "es-AR", dir: "/home/ada/.remex" });
  expect(prompt).toStartWith("Be a coach.\n\nYour working folder is /home/ada/.remex.\n\n");
  expect(prompt).toContain('use "vos"');
});
