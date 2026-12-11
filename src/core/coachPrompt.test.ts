import { expect, test } from "bun:test";
import { isLocale, LOCALES, systemPrompt } from "./coachPrompt.ts";
import type { ProjectName } from "./config.ts";

test("en and es-AR are the coach's languages", () => {
  expect(LOCALES).toEqual(["en", "es-AR"]);
  expect(isLocale("es-AR")).toBe(true);
  expect(isLocale("fr")).toBe(false);
  expect(isLocale("toString")).toBe(false);
});

test("the system prompt is the rules, the folder, and the language line", () => {
  const prompt = systemPrompt({ rules: "Be a coach.\n", notes: null, locale: "es-AR", dir: "/home/ada/.remex", projects: [] });
  expect(prompt).toStartWith("Be a coach.\n\nYour working folder is /home/ada/.remex.\n\nAnswer in Rioplatense");
  expect(prompt).toContain('use "vos"');
});

test("the system prompt lists the folders of each project", () => {
  const projects = [
    { name: "honk" as ProjectName, folders: ["/home/ada/code/honk", "/home/ada/notes"] },
    { name: "gone" as ProjectName, folders: [] },
  ];
  const prompt = systemPrompt({ rules: "Be a coach.", notes: null, locale: "en", dir: "/home/ada/.remex", projects });
  expect(prompt).toContain(
    "The folders of each project, which you may read:\n- honk: /home/ada/code/honk, /home/ada/notes\n- gone: none\n\nAnswer in English.",
  );
});

test("the developer's notes come after the rules, as their own words", () => {
  const prompt = systemPrompt({ rules: "Be a coach.", notes: "One thing at a time.", locale: "en", dir: "/home/ada/.remex", projects: [] });
  expect(prompt).toStartWith("Be a coach.\n\nThe developer's notes about themselves, from `me.md`.");
  expect(prompt).toContain("still hold.\nOne thing at a time.\n\nYour working folder is /home/ada/.remex.");
});
