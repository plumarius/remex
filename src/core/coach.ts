// The coach's side of a day: one Claude session per remex day, resumed on
// each turn, and the day's transcript. Built after scribe's app/session.ts.

import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { clockTime, type Day } from "../shared/day.ts";
import type { Attempt, Claude } from "./claude.ts";

/** One message of a day's transcript. */
export interface TranscriptEntry {
  from: "you" | "coach";
  text: string;
  /** When it was said, as an ISO time. */
  at: string;
}

export type TurnResult = { ok: true; text: string } | { ok: false; error: string };

/** What the user said, and when. */
export interface Said {
  text: string;
  at: Date;
}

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
   * Sends what the user said to the coach, in the session of `day`, and
   * streams the answer to `onText`. The coach gets the time first, such as
   * "[09:10] hi"; the transcript keeps "hi".
   */
  turn(input: {
    day: Day;
    said: Said;
    onText: (text: string) => void;
    onReset: () => void;
    signal: AbortSignal;
  }): Promise<TurnResult> {
    const result = this.#running.then(() => this.#turn(input));
    this.#running = result.catch(() => {});
    return result;
  }

  async #turn({ day, said, onText, onReset, signal }: Parameters<Coach["turn"]>[0]): Promise<TurnResult> {
    const prompt = `[${clockTime(said.at)}] ${said.text}`;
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

    const you: TranscriptEntry = { from: "you", text: said.text, at: said.at.toISOString() };
    if (!result.ok) {
      // The session may hold the user's line even so: keep it in the transcript too.
      await this.#append(day, [you]);
      return { ok: false, error: result.error };
    }
    if (sessionId !== known) await this.#writeSessions({ ...sessions, [day]: sessionId });
    await this.#append(day, [you, { from: "coach", text: result.text, at: new Date().toISOString() }]);
    return { ok: true, text: result.text };
  }

  /** The messages of `day`, oldest first. */
  async transcript(day: Day): Promise<TranscriptEntry[]> {
    const text = await readIfThere(this.#transcriptFile(day));
    // A quit during a write can leave half a line at the end: skip any line
    // that does not parse, so one bad line does not hide the whole day.
    return (text ?? "").split("\n").flatMap((line) => {
      try {
        return [JSON.parse(line) as TranscriptEntry];
      } catch {
        return [];
      }
    });
  }

  #transcriptFile(day: Day): string {
    return join(this.#dir, "transcripts", `${day}.jsonl`);
  }

  #sessionsFile(): string {
    return join(this.#dir, "sessions.json");
  }

  async #readSessions(): Promise<Record<string, string>> {
    const text = await readIfThere(this.#sessionsFile());
    if (text === null) return {};
    try {
      return JSON.parse(text);
    } catch {
      // Only a hand edit can break the file (writes go through a rename).
      // The coach then starts a new session: it loses the day's context,
      // but it still answers.
      return {};
    }
  }

  async #writeSessions(sessions: Record<string, string>): Promise<void> {
    // Write a new file, then rename it: a quit halfway never leaves half a file.
    const next = `${this.#sessionsFile()}.next`;
    await writeFile(next, `${JSON.stringify(sessions, null, 2)}\n`);
    await rename(next, this.#sessionsFile());
  }

  async #append(day: Day, entries: TranscriptEntry[]): Promise<void> {
    await mkdir(join(this.#dir, "transcripts"), { recursive: true });
    await appendFile(this.#transcriptFile(day), entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
  }
}

/** The text of `file`, or null when there is no such file. */
async function readIfThere(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
