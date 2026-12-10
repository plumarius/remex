import { expect, test } from "bun:test";
import type { ProjectName } from "./config.ts";
import { notificationFor } from "./notify.ts";

const honk = "honk" as ProjectName;

test("the two notifications", () => {
  expect(notificationFor({ kind: "work done", project: honk, intention: "server login" })).toEqual({
    title: "remex",
    body: 'Pomodoro done: honk, "server login"',
  });
  expect(notificationFor({ kind: "break done" })).toEqual({ title: "remex", body: "Break is over" });
});

test("the intention goes in without escape sequences, control characters or line breaks", () => {
  const intention = "server\x1b]52;c;aGk=\x07 login\x1b[31m\n\u202eagain\x07";
  expect(notificationFor({ kind: "work done", project: honk, intention }).body).toBe(
    'Pomodoro done: honk, "server login again"',
  );
});

test("a long intention is cut to fit a banner", () => {
  const { body } = notificationFor({ kind: "work done", project: honk, intention: "x".repeat(300) });
  expect([...body]).toHaveLength(200);
  expect(body.endsWith('..."')).toBe(true);
});

test("an intention that is empty once cleaned shows no empty quotes", () => {
  expect(notificationFor({ kind: "work done", project: honk, intention: "\x1b[31m" }).body).toBe("Pomodoro done: honk");
});

test("a long intention is cut by characters, so an emoji stays whole", () => {
  const { body } = notificationFor({ kind: "work done", project: honk, intention: `${"x".repeat(173)}${"\u{1F680}".repeat(20)}` });
  expect(body).not.toContain("\uFFFD");
  expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(body)).toBe(false);
});

test("line and paragraph separators become spaces", () => {
  expect(notificationFor({ kind: "work done", project: honk, intention: "server\u2028login\u2029now" }).body).toBe(
    'Pomodoro done: honk, "server login now"',
  );
});
