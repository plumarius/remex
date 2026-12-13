import { expect, test } from "bun:test";
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Day } from "../shared/day.ts";
import type { Attempt, AttemptInput, Claude } from "./claude.ts";
import { Coach, isReturn, type TranscriptEntry } from "./coach.ts";
import type { Destination, Message } from "./coachMessages.ts";
import type { ProjectName } from "./config.ts";

const DAY = "2026-12-09" as Day;
/** 09:10 local time on DAY. */
const AT = new Date(2026, 11, 9, 9, 10);

/** A fake claude that answers each attempt from `script`, in order, and records the calls. */
function fakeClaude(script: Array<(input: AttemptInput) => Attempt | Promise<Attempt>>): Claude & { calls: AttemptInput[] } {
  const calls: AttemptInput[] = [];
  const claude = async (input: AttemptInput) => {
    calls.push(input);
    const step = script[calls.length - 1];
    if (!step) throw new Error(`no answer for call ${calls.length}`);
    return step(input);
  };
  return Object.assign(claude, { calls });
}

const answer = (text: string) => (input: AttemptInput): Attempt => {
  input.onText(text);
  return { ok: true, text };
};

const NO_FILE: Destination = { project: "honk" as ProjectName, exists: false };
const you = (text: string): Message => ({ kind: "you", text, at: AT, facts: "honk | no milestone", issues: null, newProject: null });

async function newCoach(claude: Claude) {
  const dir = await mkdtemp(join(tmpdir(), "remex-coach-"));
  let id = 0;
  const coach = new Coach({ dir, claude, newId: () => `session-${++id}` });
  const turn = (text: string, signal = new AbortController().signal, message: Message = you(text)) => {
    const texts: string[] = [];
    const result = coach.turn({
      message,
      news: [],
      onText: (t) => texts.push(t),
      onReset: () => texts.push("<reset>"),
      signal,
    });
    return result.then((r) => ({ result: r, texts }));
  };
  return { coach, dir, turn };
}

test("a normal turn streams the answer and starts the day's session", async () => {
  const claude = fakeClaude([answer("Morning.")]);
  const { turn, dir } = await newCoach(claude);
  const { result, texts } = await turn("hi");
  expect(result).toEqual({ ok: true, text: "Morning." });
  expect(texts).toEqual(["Morning."]);
  expect(claude.calls[0]).toMatchObject({ sessionId: "session-1", session: "new", prompt: "Facts from remex:\nhonk | no milestone\n\n[09:10] hi" });
  expect(JSON.parse(await readFile(join(dir, "sessions.json"), "utf8"))).toEqual({ [DAY]: "session-1" });
});

test("a second turn the same day resumes the same session", async () => {
  const claude = fakeClaude([answer("one"), answer("two")]);
  const { turn } = await newCoach(claude);
  await turn("a");
  await turn("b");
  expect(claude.calls[1]).toMatchObject({ sessionId: "session-1", session: "resume" });
});

test("a stale session is retried once with a new one", async () => {
  const claude = fakeClaude([
    answer("one"),
    () => ({ ok: false, reason: "stale session", error: "No conversation found" }),
    answer("fresh"),
  ]);
  const { turn, dir } = await newCoach(claude);
  await turn("a");
  const { result } = await turn("b");
  expect(result).toEqual({ ok: true, text: "fresh" });
  expect(claude.calls[2]).toMatchObject({ sessionId: "session-2", session: "new" });
  expect(JSON.parse(await readFile(join(dir, "sessions.json"), "utf8"))).toEqual({ [DAY]: "session-2" });
});

test("a turn that fails midway is not retried, and says why", async () => {
  const claude = fakeClaude([
    answer("one"),
    (input) => {
      input.onText("half");
      return { ok: false, reason: "other", error: "API Error: overloaded" };
    },
    answer("next works"),
  ]);
  const { turn } = await newCoach(claude);
  await turn("a");
  expect((await turn("b")).result).toEqual({ ok: false, error: "API Error: overloaded" });
  expect(claude.calls).toHaveLength(2);
  // The next line still works.
  expect((await turn("c")).result).toEqual({ ok: true, text: "next works" });
});

test("quitting during a turn stops it, with no retry", async () => {
  const controller = new AbortController();
  const claude = fakeClaude([
    answer("one"),
    async (input) => {
      controller.abort();
      return { ok: false, reason: "other", error: `aborted: ${input.signal.aborted}` };
    },
  ]);
  const { turn } = await newCoach(claude);
  await turn("a");
  expect((await turn("b", controller.signal)).result).toEqual({ ok: false, error: "aborted: true" });
  expect(claude.calls).toHaveLength(2);
});

test("the transcript keeps both sides of each turn", async () => {
  const { turn, coach } = await newCoach(fakeClaude([answer("Morning.")]));
  await turn("hi");
  expect(await coach.transcript(DAY)).toEqual([
    { from: "you", text: "hi", at: AT.toISOString() },
    expect.objectContaining({ from: "coach", text: "Morning." }),
  ]);
  // A reply to the developer is not a greeting.
  expect((await coach.transcript(DAY))[1]?.greeting).toBeUndefined();
});

test("a failure before any text that is not a missing session keeps the session", async () => {
  const claude = fakeClaude([
    answer("one"),
    () => ({ ok: false, reason: "other", error: "API Error: overloaded" }),
    answer("two"),
  ]);
  const { turn, dir } = await newCoach(claude);
  await turn("a");
  expect((await turn("b")).result).toEqual({ ok: false, error: "API Error: overloaded" });
  await turn("c");
  expect(claude.calls.map((call) => call.sessionId)).toEqual(["session-1", "session-1", "session-1"]);
  expect(JSON.parse(await readFile(join(dir, "sessions.json"), "utf8"))).toEqual({ [DAY]: "session-1" });
});

test("a failed turn still keeps the user's line in the transcript", async () => {
  const { turn, coach } = await newCoach(fakeClaude([() => ({ ok: false, reason: "other", error: "API Error" })]));
  await turn("drop the milestone");
  expect(await coach.transcript(DAY)).toEqual([
    { from: "you", text: "drop the milestone", at: AT.toISOString() },
  ]);
});

test("half a line at the end of a transcript is skipped", async () => {
  const { turn, coach, dir } = await newCoach(fakeClaude([answer("Morning.")]));
  await turn("hi");
  await appendFile(join(dir, "transcripts", `${DAY}.jsonl`), '{"from":"you","te');
  expect(await coach.transcript(DAY)).toHaveLength(2);
});

test("a sessions.json that does not parse starts a new session, and the coach still answers", async () => {
  const claude = fakeClaude([answer("fresh")]);
  const { turn, dir } = await newCoach(claude);
  await writeFile(join(dir, "sessions.json"), '{"2026-12-09": "ab');
  expect((await turn("hi")).result).toEqual({ ok: true, text: "fresh" });
  expect(claude.calls[0]).toMatchObject({ session: "new" });
});

test("an opening keeps only the coach's side in the transcript", async () => {
  const { turn, coach } = await newCoach(fakeClaude([answer("Morning.")]));
  await turn("", undefined, { kind: "opening", at: AT, facts: "honk | no milestone", issues: null, lastDay: null, destination: NO_FILE, leftOpen: null, away: null });
  expect(await coach.transcript(DAY)).toEqual([expect.objectContaining({ from: "coach", text: "Morning.", greeting: true })]);
});

test("a welcome back is marked as a greeting in the transcript", async () => {
  const { turn, coach } = await newCoach(fakeClaude([answer("Welcome back.")]));
  await turn("", undefined, { kind: "welcome back", at: AT, facts: "honk | no milestone" });
  expect(await coach.transcript(DAY)).toEqual([expect.objectContaining({ from: "coach", greeting: true })]);
});

test("a start is a return only after the developer wrote, got an answer, and stayed away 5 minutes", () => {
  const at = (minute: number) => new Date(2026, 11, 9, 9, minute);
  const line = (from: "you" | "coach", minute: number, greeting?: true): TranscriptEntry => ({
    from,
    text: "",
    at: at(minute).toISOString(),
    greeting,
  });
  const talked = [line("coach", 0, true), line("you", 1), line("coach", 1)];
  expect(isReturn(talked, at(6))).toBe(true);
  // A restart within 5 minutes of the last line.
  expect(isReturn(talked, at(5))).toBe(false);
  // The coach's welcome back still waits for its answer.
  expect(isReturn([...talked, line("coach", 10, true)], at(30))).toBe(false);
  // Only the opening: the developer has not written today.
  expect(isReturn([line("coach", 0, true)], at(30))).toBe(false);
  expect(isReturn([], at(30))).toBe(false);
  // A line of the developer's that got no answer, such as after a failed turn.
  expect(isReturn([line("coach", 0, true), line("you", 1)], at(30))).toBe(true);
});

test("the newest day file before today, from the days folder", async () => {
  const { coach, dir } = await newCoach(fakeClaude([]));
  expect(await coach.lastDayFile(DAY)).toBeNull();
  await mkdir(join(dir, "days"));
  for (const name of ["2026-12-01.md", "2026-12-07.md", "2026-12-09.md", "2026-12-10.md", "notes.md"]) {
    await writeFile(join(dir, "days", name), "");
  }
  expect(await coach.lastDayFile(DAY)).toBe("days/2026-12-07.md");
});

test("a day is new until its status is set, and the status survives a new Coach", async () => {
  const { coach, dir } = await newCoach(fakeClaude([]));
  expect(await coach.dayStatus(DAY)).toBe("new");
  await coach.setDayStatus(DAY, "open");
  const again = new Coach({ dir, claude: fakeClaude([]) });
  expect(await again.dayStatus(DAY)).toBe("open");
  expect(await again.dayStatus("2026-12-10" as Day)).toBe("new");
});

test("hasFile says whether a file in the folder exists", async () => {
  const { coach, dir } = await newCoach(fakeClaude([]));
  expect(await coach.hasFile("projects/honk.md")).toBe(false);
  await mkdir(join(dir, "projects"));
  await writeFile(join(dir, "projects", "honk.md"), "# honk\n");
  expect(await coach.hasFile("projects/honk.md")).toBe(true);
});

test("the days with a transcript, oldest first", async () => {
  const { coach, turn } = await newCoach(fakeClaude([async () => ({ ok: true, text: "ok" })]));
  expect(await coach.transcriptDays()).toEqual([]);
  await turn("hi");
  expect(await coach.transcriptDays()).toEqual(["2026-12-09"] as Day[]);
});

test("a failed opening leaves no transcript file, so the day does not count as used", async () => {
  const { coach, turn } = await newCoach(fakeClaude([async () => ({ ok: false, reason: "other", error: "no network" })]));
  const opening: Message = { kind: "opening", at: AT, facts: "", issues: null, lastDay: null, destination: { project: "honk" as ProjectName, exists: false }, leftOpen: null, away: null };
  await turn("", undefined, opening);
  expect(await coach.transcriptDays()).toEqual([]);
});
