// The coach's side of a day: one Claude session per remex day, resumed on
// each turn, and the day's transcript. Built after scribe's app/session.ts.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { type Day, dayOf } from "../shared/day.ts";
import type { Attempt, Claude } from "./claude.ts";
import { appendLines, readIfThere, readJson, readLines, writeJson } from "./dataFiles.ts";
import { type Message, promptFor } from "./coachMessages.ts";
import { type DayStatus, lastDayBefore } from "./files.ts";

/** One message of a day's transcript. */
export interface TranscriptEntry {
  from: "you" | "coach";
  text: string;
  /** When it was said, as an ISO time. */
  at: string;
}

export type TurnResult = { ok: true; text: string } | { ok: false; error: string };

export class Coach {
  /** REMEX_DIR: the coach's files live here. */
  readonly #dir: string;
  readonly #claude: Claude;
  readonly #newId: () => string;
  /** The turn that runs now: a new turn waits for it, so two never overlap. */
  #running: Promise<unknown> = Promise.resolve();

  constructor({ dir, claude, newId = () => crypto.randomUUID() }: { dir: string; claude: Claude; newId?: () => string }) {
    this.#dir = dir;
    this.#claude = claude;
    this.#newId = newId;
  }

  /**
   * Sends `message` to the coach, in the session of its day, and streams the
   * answer to `onText`. The transcript keeps what the user typed, without
   * the facts and the time stamp that go with it.
   */
  turn(input: {
    message: Message;
    onText: (text: string) => void;
    onReset: () => void;
    signal: AbortSignal;
  }): Promise<TurnResult> {
    const result = this.#running.then(() => this.#turn(input));
    this.#running = result.catch(() => {});
    return result;
  }

  async #turn({ message, onText, onReset, signal }: Parameters<Coach["turn"]>[0]): Promise<TurnResult> {
    const day = dayOf(message.at);
    const prompt = promptFor(message);
    const sessions = await this.#readSessions();
    const known = sessions[day];
    const attempt = (sessionId: string, session: "resume" | "new") =>
      this.#claude({ prompt, sessionId, session, onText, onReset, signal });

    let sessionId = known ?? this.#newId();
    let result: Attempt = await attempt(sessionId, known ? "resume" : "new");
    if (!result.ok && result.reason === "stale session" && known && !signal.aborted) {
      // The day's session is gone, such as after Claude Code cleaned old
      // sessions: start a new one, once. Any other error keeps the session.
      onReset();
      sessionId = this.#newId();
      result = await attempt(sessionId, "new");
    }

    const you: TranscriptEntry[] =
      message.kind === "you" ? [{ from: "you", text: message.text, at: message.at.toISOString() }] : [];
    if (!result.ok) {
      // The session may hold the user's line even so: keep it in the transcript too.
      await this.#append(day, you);
      return { ok: false, error: result.error };
    }
    if (sessionId !== known) await this.#writeSessions({ ...sessions, [day]: sessionId });
    await this.#append(day, [...you, { from: "coach", text: result.text, at: new Date().toISOString() }]);
    return { ok: true, text: result.text };
  }

  /** The messages of `day`, oldest first. */
  async transcript(day: Day): Promise<TranscriptEntry[]> {
    return (await readLines(this.#transcriptFile(day))) as TranscriptEntry[];
  }

  /** The newest day file before `day`, such as "days/2026-12-08.md", or null. */
  async lastDayFile(day: Day): Promise<string | null> {
    let names: string[];
    try {
      names = await readdir(join(this.#dir, "days"));
    } catch (err) {
      // No days folder yet, or a file in its place: no day to read.
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw err;
    }
    return lastDayBefore(names, day);
  }

  /** Whether the file `path`, relative to REMEX_DIR, exists, such as "projects/honk.md". */
  async hasFile(path: string): Promise<boolean> {
    return Bun.file(join(this.#dir, path)).exists();
  }

  /** The text of the file `path`, relative to REMEX_DIR, such as "days/2026-12-09.md", or null when it is not there. */
  async readFile(path: string): Promise<string | null> {
    return readIfThere(join(this.#dir, path));
  }

  /** Where `day` stands. */
  async dayStatus(day: Day): Promise<DayStatus> {
    return (await this.#readStatus())[day] ?? "new";
  }

  async setDayStatus(day: Day, status: DayStatus): Promise<void> {
    await writeJson(join(this.#dir, "status.json"), { ...(await this.#readStatus()), [day]: status });
  }

  async #readStatus(): Promise<Record<string, DayStatus>> {
    return ((await readJson(join(this.#dir, "status.json"))) ?? {}) as Record<string, DayStatus>;
  }

  #transcriptFile(day: Day): string {
    return join(this.#dir, "transcripts", `${day}.jsonl`);
  }

  #sessionsFile(): string {
    return join(this.#dir, "sessions.json");
  }

  /**
   * The session id of each day. A broken file reads as none: the coach then
   * starts a new session, and loses the day's context, but still answers.
   */
  async #readSessions(): Promise<Record<string, string>> {
    return ((await readJson(this.#sessionsFile())) ?? {}) as Record<string, string>;
  }

  async #writeSessions(sessions: Record<string, string>): Promise<void> {
    await writeJson(this.#sessionsFile(), sessions);
  }

  async #append(day: Day, entries: TranscriptEntry[]): Promise<void> {
    await appendLines(this.#transcriptFile(day), entries);
  }
}
