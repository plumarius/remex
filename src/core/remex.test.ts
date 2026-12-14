import { expect, test } from "bun:test";
import type { TranscriptEntry, TurnResult } from "./coach.ts";
import type { Message } from "./coachMessages.ts";
import { DEFAULT_SETTINGS, type ProjectName } from "./config.ts";
import type { Read } from "./attention.ts";
import type { DayWorkResult } from "./github.ts";
import type { DayStatus } from "./files.ts";
import type { FactsResult, MilestoneIssues } from "./facts.ts";
import type { PomodoroEntry } from "./pomodoro.ts";
import type { Startup } from "./projects.ts";
import type { RepoSlug } from "./repo.ts";
import { Remex } from "./remex.ts";
import type { Day } from "../shared/day.ts";
import { QUIET, TEST_NOW, testHost } from "./testHost.ts";

const ONE_PROJECT: Startup = {
  kind: "ok",
  settings: DEFAULT_SETTINGS,
  projects: [{ name: "honk" as ProjectName, repo: { kind: "github", path: "/code/honk", repo: "me/honk" as RepoSlug } }],
};
const OPEN: Record<string, DayStatus> = { "2026-12-09": "open" };

/** The transcript of 2026-12-09, where the developer talked until 12:00: a later start is a return. */
const TALKED: TranscriptEntry[] = [
  { from: "coach", text: "Morning.", at: new Date(2026, 11, 9, 9, 0).toISOString(), greeting: true },
  { from: "you", text: "fix login", at: new Date(2026, 11, 9, 12, 0).toISOString() },
  { from: "coach", text: "Good.", at: new Date(2026, 11, 9, 12, 0).toISOString() },
];

/** A remex started at `now`, with the day `statuses` and `transcripts` on disk. */
async function startAt(
  now: Date,
  statuses: Record<string, DayStatus> = {},
  startup = ONE_PROJECT,
  transcripts: Record<string, TranscriptEntry[]> = {},
) {
  const host = testHost();
  host.now = now;
  host.statuses = { ...statuses };
  host.transcripts = transcripts;
  const remex = await Remex.start(host, startup);
  const kinds = () => host.messages.map((message) => message.kind);
  return { host, remex, kinds };
}

/** A remex started at `now` on the open day 2026-12-09, with `lines` as its transcript. */
const startOpenDay = (now: Date, lines: TranscriptEntry[] = TALKED) => startAt(now, OPEN, ONE_PROJECT, { "2026-12-09": lines });

test("the first start of a day opens the day", async () => {
  const { remex, kinds } = await startAt(new Date(2026, 11, 9, 9, 0));
  await remex.open();
  expect(kinds()).toEqual(["opening"]);
});

test("a later start on the same day gets a welcome back", async () => {
  const { remex, kinds } = await startOpenDay(new Date(2026, 11, 9, 15, 0));
  await remex.open();
  expect(kinds()).toEqual(["welcome back"]);
});

test("no welcome back while the coach's last greeting waits for an answer", async () => {
  const welcomeBack: TranscriptEntry = { from: "coach", text: "Welcome back.", at: new Date(2026, 11, 9, 13, 0).toISOString(), greeting: true };
  const { remex, kinds } = await startOpenDay(new Date(2026, 11, 9, 15, 0), [...TALKED, welcomeBack]);
  await remex.open();
  expect(kinds()).toEqual([]);
});

test("no welcome back on a restart within 5 minutes of the last line", async () => {
  const { remex, kinds } = await startOpenDay(new Date(2026, 11, 9, 12, 4));
  await remex.open();
  expect(kinds()).toEqual([]);
});

test("before 4:00 it is still the day before: a welcome back", async () => {
  const { remex, kinds } = await startOpenDay(new Date(2026, 11, 10, 3, 0));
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

test("on a day already open, a transcript that cannot be read shows the error and sends no welcome back", async () => {
  const host = testHost();
  host.now = new Date(2026, 11, 9, 15, 0);
  host.statuses = { ...OPEN };
  host.coach.transcript = async () => {
    throw new Error("permission denied");
  };
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(remex.snapshot().lines).toEqual([{ kind: "error", text: "cannot read today's conversation: permission denied" }]);
  expect(host.messages).toEqual([]);
});

test("with no config or no projects, the coach does not open the day", async () => {
  const missing = await startAt(new Date(2026, 11, 9, 9, 0), {}, { kind: "missing", file: "/x/config.json" });
  await missing.remex.open();
  const none = await startAt(new Date(2026, 11, 9, 9, 0), {}, { kind: "ok", projects: [], settings: DEFAULT_SETTINGS });
  await none.remex.open();
  expect([...missing.kinds(), ...none.kinds()]).toEqual([]);
});

test("the opening carries the facts as they are after the first read", async () => {
  const host = testHost({ "me/honk": { ok: false, error: "no network" } });
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.messages[0]).toMatchObject({ kind: "opening", facts: "current project: honk\nhonk | cannot read GitHub | no pomodoro in 90 days" });
});

test("a Now that has not moved for days reaches the coach in the facts", async () => {
  const host = testHost({ "me/honk": { ok: false, error: "no network" } });
  host.fileChanges["now.md"] = new Date(2026, 11, 1, 12, 0);
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.messages[0]).toMatchObject({ facts: "current project: honk\nnow.md: not changed in 8 days\nhonk | cannot read GitHub | no pomodoro in 90 days" });
});

test("a red main and open pull requests reach the coach; each refresh reads them again, and each fails on its own", async () => {
  const host = testHost({ "me/honk": { ok: false, error: "no network" } });
  host.attention["me/honk"] = {
    ci: { ok: true, value: { branch: "main", failed: [{ workflow: "ci", at: new Date(2026, 11, 9, 8, 30) }] } },
    pulls: { ok: true, value: { mine: [], others: 1, unread: 0 } },
  };
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.messages[0]?.facts).toBe(
    'current project: honk\nhonk | cannot read GitHub | no pomodoro in 90 days\n  main: "ci" failed today at 08:30\n  1 pull request by others is open',
  );

  // A read that throws becomes the line's error: the old value is not kept.
  // The other read still counts.
  host.readPulls = async () => {
    throw new Error("HTTP 502");
  };
  await remex.refreshFacts();
  remex.submit("hi");
  await Bun.sleep(0);
  expect(host.messages[1]?.facts).toBe(
    'current project: honk\nhonk | cannot read GitHub | no pomodoro in 90 days\n  main: "ci" failed today at 08:30\n  pull requests: could not read (HTTP 502)',
  );
});

test("work not committed or pushed reaches the coach, for a clone with no GitHub origin too; a local read that throws fails alone", async () => {
  const host = testHost({ "me/honk": { ok: false, error: "no network" } });
  host.attention["me/honk"] = { ...QUIET.github, pulls: { ok: true, value: { mine: [], others: 1, unread: 0 } } };
  host.local["/code/honk"] = {
    ok: true,
    value: [{ path: "../honk-csv", branch: "csv", uncommitted: true, unpushed: 2, newest: new Date(2026, 11, 8, 9, 0) }],
  };
  host.local["/code/solo"] = {
    ok: true,
    value: [{ path: "~/code/solo", branch: "main", uncommitted: false, unpushed: 1, newest: new Date(2026, 11, 9, 9, 0) }],
  };
  const remex = await Remex.start(host, {
    kind: "ok",
    settings: DEFAULT_SETTINGS,
    projects: [
      { name: "honk" as ProjectName, repo: { kind: "github", path: "/code/honk", repo: "me/honk" as RepoSlug } },
      { name: "solo" as ProjectName, repo: { kind: "local", path: "/code/solo" } },
    ],
  });
  await remex.open();
  expect(host.messages[0]?.facts).toBe(
    [
      "current project: honk",
      "honk | cannot read GitHub | no pomodoro in 90 days",
      "  1 pull request by others is open",
      "  ../honk-csv (csv): changes not committed | 2 commits not pushed | last change yesterday",
      "solo | no facts: no GitHub origin | no pomodoro in 90 days",
      "  ~/code/solo (main): 1 commit not pushed | last change today",
    ].join("\n"),
  );

  // The old value is not kept, and the GitHub lines stay.
  host.readLocalWork = async () => {
    throw new Error("git is gone");
  };
  await remex.refreshFacts();
  remex.submit("hi");
  await Bun.sleep(0);
  expect(host.messages[1]?.facts).toBe(
    [
      "current project: honk",
      "honk | cannot read GitHub | no pomodoro in 90 days",
      "  1 pull request by others is open",
      "  local changes: could not read",
      "solo | no facts: no GitHub origin | no pomodoro in 90 days",
      "  local changes: could not read",
    ].join("\n"),
  );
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

test("the opening says whether the current project has its destination file", async () => {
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

// The pomodoro. The clock is the test host's, so no test waits.

/** Lets the pomodoro writes, which run one after another, finish. */
const settle = () => new Promise((done) => setTimeout(done, 0));

/** The note and error lines, which say what the timer did. */
const timerLines = (remex: Remex) =>
  remex
    .snapshot()
    .lines.filter((line) => line.kind === "note" || line.kind === "error")
    .map((line) => line.text);

/** 10:00 plus `minutes`, on 2026-12-09. */
const at = (minutes: number) => new Date(2026, 11, 9, 10, minutes);

/** Ticks every 30 seconds up to `end`, as a computer that stays awake. */
function runTo(remex: Remex, host: { now: Date }, end: Date) {
  while (host.now < end) {
    host.now = new Date(Math.min(host.now.getTime() + 30_000, end.getTime()));
    remex.tick();
  }
}

test("a full pomodoro: the countdown, the break, then nothing, and the record", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", number: 1, project: "honk", intention: "server login" });

  runTo(remex, host, at(25));
  expect(host.notifications).toEqual([{ title: "remex", body: 'Pomodoro done: honk, "server login"' }]);
  expect(remex.snapshot().timer).toEqual({ kind: "break", end: at(30) });
  await settle();
  expect(remex.snapshot().pomodoros.entries).toEqual([
    { project: "honk" as ProjectName, intention: "server login", start: at(0).toISOString(), minutes: 25, cut: false },
  ]);

  runTo(remex, host, at(30));
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
  await settle();
  expect(host.running).toBeNull();
  expect(timerLines(remex)).toEqual([
    'pomodoro 1 on honk: "server login", until 10:25.',
    'pomodoro done: honk, "server login". Break until 10:30.',
    "break over.",
  ]);
  // A pomodoro never calls the model.
  expect(host.messages).toEqual([]);
});

test("/stop records a cut pomodoro with its real minutes, and the next one is number 2", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  host.now = at(12);
  remex.submit("/stop");
  await settle();
  expect(host.pomodoroEntries).toMatchObject([{ minutes: 12, cut: true }]);
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });

  remex.submit("/pomodoro tests");
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", number: 2 });
  expect(timerLines(remex)[1]).toBe("pomodoro 1 cut: 12m on honk.");
});

test("a second /pomodoro while one runs is an error and keeps the running one", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  host.now = at(3);
  remex.submit("/pomodoro something else");
  expect(remex.snapshot().timer).toMatchObject({ intention: "server login" });
  expect(timerLines(remex).at(-1)).toBe("pomodoro 1 on honk is still running: '/stop' ends it");
});

test("/pomodoro with no intention works on the Now's next step", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  host.fileTexts["now.md"] = "# Now\nhonk: hosted demo\n\n## Next step\nWrite the /login\nroute.\n";
  remex.submit("/pomodoro");
  await settle();
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", project: "honk", intention: "Write the /login route." });
});

test("/pomodoro with no intention and no next step says to give one", async () => {
  const { remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro");
  await settle();
  expect(timerLines(remex)).toEqual(["no next step in 'now.md': give an intention, such as '/pomodoro server login'"]);
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
});

test("/pomodoro with no intention refuses a Now on another project", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  host.fileTexts["now.md"] = "# Now\nfowl: Euler 1 to 10\n\n## Next step\nAdd the modulo operator.\n";
  remex.submit("/pomodoro");
  await settle();
  expect(timerLines(remex)).toEqual(["the Now is on fowl: '/project fowl' first, or give an intention"]);
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
});

test("a /pomodoro during a break ends the break", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro one");
  runTo(remex, host, at(26));
  await settle();
  remex.submit("/pomodoro two");
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", number: 2, intention: "two" });
});

test("quitting and starting again before the end continues the countdown", async () => {
  const first = await startAt(at(0), OPEN);
  first.remex.submit("/pomodoro server login");
  first.host.now = at(7);
  first.remex.quit();
  await settle();

  const host = testHost();
  host.statuses = { ...OPEN };
  host.running = first.host.running;
  host.now = at(9);
  const remex = await Remex.start(host, ONE_PROJECT);
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", number: 1, end: at(25) });
  expect(host.pomodoroEntries).toEqual([]);
});

test("starting again after the end records the pomodoro as cut, up to when remex stopped", async () => {
  const first = await startAt(at(0), OPEN);
  first.remex.submit("/pomodoro server login");
  first.host.now = at(7);
  first.remex.quit();
  await settle();

  const host = testHost();
  host.statuses = { ...OPEN };
  host.running = first.host.running;
  host.now = at(50);
  const remex = await Remex.start(host, ONE_PROJECT);
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
  expect(host.pomodoroEntries).toMatchObject([{ minutes: 7, cut: true }]);
  expect(remex.snapshot().pomodoros.entries).toHaveLength(1);
  expect(timerLines(remex)).toEqual(["the pomodoro was cut while remex was not running: 7m on honk."]);
  expect(host.running).toBeNull();
});

test("a running pomodoro saves the time once a minute, for a crash", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  host.now = new Date(at(0).getTime() + 30_000);
  remex.tick();
  await settle();
  expect(host.running?.seen).toEqual(at(0));
  host.now = at(1);
  remex.tick();
  await settle();
  expect(host.running?.seen).toEqual(at(1));
});

test("a pomodoro across 4:00 belongs to the day it started in, and the sidebar moves to the new day", async () => {
  const { host, remex } = await startAt(new Date(2026, 11, 10, 3, 50), OPEN);
  remex.submit("/pomodoro late");
  runTo(remex, host, new Date(2026, 11, 10, 4, 15));
  await settle();
  expect(host.pomodoroEntries).toMatchObject([{ intention: "late", minutes: 25 }]);
  expect(remex.snapshot().pomodoros).toEqual({ day: "2026-12-10" as Day, entries: [] });
  // For the coach, it counts on the day before.
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: expect.stringContaining("7 days: 25m | last pomodoro: yesterday") });
});

const honkPomodoro = (start: Date, minutes: number): PomodoroEntry => ({
  project: "honk" as ProjectName,
  intention: "work",
  start: start.toISOString(),
  minutes,
  cut: false,
});

test("each line to the coach carries the focus of the last 7 days, today's new pomodoros too", async () => {
  const host = testHost();
  host.now = new Date(2026, 11, 9, 9, 0);
  host.statuses = { ...OPEN };
  // 7 days ago does not count; 6 days ago does.
  host.pomodoroEntries = [honkPomodoro(new Date(2026, 11, 2, 10, 0), 50), honkPomodoro(new Date(2026, 11, 3, 10, 0), 40)];
  const remex = await Remex.start(host, ONE_PROJECT);
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: "current project: honk\nhonk | facts not read yet | 7 days: 40m | last pomodoro: 6 days ago" });

  remex.submit("/pomodoro login");
  runTo(remex, host, new Date(2026, 11, 9, 9, 30));
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: "current project: honk\nhonk | facts not read yet | 7 days: 1h 5m | last pomodoro: today" });
});

test("a pomodoro record that cannot be read says so to the coach, and the next line reads it again", async () => {
  const { host, remex } = await startAt(new Date(2026, 11, 9, 9, 0), OPEN);
  host.pomodoroEntries = [honkPomodoro(new Date(2026, 11, 8, 10, 0), 25)];
  const days = host.pomodoros.days;
  host.pomodoros.days = async () => {
    throw new Error("EACCES");
  };
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: "current project: honk\nhonk | facts not read yet | pomodoros: could not read" });
  remex.submit("still broken");
  await settle();
  // Shown once until a read works again.
  expect(timerLines(remex).filter((line) => line.startsWith("cannot read the pomodoros"))).toEqual([
    "cannot read the pomodoros of the last days: EACCES",
  ]);

  host.pomodoros.days = days;
  remex.submit("hi again");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: "current project: honk\nhonk | facts not read yet | 7 days: 25m | last pomodoro: yesterday" });
});

test("on a new day, a record that cannot be read shows one error for the opening and the line", async () => {
  const { host, remex } = await startAt(new Date(2026, 11, 9, 9, 0));
  host.pomodoros.days = async () => {
    throw new Error("EACCES");
  };
  remex.submit("hi");
  await settle();
  expect(host.messages.map((m) => m.kind)).toEqual(["opening", "you"]);
  expect(timerLines(remex).filter((line) => line.startsWith("cannot read the pomodoros"))).toHaveLength(1);
});

test("a line typed right after 4:00, before the next tick, gets the focus of the new day", async () => {
  const { host, remex } = await startAt(new Date(2026, 11, 10, 3, 59), OPEN);
  host.statuses["2026-12-10"] = "open";
  host.pomodoroEntries = [honkPomodoro(new Date(2026, 11, 9, 10, 0), 25)];
  host.now = new Date(2026, 11, 10, 4, 0, 1);
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: expect.stringContaining("last pomodoro: yesterday") });
});

test("a pomodoro older than 90 days is not looked at", async () => {
  const { host, remex } = await startAt(new Date(2026, 11, 9, 9, 0), OPEN);
  host.pomodoroEntries = [honkPomodoro(new Date(2026, 8, 10, 10, 0), 25)];
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: "current project: honk\nhonk | facts not read yet | no pomodoro in 90 days" });
});

test("after the computer slept past the end, the pomodoro counts up to the last tick, cut", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  runTo(remex, host, at(3));
  host.now = at(120);
  remex.tick();
  expect(host.notifications).toEqual([]);
  await settle();
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
  expect(host.pomodoroEntries).toMatchObject([{ minutes: 3, cut: true }]);
  expect(timerLines(remex).at(-1)).toBe("the pomodoro was cut while remex was not running: 3m on honk.");
});

test("a broken running.json does not hide the day's record", async () => {
  const host = testHost();
  host.statuses = { ...OPEN };
  host.pomodoros.running = async () => {
    throw new Error("EACCES");
  };
  host.pomodoroEntries = [
    { project: "honk" as ProjectName, intention: "x", start: TEST_NOW.toISOString(), minutes: 25, cut: false },
  ];
  const remex = await Remex.start(host, ONE_PROJECT);
  expect(remex.snapshot().pomodoros.entries).toHaveLength(1);
  expect(timerLines(remex)).toEqual(["cannot restore the running pomodoro: EACCES"]);
});

test("the end of the break sends the second notification; /stop and a restart send none", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  remex.submit("/pomodoro server login");
  runTo(remex, host, at(30));
  expect(host.notifications.map((n) => n.body)).toEqual(['Pomodoro done: honk, "server login"', "Break is over"]);

  remex.submit("/pomodoro two");
  runTo(remex, host, at(35));
  remex.submit("/stop");
  remex.tick();
  expect(host.notifications).toHaveLength(2);

  remex.submit("/pomodoro three");
  remex.quit();
  await settle();
  const restarted = testHost();
  restarted.statuses = { ...OPEN };
  restarted.running = host.running;
  restarted.now = at(80);
  const again = await Remex.start(restarted, ONE_PROJECT);
  again.tick();
  expect(restarted.notifications).toEqual([]);
});

test('with "notifications": false, no notification is sent', async () => {
  const quiet: Startup = { ...ONE_PROJECT, settings: { ...DEFAULT_SETTINGS, pomodoro: { ...DEFAULT_SETTINGS.pomodoro, notifications: false } } };
  const { host, remex } = await startAt(at(0), OPEN, quiet);
  remex.submit("/pomodoro server login");
  runTo(remex, host, at(30));
  expect(remex.snapshot().timer).toEqual({ kind: "idle" });
  expect(host.notifications).toEqual([]);
});

test("work and its break that end in one tick send one banner, the newest", async () => {
  const short: Startup = { ...ONE_PROJECT, settings: { ...DEFAULT_SETTINGS, pomodoro: { ...DEFAULT_SETTINGS.pomodoro, breakMinutes: 1 } } };
  const { host, remex } = await startAt(at(0), OPEN, short);
  remex.submit("/pomodoro server login");
  runTo(remex, host, new Date(at(24).getTime() + 50_000));
  host.now = new Date(at(26).getTime() + 30_000);
  remex.tick();
  expect(host.notifications.map((n) => n.body)).toEqual(["Break is over"]);
});

// /close.

/** A day with three pull requests merged, one of them for the milestone. */
const THREE_MERGED: DayWorkResult = {
  ok: true,
  work: { prs: [{ number: 7, inMilestone: true }, { number: 8, inMilestone: false }, { number: 9, inMilestone: false }], notListed: 0, issuesClosed: 1 },
};

test("/close reads the day's pomodoros, GitHub, plan and energy, and the coach closes the day", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  host.pomodoroEntries = [{ project: "honk" as ProjectName, intention: "login", start: at(0).toISOString(), minutes: 25, cut: false }];
  host.dayWork["me/honk"] = THREE_MERGED;
  host.fileTexts["days/2026-12-09.md"] = "# 2026-12-09\n\n## Plan\nFinish the login.\n\n## Energy\nGood, slept well.\n";
  host.now = new Date(2026, 11, 9, 18, 0);
  remex.submit("/close");
  await settle();
  await settle();

  const close = host.messages.at(-1);
  expect(close?.kind).toBe("close");
  if (close?.kind !== "close") return;
  expect(close.closed).toBe(false);
  expect(close.dayFacts).toContain("honk | focused 25m in 1 pomodoro | 3 pull requests merged: PR #7, PR #8, PR #9 | milestone not known");
  expect(close.dayFacts).toContain("The plan of the day:\nFinish the login.");
  expect(close.dayFacts).toContain("The energy of the day:\nGood, slept well.");
  // The whole remex day, from 04:00 to 04:00.
  expect(host.dayWorkCalls).toEqual([
    { repo: "me/honk", milestone: null, from: new Date(2026, 11, 9, 4, 0), to: new Date(2026, 11, 10, 4, 0) },
  ]);
  expect(remex.snapshot().lines.at(-1)).toEqual({ kind: "coach", text: "(close)" });
});

test("/week reads the pomodoros and GitHub of the last 7 days, and the coach shows them", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  const entry = (start: Date) => ({ project: "honk" as ProjectName, intention: "x", start: start.toISOString(), minutes: 25, cut: false });
  // 2026-12-03 is the first of the 7 days; 2026-12-02 is out.
  host.pomodoroEntries = [entry(new Date(2026, 11, 2, 10)), entry(new Date(2026, 11, 3, 10)), entry(new Date(2026, 11, 8, 10))];
  host.dayWork["me/honk"] = THREE_MERGED;
  remex.submit("/week");
  await settle();
  await settle();

  const week = host.messages.at(-1);
  expect(week).toMatchObject({ kind: "week", from: "2026-12-03" });
  if (week?.kind !== "week") return;
  expect(week.weekFacts).toStartWith("The 7 days from 2026-12-03 to 2026-12-09, today included.\nFocused in total: 50m in 2 pomodoros.");
  expect(week.weekFacts).toContain("3 pull requests merged: PR #7, PR #8, PR #9");
  expect(host.dayWorkCalls.at(-1)).toEqual({ repo: "me/honk", milestone: null, from: new Date(2026, 11, 3, 4, 0), to: new Date(2026, 11, 10, 4, 0) });
});

test("/close uses the current milestone of the facts", async () => {
  const host = testHost({
    "me/honk": {
      ok: true,
      // #5 is current: it has a due date, and #4 has none.
      facts: {
        openMilestones: [
          { number: 4, title: "Later", due: null, open: 9, closed: 0 },
          { number: 5, title: "Hosted honk", due: "2027-01-08" as Day, open: 3, closed: 1 },
        ],
        lastChange: null,
      },
    },
  });
  host.statuses = { ...OPEN };
  host.dayWork["me/honk"] = THREE_MERGED;
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.refreshFacts();
  remex.submit("/close");
  await settle();
  await settle();
  expect(host.dayWorkCalls[0]?.milestone).toBe(5);
  const close = host.messages.at(-1);
  expect(close?.kind === "close" && close.dayFacts).toContain('3 pull requests merged: 1 (PR #7) for milestone "Hosted honk", 2 (PR #8, PR #9) not');
});

test("a second /close on the same day says the record is saved", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  host.fileTexts["days/2026-12-09.md"] = "# 2026-12-09\n\n## Plan\nx\n\n## What happened\n25m focused.\n";
  remex.submit("/close");
  await settle();
  await settle();
  const close = host.messages.at(-1);
  expect(close?.kind === "close" && close.closed).toBe(true);
});

test("/close on a day not opened yet closes it without the opening, and marks it open", async () => {
  const { host, remex } = await startAt(at(0));
  remex.submit("/close");
  await settle();
  await settle();
  expect(host.messages.map((m) => m.kind)).toEqual(["close"]);
  expect(host.statuses).toEqual({ "2026-12-09": "open" });
});

test("/close with no projects is an error, and calls no model", async () => {
  const { host, remex } = await startAt(at(0), OPEN, { kind: "ok", settings: DEFAULT_SETTINGS, projects: [] });
  remex.submit("/close");
  await settle();
  expect(host.messages).toEqual([]);
  expect(timerLines(remex)).toEqual(["no projects in the config: there is no day to close"]);
});

test("/close waits for the coach turn before it, which may save the plan", async () => {
  const { host, remex } = await startAt(at(0), OPEN);
  const turn = host.coach.turn;
  host.coach.turn = async (input) => {
    await settle();
    host.fileTexts["days/2026-12-09.md"] = "# 2026-12-09\n\n## Plan\nThe login.\n";
    return turn(input);
  };
  remex.submit("The login.");
  remex.submit("/close");
  for (let i = 0; i < 5; i++) await settle();
  const close = host.messages.at(-1);
  expect(close?.kind === "close" && close.dayFacts).toContain("The plan of the day:\nThe login.");
});

test("a failed GitHub read at the close shows its error", async () => {
  const { remex } = await startAt(at(0), OPEN);
  remex.submit("/close");
  await settle();
  await settle();
  expect(timerLines(remex)).toContain("cannot read 2026-12-09 of honk from GitHub: no day work for 'me/honk'");
});

// A day left open (#10).

/** The opening that a start at 09:00 on 2026-12-10 sends, after `setup` filled the host. */
async function nextMorning(setup: (host: ReturnType<typeof testHost>) => void) {
  const host = testHost();
  host.now = new Date(2026, 11, 10, 9, 0);
  host.statuses = { ...OPEN };
  setup(host);
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  const opening = host.messages.find((m) => m.kind === "opening");
  return { host, leftOpen: opening?.kind === "opening" ? opening.leftOpen : undefined };
}

const POMODORO_YESTERDAY: PomodoroEntry = {
  project: "honk" as ProjectName,
  intention: "login",
  start: new Date(2026, 11, 9, 10, 0).toISOString(),
  minutes: 25,
  cut: false,
};

test("after a day with pomodoros and no /close, the next opening offers to close it, with its facts", async () => {
  const { host, leftOpen } = await nextMorning((h) => {
    h.pomodoroEntries = [POMODORO_YESTERDAY, { ...POMODORO_YESTERDAY, start: new Date(2026, 11, 9, 11, 0).toISOString() }];
  });
  expect(leftOpen?.day).toBe("2026-12-09" as Day);
  expect(leftOpen?.summary).toBe("2 pomodoros on honk");
  expect(leftOpen?.dayFacts).toContain("honk | focused 50m in 2 pomodoros");
  // The GitHub facts of that day, not of today.
  expect(host.dayWorkCalls[0]).toMatchObject({ from: new Date(2026, 11, 9, 4, 0), to: new Date(2026, 11, 10, 4, 0) });
  // Offered once: the day is marked.
  expect(host.statuses["2026-12-09"]).toBe("close offered");
});

test("a day with only a conversation counts as used", async () => {
  const { leftOpen } = await nextMorning((h) => {
    h.transcripts["2026-12-09"] = [{ from: "you", text: "hi", at: new Date(2026, 11, 9, 10, 0).toISOString() }];
  });
  expect(leftOpen?.summary).toBe("no pomodoros, a conversation with the coach");
});

test("a day offered once, by a no or a yes, is not offered again", async () => {
  const { leftOpen } = await nextMorning((h) => {
    h.pomodoroEntries = [POMODORO_YESTERDAY];
    h.statuses["2026-12-09"] = "close offered";
  });
  expect(leftOpen).toBeNull();
});

test("a closed day is not offered", async () => {
  const { leftOpen } = await nextMorning((h) => {
    h.pomodoroEntries = [POMODORO_YESTERDAY];
    h.fileTexts["days/2026-12-09.md"] = "# 2026-12-09\n\n## What happened\n25m focused.\n";
  });
  expect(leftOpen).toBeNull();
});

test("a day without remex is never mentioned", async () => {
  const { leftOpen } = await nextMorning(() => {});
  expect(leftOpen).toBeNull();
});

test("only the most recent day used is looked at: an older open day is not dug up", async () => {
  const { leftOpen } = await nextMorning((h) => {
    h.pomodoroEntries = [{ ...POMODORO_YESTERDAY, start: new Date(2026, 11, 7, 10, 0).toISOString() }, POMODORO_YESTERDAY];
    h.fileTexts["days/2026-12-09.md"] = "# 2026-12-09\n\n## What happened\n25m focused.\n";
  });
  expect(leftOpen).toBeNull();
});

test("an opening that failed does not mark the day as offered", async () => {
  const host = testHost();
  host.now = new Date(2026, 11, 10, 9, 0);
  host.pomodoroEntries = [POMODORO_YESTERDAY];
  host.coach.turn = async () => ({ ok: false, error: "no network" });
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.statuses["2026-12-09"]).toBeUndefined();
});

test("the facts of a day left open do not show a pomodoro that runs today", async () => {
  const host = testHost();
  host.now = new Date(2026, 11, 10, 9, 0);
  host.pomodoroEntries = [POMODORO_YESTERDAY];
  const remex = await Remex.start(host, ONE_PROJECT);
  remex.submit("/pomodoro today's work");
  await remex.open();
  const opening = host.messages.find((m) => m.kind === "opening");
  expect(opening?.kind === "opening" && opening.leftOpen?.dayFacts).not.toContain("running now");
});

test("a day whose transcript has only the coach's lines was only started", async () => {
  const { leftOpen } = await nextMorning((h) => {
    h.transcripts["2026-12-09"] = [{ from: "coach", text: "Morning.", at: new Date(2026, 11, 9, 10, 0).toISOString() }];
  });
  expect(leftOpen?.summary).toBe("no pomodoros, remex was only started");
});

test("each sent line is kept in the input history and saved, commands and mistakes too", async () => {
  const host = testHost();
  host.savedHistory = ["from yesterday"];
  const remex = await Remex.start(host, ONE_PROJECT);
  expect(remex.snapshot().history).toEqual(["from yesterday"]);

  remex.submit("hello");
  remex.submit("hello");
  remex.submit("/foo");
  remex.submit("   ");
  expect(remex.snapshot().history).toEqual(["from yesterday", "hello", "/foo"]);
  await settle();
  expect(host.savedHistory).toEqual(["from yesterday", "hello", "/foo"]);
});

test("an input history that cannot be read shows an error, and remex starts with none", async () => {
  const host = testHost();
  host.history.read = async () => {
    throw new Error("permission denied");
  };
  const remex = await Remex.start(host, ONE_PROJECT);
  expect(remex.snapshot().lines[0]).toEqual({ kind: "error", text: "cannot read the input history: permission denied" });
  expect(remex.snapshot().history).toEqual([]);
});

const TWO: Startup = {
  kind: "ok",
  settings: DEFAULT_SETTINGS,
  projects: [
    { name: "honk" as ProjectName, repo: { kind: "github", path: "/code/honk", repo: "me/honk" as RepoSlug } },
    { name: "remex" as ProjectName, repo: { kind: "github", path: "/code/remex", repo: "me/remex" as RepoSlug } },
  ],
};

/** A remex with two projects, started at 10:00 on an open day, with `saved` in current-project.json. */
async function startTwo(saved: string | null = null) {
  const host = testHost();
  host.now = at(0);
  host.statuses = { ...OPEN };
  host.savedCurrent = saved;
  const remex = await Remex.start(host, TWO);
  return { host, remex };
}

test("the current project starts as the saved one, or the first of the config", async () => {
  expect((await startTwo()).remex.snapshot().current).toBe("honk" as ProjectName);
  expect((await startTwo("remex")).remex.snapshot().current).toBe("remex" as ProjectName);
  expect((await startTwo("gone")).remex.snapshot().current).toBe("honk" as ProjectName);
});

test("a current project that cannot be read shows an error, and remex starts on the first project", async () => {
  const host = testHost();
  host.current.read = async () => {
    throw new Error("EACCES");
  };
  const remex = await Remex.start(host, TWO);
  expect(remex.snapshot().current).toBe("honk" as ProjectName);
  expect(timerLines(remex)).toContain("cannot read the current project: EACCES");
});

test("/project and a click select the current project, save it, and say so", async () => {
  const { host, remex } = await startTwo();
  remex.submit("/project remex");
  await settle();
  expect(remex.snapshot().current).toBe("remex" as ProjectName);
  expect(host.savedCurrent).toBe("remex");
  remex.selectProject("honk");
  remex.submit("/project web");
  expect(timerLines(remex)).toEqual([
    "current project: remex",
    "current project: honk",
    "unknown project 'web': use one of honk, remex",
  ]);
});

test("the current project cannot change while a pomodoro works, and can during its break", async () => {
  const { host, remex } = await startTwo();
  remex.submit("/pomodoro login");
  remex.selectProject("remex");
  expect(remex.snapshot().current).toBe("honk" as ProjectName);
  expect(timerLines(remex).at(-1)).toBe("pomodoro 1 on honk is still running: '/stop' ends it");
  runTo(remex, host, at(26));
  remex.selectProject("remex");
  expect(remex.snapshot().current).toBe("remex" as ProjectName);
});

test("/pomodoro works on the current project", async () => {
  const { remex } = await startTwo("remex");
  remex.submit("/pomodoro tests");
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", project: "remex", intention: "tests" });
  expect(timerLines(remex)).toEqual(['pomodoro 1 on remex: "tests", until 10:25.']);
});

test("with no projects, /pomodoro says why it cannot start", async () => {
  const host = testHost();
  const remex = await Remex.start(host, { kind: "ok", settings: DEFAULT_SETTINGS, projects: [] });
  remex.submit("/pomodoro tests");
  expect(timerLines(remex)).toEqual(["cannot start a pomodoro: the config has no projects"]);
});

test("an intention that starts with another project's name gets a note on how to switch", async () => {
  const { remex } = await startTwo("remex");
  remex.submit("/pomodoro honk login");
  expect(remex.snapshot().timer).toMatchObject({ kind: "work", project: "remex", intention: "honk login" });
  expect(timerLines(remex)).toEqual([
    'pomodoro 1 on remex: "honk login", until 10:25.',
    "this pomodoro is on remex: to work on honk, '/stop', then '/project honk'",
  ]);
  // The current project's own name is just a word of the intention.
  remex.submit("/stop");
  remex.submit("/pomodoro remex docs");
  expect(timerLines(remex).at(-1)).toBe('pomodoro 2 on remex: "remex docs", until 10:25.');
});

test("/project on the current project answers", async () => {
  const { remex } = await startTwo();
  remex.submit("/project honk");
  expect(timerLines(remex)).toEqual(["honk is already the current project"]);
});

test("a pomodoro that goes on after a restart makes its project the current one", async () => {
  const first = await startTwo("remex");
  first.remex.submit("/pomodoro tests");
  first.host.now = at(5);
  first.remex.quit();
  await settle();

  const host = testHost();
  host.statuses = { ...OPEN };
  host.running = first.host.running;
  // As with no current-project.json yet, such as right after an update.
  host.savedCurrent = null;
  host.now = at(9);
  const remex = await Remex.start(host, TWO);
  expect(remex.snapshot().current).toBe("remex" as ProjectName);
});

test("the coach hears the current project in every message", async () => {
  const { host, remex } = await startTwo("remex");
  remex.submit("hi");
  await settle();
  expect(host.messages.at(-1)).toMatchObject({ facts: expect.stringMatching(/^current project: remex\n/) });
});

test("the opening offers the destination of the current project, not of the first one", async () => {
  const { host, remex } = await startTwo("remex");
  host.statuses = {};
  await remex.open();
  const [message] = host.messages;
  expect(message).toMatchObject({ kind: "opening", destination: { project: "remex", exists: false } });
});

/** Facts whose current milestone is number 2, `title`. */
const withMilestone = (title: string): FactsResult => {
  const milestone = { number: 2, title, due: null, open: 1, closed: 0 };
  return { ok: true, facts: { openMilestones: [milestone], lastChange: null } };
};

/** A list of one open issue in the milestone `title`. */
const oneIssue = (title: string, issue: string): Read<MilestoneIssues> => ({
  ok: true,
  value: { title, oldest: [{ author: "inside", number: 7, title: issue, labels: [] }], total: 1 },
});

/** A remex with two projects whose milestones have one open issue each, on a new day. */
async function startWithIssues() {
  const host = testHost({ "me/honk": withMilestone("Hosted honk"), "me/remex": withMilestone("Next step") });
  host.now = at(0);
  host.issues = { "me/honk": oneIssue("Hosted honk", "Add a theme"), "me/remex": oneIssue("Next step", "List the issues") };
  const remex = await Remex.start(host, TWO);
  return { host, remex };
}

const newProjectOf = (message: Message | undefined): unknown => (message?.kind === "you" ? message.newProject : "not a typed line");

const issuesOf = (message: Message | undefined) => (message?.kind === "you" || message?.kind === "opening" ? message.issues : "not a message with issues");

test("the opening carries the open issues of the current project's milestone only", async () => {
  const { host, remex } = await startWithIssues();
  await remex.open();
  expect(host.issueCalls).toEqual([
    { repo: "me/honk", milestone: 2 },
    { repo: "me/remex", milestone: 2 },
  ]);
  expect(issuesOf(host.messages[0])).toBe('honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a theme"');
  // The facts block does not change: each project keeps its one line.
  expect(host.messages[0]?.facts).not.toContain("Add a theme");
  remex.submit("hi");
  await settle();
  expect(issuesOf(host.messages[1])).toBeNull();
});

test("after a switch, the next message carries the new project's list once", async () => {
  const { host, remex } = await startWithIssues();
  await remex.open();
  remex.selectProject("remex");
  remex.submit("first");
  await settle();
  remex.submit("second");
  await settle();
  expect(host.messages.map(issuesOf)).toEqual([
    'honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a theme"',
    'remex, milestone "Next step", open issues (1 of 1, oldest first):\n  #7 "List the issues"',
    null,
  ]);
  // The new current project is named once too: the coach knows honk from the opening.
  expect(host.messages.map(newProjectOf)).toEqual(["not a typed line", "remex", null]);
  // A switch back carries the list again: it may have changed since.
  remex.selectProject("honk");
  remex.submit("third");
  await settle();
  expect(issuesOf(host.messages[3])).toBe('honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a theme"');
  expect(newProjectOf(host.messages[3])).toBeNull();
});

test("a start on a day already open: the coach knows the current project from earlier today", async () => {
  const { host, remex } = await startOpenDay(new Date(2026, 11, 9, 15, 0));
  await remex.open();
  remex.submit("hi");
  await settle();
  expect(host.messages.map(newProjectOf)).toEqual(["not a typed line", null]);
});

test("a new day starts a new conversation: a project heard the day before is new again", async () => {
  const { host, remex } = await startWithIssues();
  await remex.open();
  remex.selectProject("remex");
  remex.submit("one");
  await settle();
  remex.selectProject("honk");
  remex.submit("two");
  await settle();
  host.now = new Date(2026, 11, 10, 9, 0);
  remex.submit("three");
  await settle();
  remex.selectProject("remex");
  remex.submit("four");
  await settle();
  expect(host.messages.map((m) => m.kind)).toEqual(["opening", "you", "you", "opening", "you", "you"]);
  // honk is the project of the new opening; remex was heard only the day before.
  expect(host.messages.map(newProjectOf).filter((p) => p !== "not a typed line")).toEqual(["remex", null, null, "remex"]);
});

test("a list that fails to read fails on its own; once a refresh reads it, the next message carries it", async () => {
  const { host, remex } = await startWithIssues();
  host.readMilestoneIssues = async () => {
    throw new Error("gh: Server Error (HTTP 502)");
  };
  await remex.open();
  expect(issuesOf(host.messages[0])).toBe("honk, open issues of the milestone: could not read (HTTP 502)");
  expect(host.messages[0]?.facts).toContain('honk | milestone #2 "Hosted honk"');
  remex.submit("hi");
  await settle();

  // A read that failed is not kept: the next refresh reads it again.
  host.readMilestoneIssues = async (repo) => host.issues[repo]!;
  await remex.refreshFacts();
  remex.submit("again");
  await settle();
  expect(host.messages.slice(1).map(issuesOf)).toEqual([null, 'honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a theme"']);
});

test("a refresh that changes the list sends it again with the next message", async () => {
  const { host, remex } = await startWithIssues();
  await remex.open();
  host.issues["me/honk"] = oneIssue("Hosted honk", "Add a dark theme");
  await remex.refreshFacts();
  remex.submit("hi");
  await settle();
  expect(issuesOf(host.messages[1])).toBe('honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a dark theme"');
});

test("two lines typed at once send the list once; a turn that fails sends it again", async () => {
  const { host, remex } = await startWithIssues();
  await remex.open();
  remex.selectProject("remex");
  const results: TurnResult[] = [{ ok: false, error: "no network" }, { ok: true, text: "ok" }, { ok: true, text: "ok" }];
  const sent: (string | null)[] = [];
  const named: unknown[] = [];
  host.coach.turn = async ({ message }) => {
    sent.push(issuesOf(message));
    named.push(newProjectOf(message));
    return results.shift()!;
  };
  remex.submit("one");
  remex.submit("two");
  await settle();
  remex.submit("three");
  await settle();
  const list = 'remex, milestone "Next step", open issues (1 of 1, oldest first):\n  #7 "List the issues"';
  expect(sent).toEqual([list, null, list]);
  expect(named).toEqual(["remex", null, "remex"]);
});

test("when the facts cannot be read, the list fails too: no older milestone stands in", async () => {
  const { host, remex } = await startWithIssues();
  await remex.refreshFacts();
  host.readFacts = async () => ({ ok: false, error: "gh: Bad Gateway (HTTP 502)" });
  host.issueCalls = [];
  host.statuses = {};
  await remex.open();
  expect(host.issueCalls).toEqual([]);
  expect(issuesOf(host.messages[0])).toBe("honk, open issues of the milestone: could not read (HTTP 502)");
});

test("a project with no milestone has no list; after a restart on a day already open, the first message carries it", async () => {
  const host = testHost({ "me/honk": { ok: true, facts: { openMilestones: [], lastChange: null } } });
  const remex = await Remex.start(host, ONE_PROJECT);
  await remex.open();
  expect(host.issueCalls).toEqual([]);
  expect(issuesOf(host.messages[0])).toBeNull();

  const again = await startWithIssues();
  again.host.statuses = { ...OPEN };
  again.host.transcripts = { "2026-12-09": TALKED };
  again.host.now = new Date(2026, 11, 9, 15, 0);
  const restarted = await Remex.start(again.host, TWO);
  await restarted.open();
  restarted.submit("hi");
  await settle();
  expect(again.host.messages.map((m) => m.kind)).toEqual(["welcome back", "you"]);
  expect(issuesOf(again.host.messages[1])).toBe('honk, milestone "Hosted honk", open issues (1 of 1, oldest first):\n  #7 "Add a theme"');
});

/** A proposal file of milestones with `titles`. */
const proposalOf = (...titles: string[]) => JSON.stringify({ items: titles.map((title) => ({ kind: "milestone", title, due: "2027-01-31" })) });

/** The text of each note and error line. */
const notes = (remex: Remex) => remex.snapshot().lines.filter((line) => line.kind === "note" || line.kind === "error").map((line) => line.text);


/** Lets the work started by a typed line end: the coach turn, and the proposal check after it. */
const idle = () => Bun.sleep(5);

/** A remex on an open day with honk as the current project, whose coach writes `file` as honk's proposal in its next turn. */
async function startWithCoachWriting() {
  const { host, remex } = await startTwo();
  const turn = host.coach.turn;
  const writes: { file: string | null } = { file: null };
  host.coach.turn = async (input) => {
    if (writes.file !== null) host.proposalFiles.honk = writes.file;
    writes.file = null;
    return turn(input);
  };
  return { host, remex, writes };
}

test("a proposal the coach writes shows in full at the end of its turn, once", async () => {
  const { remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("v0.2");
  remex.submit("let's plan v0.2");
  await idle();
  const shown = "Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/create to create it, /drop to drop it";
  expect(notes(remex)).toEqual([shown]);
  // As its own line, after the coach's answer.
  expect(remex.snapshot().lines.at(-1)).toEqual({ kind: "note", text: shown });
  remex.submit("thanks");
  await idle();
  expect(notes(remex)).toEqual([shown]);
});

test("a bad proposal is not shown: the next message tells the coach what is wrong, once", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = JSON.stringify({ items: [{ kind: "milestone" }] });
  remex.submit("write it");
  await idle();
  expect(notes(remex)).toEqual([]);
  remex.submit("did it work?");
  await idle();
  expect(host.news[1]).toEqual(["The proposal for honk has an error: item 1 has no title."]);
  remex.submit("and now?");
  await idle();
  expect(host.news[2]).toEqual([]);
});

test("/create creates what was shown, removes the file, reads the facts again, and the coach hears the numbers", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("v0.2", "v0.3");
  remex.submit("plan it");
  await idle();
  let reads = 0;
  host.readFacts = async () => {
    reads += 1;
    return withMilestone("v0.2");
  };
  remex.submit("/create");
  await idle();
  expect(host.created).toEqual([
    { repo: "me/honk", milestone: { kind: "milestone", title: "v0.2", description: "", due: "2027-01-31" as Day } },
    { repo: "me/honk", milestone: { kind: "milestone", title: "v0.3", description: "", due: "2027-01-31" as Day } },
  ] as never);
  expect(host.proposalFiles).toEqual({});
  expect(reads).toBe(1);
  expect(remex.snapshot().facts.get("honk" as ProjectName)).toMatchObject({ kind: "known", facts: { openMilestones: [{ title: "v0.2" }] } });
  expect(notes(remex).at(-1)).toBe('Created in me/honk: milestone #101 "v0.2" and milestone #102 "v0.3".');
  // /create never reaches the coach: only the next typed line does, with the news.
  expect(host.messages.length).toBe(1);
  remex.submit("done");
  await idle();
  expect(host.news[1]).toEqual(['The developer typed /create: remex created milestone #101 "v0.2" and milestone #102 "v0.3" in me/honk.']);
  remex.submit("/create");
  await idle();
  expect(notes(remex).at(-1)).toBe("No proposal for honk.");
});

test("/create creates nothing when the file changed after remex showed it, and shows the new one", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("v0.2");
  remex.submit("plan it");
  await idle();
  host.proposalFiles.honk = proposalOf("something else");
  remex.submit("/create");
  await idle();
  expect(host.created).toEqual([]);
  expect(notes(remex).slice(-2)).toEqual([
    "Nothing was created: it changed since remex showed it. Here it is now:",
    "Create in me/honk:\n  milestone  something else, due 2027-01-31\n/create to create it, /drop to drop it",
  ]);
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["something else"]);
});

test("a /create that fails stops there: what was created leaves the file, and the next /create tries the rest", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("a", "b", "c");
  remex.submit("plan it");
  await idle();
  host.createFails.add("b");
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["a"]);
  expect(notes(remex).slice(-3)).toEqual([
    'Created in me/honk: milestone #101 "a".',
    'cannot create milestone "b" in me/honk: gh: Validation Failed (HTTP 422)',
    "The proposal keeps the 2 items not created: /create tries again, /drop drops them.",
  ]);
  expect(JSON.parse(host.proposalFiles.honk ?? "").items.map((item: { title: string }) => item.title)).toEqual(["b", "c"]);
  host.createFails.clear();
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["a", "b", "c"]);
  expect(host.proposalFiles).toEqual({});
});

test("/drop removes the proposal and the coach hears it; with none, remex says so", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  remex.submit("/drop");
  await idle();
  expect(notes(remex)).toEqual(["No proposal for honk."]);
  writes.file = proposalOf("v0.2");
  remex.submit("plan it");
  await idle();
  remex.submit("/drop");
  await idle();
  expect(host.proposalFiles).toEqual({});
  expect(host.created).toEqual([]);
  expect(notes(remex).at(-1)).toBe("Dropped the proposal for honk.");
  remex.submit("ok");
  await idle();
  expect(host.news[1]).toEqual(["The developer typed /drop: remex removed the proposal for honk, and created nothing."]);
});

test("a proposal shows at start, and again on a switch to its project", async () => {
  const { host, remex } = await startTwo();
  host.proposalFiles.honk = proposalOf("v0.2");
  host.proposalFiles.remex = proposalOf("v1");
  await remex.open();
  expect(notes(remex)).toEqual(["Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/create to create it, /drop to drop it"]);
  remex.selectProject("remex");
  await idle();
  remex.selectProject("honk");
  await idle();
  expect(notes(remex).slice(1)).toEqual([
    "current project: remex",
    "Create in me/remex:\n  milestone  v1, due 2027-01-31\n/create to create it, /drop to drop it",
    "current project: honk",
    "Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/create to create it, /drop to drop it",
  ]);
});

test("/create before remex showed a proposal creates nothing, and shows it", async () => {
  const { host, remex } = await startTwo();
  host.proposalFiles.honk = proposalOf("v0.2");
  remex.submit("/create");
  await idle();
  expect(host.created).toEqual([]);
  expect(notes(remex)).toEqual([
    "Nothing was created: remex had not shown it yet. Here it is now:",
    "Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/create to create it, /drop to drop it",
  ]);
});

test("a proposal the coach writes while /create runs stays, and shows at the end of its turn", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("v0.2");
  remex.submit("plan it");
  await idle();
  // GitHub answers once the coach wrote the next proposal.
  const create = host.createMilestone;
  host.createMilestone = async (repo, milestone) => {
    host.proposalFiles.honk = proposalOf("v0.3");
    return create(repo, milestone);
  };
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["v0.2"]);
  expect(host.proposalFiles.honk).toBe(proposalOf("v0.3"));
  // The news says what happened to the file: the new proposal was left as it is.
  remex.submit("ok");
  await idle();
  expect(host.news.at(-1)).toEqual([
    'The developer typed /create: remex created milestone #101 "v0.2" in me/honk. You wrote a new proposal meanwhile, and remex left it as it is.',
  ]);
  expect(notes(remex).at(-1)).toBe("Create in me/honk:\n  milestone  v0.3, due 2027-01-31\n/create to create it, /drop to drop it");
});

test("news reaches the very next message: a /create typed before a line waits for GitHub", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("v0.2");
  remex.submit("plan it");
  await idle();
  remex.submit("/create");
  remex.submit("done");
  await idle();
  expect(host.news[1]).toEqual(['The developer typed /create: remex created milestone #101 "v0.2" in me/honk.']);
});

test("the end of a turn reads the proposal of the project the turn was about, after a switch during it", async () => {
  const { host, remex } = await startTwo();
  const turn = host.coach.turn;
  host.coach.turn = async (input) => {
    remex.selectProject("remex");
    host.proposalFiles.honk = proposalOf("v0.2");
    return turn(input);
  };
  remex.submit("plan it");
  await idle();
  expect(notes(remex)).toEqual([
    "current project: remex",
    "Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/project honk, then /create to create it, /drop to drop it",
  ]);
});

test("a queued turn reads the proposal of the project its facts name, though the developer switched before it started", async () => {
  const { host, remex } = await startTwo();
  const turn = host.coach.turn;
  let release = () => {};
  const firstDone = new Promise<void>((done) => (release = done));
  let calls = 0;
  host.coach.turn = async (input) => {
    calls += 1;
    if (calls === 1) await firstDone;
    // The coach writes honk's proposal in the second turn, the one typed on honk.
    if (calls === 2) host.proposalFiles.honk = proposalOf("v0.2");
    return turn(input);
  };
  remex.submit("one");
  await idle();
  remex.submit("two");
  await idle();
  remex.selectProject("remex");
  await idle();
  release();
  await idle();
  expect(host.messages[1]?.facts).toStartWith("current project: honk\n");
  expect(notes(remex)).toEqual([
    "current project: remex",
    "Create in me/honk:\n  milestone  v0.2, due 2027-01-31\n/project honk, then /create to create it, /drop to drop it",
  ]);
});

test("each created item leaves the file at once, so a quit during a slow /create loses at most the item in flight", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = proposalOf("a", "b", "c");
  remex.submit("plan it");
  await idle();
  const create = host.createMilestone;
  // GitHub never answers for "b": remex quits while it waits.
  host.createMilestone = (repo, milestone) => (milestone.title === "b" ? new Promise(() => {}) : create(repo, milestone));
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["a"]);
  expect(JSON.parse(host.proposalFiles.honk ?? "").items.map((item: { title: string }) => item.title)).toEqual(["b", "c"]);
});

/** A proposal file of the milestone "v0.2", with the id m1, and the issues with `titles` in it. */
const issuesIn = (...titles: string[]) =>
  JSON.stringify({
    items: [
      { kind: "milestone", id: "m1", title: "v0.2" },
      ...titles.map((title) => ({ kind: "issue", title, body: `About ${title}.`, milestone: { new: "m1" } })),
    ],
  });

test("/create makes the milestone first, then its issues in its number, and the coach hears every number", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = issuesIn("a", "b");
  remex.submit("plan it");
  await idle();
  expect(notes(remex)).toEqual([
    "Create in me/honk:\n  milestone  v0.2\n  issue      a  (in v0.2)\n             About a.\n  issue      b  (in v0.2)\n             About b.\n/create to create all 3, /drop to drop them",
  ]);
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["v0.2"]);
  expect(host.createdIssues).toEqual([
    { repo: "me/honk", issue: { kind: "issue", title: "a", body: "About a.", milestone: 101 } },
    { repo: "me/honk", issue: { kind: "issue", title: "b", body: "About b.", milestone: 101 } },
  ] as never);
  expect(host.proposalFiles).toEqual({});
  remex.submit("done");
  await idle();
  expect(host.news[1]).toEqual(['The developer typed /create: remex created milestone #101 "v0.2", issue #201 "a" and issue #202 "b" in me/honk.']);
});

test("after a /create that stopped at an issue, the issues left point at the new milestone's number", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = issuesIn("a", "b");
  remex.submit("plan it");
  await idle();
  host.createFails.add("a");
  remex.submit("/create");
  await idle();
  expect(JSON.parse(host.proposalFiles.honk ?? "").items).toEqual([
    { kind: "issue", title: "a", body: "About a.", milestone: { number: 101 } },
    { kind: "issue", title: "b", body: "About b.", milestone: { number: 101 } },
  ]);
  // The facts do not hold #101 yet, and the next /create still tries the rest.
  host.createFails.clear();
  remex.submit("/create");
  await idle();
  expect(host.createdIssues.map(({ issue }) => issue.milestone)).toEqual([101, 101]);
  expect(host.created).toHaveLength(1);
  expect(host.proposalFiles).toEqual({});
});

test("an issue in an open milestone, by number, is checked against the facts", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  const inNumber = (number: number) => JSON.stringify({ items: [{ kind: "issue", title: "a", milestone: { number } }] });
  // No facts read yet: remex cannot check the number.
  writes.file = inNumber(2);
  remex.submit("plan it");
  await idle();
  expect(notes(remex)).toEqual([]);
  remex.submit("/create");
  await idle();
  expect(notes(remex).at(-1)).toBe(
    "remex cannot check the proposal for honk, so nothing was created: item 1 is in milestone #2, but remex could not read the open milestones of me/honk",
  );
  // Once the facts are read, the same file is good, and shows. The coach was never told to fix it.
  host.readFacts = async () => withMilestone("Hosted honk");
  await remex.refreshFacts();
  remex.submit("and now?");
  await idle();
  expect(host.news[1]).toEqual([]);
  expect(notes(remex).slice(1)).toEqual(['Create in me/honk:\n  issue      a  (in #2 "Hosted honk")\n/create to create it, /drop to drop it']);
  writes.file = inNumber(7);
  remex.submit("another");
  await idle();
  remex.submit("well?");
  await idle();
  expect(host.news[3]).toEqual(["The proposal for honk has an error: item 1 is in milestone #7, which is not an open milestone of me/honk."]);
  remex.submit("/create");
  await idle();
  expect(host.createdIssues).toEqual([]);
});

test("once the milestone is created, the issues left in the file point at its number, before GitHub answers for them", async () => {
  const { host, remex, writes } = await startWithCoachWriting();
  writes.file = issuesIn("a", "b");
  remex.submit("plan it");
  await idle();
  // GitHub never answers for the first issue: a quit now leaves the file as it is.
  host.createIssue = () => new Promise(() => {});
  remex.submit("/create");
  await idle();
  expect(host.created.map((c) => c.milestone.title)).toEqual(["v0.2"]);
  expect(JSON.parse(host.proposalFiles.honk ?? "").items).toEqual([
    { kind: "issue", title: "a", body: "About a.", milestone: { number: 101 } },
    { kind: "issue", title: "b", body: "About b.", milestone: { number: 101 } },
  ]);
});

// Days away (#72).

/** The opening's time away, for a start at 09:00 on 2026-12-10 after a closed day with a pomodoro on `lastDay`. */
async function awayAfter(lastDay: number) {
  const { host } = await nextMorning((h) => {
    h.pomodoroEntries = [{ ...POMODORO_YESTERDAY, start: new Date(2026, 11, lastDay, 10, 0).toISOString() }];
    h.fileTexts[`days/2026-12-${String(lastDay).padStart(2, "0")}.md`] = "# day\n\n## What happened\n25m focused.\n";
    h.dayWork["me/honk"] = THREE_MERGED;
  });
  const opening = host.messages.find((m) => m.kind === "opening");
  return { host, away: opening?.kind === "opening" ? opening.away : undefined };
}

test("3 days or more after the last day with remex, the opening says what moved on GitHub since then", async () => {
  const { host, away } = await awayAfter(7);
  expect(away?.facts).toStartWith("The last day with remex was 2026-12-07, 3 days ago. On GitHub since then:\nhonk | 3 pull requests merged");
  // From the end of that day until now.
  expect(host.dayWorkCalls[0]).toMatchObject({ from: new Date(2026, 11, 8, 4, 0), to: new Date(2026, 11, 10, 9, 0) });
});

test("2 days after the last day with remex, such as after a weekend, the opening has no time away", async () => {
  const { host, away } = await awayAfter(8);
  expect(away).toBeNull();
  expect(host.dayWorkCalls).toEqual([]);
});

test("with no day with remex before, the opening has no time away", async () => {
  const { host } = await nextMorning(() => {});
  const opening = host.messages.find((m) => m.kind === "opening");
  expect(opening?.kind === "opening" && opening.away).toBeNull();
});

test("after days away, only the current project is read and summed up", async () => {
  const host = testHost();
  host.now = new Date(2026, 11, 10, 9, 0);
  host.pomodoroEntries = [{ ...POMODORO_YESTERDAY, start: new Date(2026, 11, 6, 10, 0).toISOString() }];
  host.fileTexts["days/2026-12-06.md"] = "# day\n\n## What happened\n25m focused.\n";
  host.dayWork["me/honk"] = THREE_MERGED;
  host.dayWork["me/remex"] = THREE_MERGED;
  const remex = await Remex.start(host, TWO);
  await remex.open();
  const opening = host.messages.find((m) => m.kind === "opening");
  const facts = opening?.kind === "opening" ? opening.away?.facts : undefined;
  expect(facts).toContain("honk | 3 pull requests merged");
  expect(facts).not.toContain("remex |");
  expect(host.dayWorkCalls.map((call) => call.repo)).toEqual(["me/honk"]);
});
