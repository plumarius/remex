import { expect, test } from "bun:test";
import type { TurnResult } from "./coach.ts";
import type { Message } from "./coachMessages.ts";
import type { ProjectName } from "./config.ts";
import type { DayStatus } from "./files.ts";
import type { Startup } from "./projects.ts";
import type { RepoSlug } from "./repo.ts";
import { Remex } from "./remex.ts";
import { testHost } from "./testHost.ts";

const ONE_PROJECT: Startup = {
  kind: "ok",
  model: "sonnet",
  projects: [{ name: "honk" as ProjectName, repo: { kind: "github", repo: "me/honk" as RepoSlug } }],
};
const OPEN: Record<string, DayStatus> = { "2026-12-09": "open" };

/** A remex started at `now`, with the day `statuses` on disk. */
async function startAt(now: Date, statuses: Record<string, DayStatus> = {}, startup = ONE_PROJECT) {
  const host = testHost();
  host.now = now;
  host.statuses = statuses;
  const remex = await Remex.start(host, startup);
  const kinds = () => host.messages.map((message) => message.kind);
  return { host, remex, kinds };
}

test("the first start of a day opens the day", async () => {
  const { remex, kinds } = await startAt(new Date(2026, 11, 9, 9, 0));
  await remex.open();
  expect(kinds()).toEqual(["opening"]);
});

test("a later start on the same day gets a welcome back", async () => {
  const { remex, kinds } = await startAt(new Date(2026, 11, 9, 15, 0), OPEN);
  await remex.open();
  expect(kinds()).toEqual(["welcome back"]);
});

test("before 4:00 it is still the day before: a welcome back", async () => {
  const { remex, kinds } = await startAt(new Date(2026, 11, 10, 3, 0), OPEN);
  await remex.open();
  expect(kinds()).toEqual(["welcome back"]);
});

test("after 4:00 a new day starts: a new opening", async () => {
  const { remex, kinds } = await startAt(new Date(2026, 11, 10, 5, 0), OPEN);
  await remex.open();
  expect(kinds()).toEqual(["opening"]);
});

test("a successful opening marks the day open; a failed one leaves it new", async () => {
  const opened = await startAt(new Date(2026, 11, 9, 9, 0));
  await opened.remex.open();
  expect(opened.host.statuses).toEqual({ "2026-12-09": "open" });

  const host = testHost();
  host.coach.turn = async () => ({ ok: false, error: "no network" });
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.statuses).toEqual({});
});

test("a transcript that cannot be read shows an error, and the day still opens", async () => {
  const host = testHost();
  host.coach.transcript = async () => {
    throw new Error("permission denied");
  };
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(remex.snapshot().lines[0]).toEqual({ kind: "error", text: "cannot read today's conversation: permission denied" });
  expect(host.messages.map((message) => message.kind)).toEqual(["opening"]);
});

test("with no config or no projects, the coach does not open the day", async () => {
  const missing = await startAt(new Date(2026, 11, 9, 9, 0), {}, { kind: "missing", file: "/x/config.json" });
  await missing.remex.open();
  const none = await startAt(new Date(2026, 11, 9, 9, 0), {}, { kind: "ok", projects: [], model: "sonnet" });
  await none.remex.open();
  expect([...missing.kinds(), ...none.kinds()]).toEqual([]);
});

test("the opening carries the facts as they are after the first read", async () => {
  const host = testHost({ "me/honk": { ok: false, error: "no network" } });
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.messages[0]).toMatchObject({ kind: "opening", facts: "honk | cannot read GitHub" });
});

test("the opening shows as a coach line, with no line from the user", async () => {
  const { remex } = await startAt(new Date(2026, 11, 9, 9, 0));
  await remex.open();
  expect(remex.snapshot().lines).toEqual([{ kind: "coach", text: "(opening)" }]);
});

test("a line typed while the facts are read waits for the opening", async () => {
  const host = testHost();
  let readDone: () => void = () => {};
  host.readFacts = () => new Promise((resolve) => (readDone = () => resolve({ ok: false, error: "slow" })));
  const remex = await Remex.start(host, ONE_PROJECT);
  const opening = remex.open();
  remex.submit("hi");
  readDone();
  await opening;
  await Bun.sleep(0);
  expect(host.messages.map((message) => message.kind)).toEqual(["opening", "you"]);
});

test("an opening that failed runs again before the next typed line", async () => {
  const host = testHost();
  const answers: TurnResult[] = [{ ok: false, error: "no network" }, { ok: true, text: "Morning." }, { ok: true, text: "ok" }, { ok: true, text: "ok" }];
  const kinds: Message["kind"][] = [];
  host.coach.turn = async ({ message }) => {
    kinds.push(message.kind);
    return answers.shift()!;
  };
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  remex.submit("hi");
  await Bun.sleep(0);
  remex.submit("again");
  await Bun.sleep(0);
  expect(kinds).toEqual(["opening", "opening", "you", "you"]);
});

test("a new day that starts while remex runs gets its opening before the next line", async () => {
  const { host, remex, kinds } = await startAt(new Date(2026, 11, 9, 23, 0));
  await remex.open();
  host.now = new Date(2026, 11, 10, 8, 0);
  remex.submit("good morning");
  await Bun.sleep(0);
  expect(kinds()).toEqual(["opening", "opening", "you"]);
});

test("the opening says whether the first project has its destination file", async () => {
  const without = await startAt(new Date(2026, 11, 9, 9, 0));
  await without.remex.open();
  const withFile = await startAt(new Date(2026, 11, 9, 9, 0));
  withFile.host.files.add("projects/honk.md");
  await withFile.remex.open();
  const destinations = [without, withFile].map(({ host }) => {
    const [message] = host.messages;
    return message?.kind === "opening" ? message.destination : null;
  });
  expect(destinations).toEqual([
    { project: "honk" as ProjectName, exists: false },
    { project: "honk" as ProjectName, exists: true },
  ]);
});
