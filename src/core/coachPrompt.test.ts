import { expect, test } from "bun:test";
import { isLocale, LOCALES, systemPrompt } from "./coachPrompt.ts";

test("en and es-AR are the coach's languages", () => {
  expect(LOCALES).toEqual(["en", "es-AR"]);
  expect(isLocale("es-AR")).toBe(true);
  expect(isLocale("fr")).toBe(false);
  expect(isLocale("toString")).toBe(false);
});

test("the system prompt is the rules, the folder, and the language line", () => {
  const prompt = systemPrompt({ rules: "Be a coach.\n", locale: "es-AR", dir: "/home/ada/.remex" });
  expect(prompt).toStartWith("Be a coach.\n\nYour working folder is /home/ada/.remex.\n\n");
  expect(prompt).toContain('use "vos"');
});
