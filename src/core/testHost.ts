// A Host for tests: a fixed clock, GitHub facts from a table, and a coach that
// says back what it got.

import type { TranscriptEntry } from "./coach.ts";
import type { Message } from "./coachMessages.ts";
import type { DayStatus } from "./files.ts";
import type { FactsResult } from "./facts.ts";
import type { Host } from "./remex.ts";

/** 2026-12-09 at 10:40 local time, a Wednesday. */
export const TEST_NOW = new Date(2026, 11, 9, 10, 40);

export function testHost(
  facts: Record<string, FactsResult> = {},
): Host & {
  now: Date;
  messages: Message[];
  transcripts: Record<string, TranscriptEntry[]>;
  statuses: Record<string, DayStatus>;
  files: Set<string>;
} {
  const host = {
    now: TEST_NOW,
    /** Each message the coach got. */
    messages: [] as Message[],
    /** What coach.transcript(day) reads, by day. */
    transcripts: {} as Record<string, TranscriptEntry[]>,
    /** Where each day stands; a day not in it is new. */
    statuses: {} as Record<string, DayStatus>,
    /** The files coach.hasFile() finds, such as "projects/honk.md". */
    files: new Set<string>(),
    clock: { now: () => host.now },
    quit: () => {},
    readFacts: async (repo: string) => facts[repo] ?? { ok: false as const, error: `no facts for '${repo}'` },
    coach: {
      // Streams "heard: <text>" in two pieces, or the kind of an opening.
      turn: async ({ message, onText }: { message: Message; onText: (text: string) => void }) => {
        host.messages.push(message);
        const answer = message.kind === "you" ? `heard: ${message.text}` : `(${message.kind})`;
        onText(answer.slice(0, 3));
        onText(answer.slice(3));
        return { ok: true as const, text: answer };
      },
      transcript: async (day: string) => host.transcripts[day] ?? [],
      dayStatus: async (day: string) => host.statuses[day] ?? "new",
      setDayStatus: async (day: string, status: DayStatus) => {
        host.statuses[day] = status;
      },
      lastDayFile: async () => null,
      hasFile: async (path: string) => host.files.has(path),
    },
  };
  return host;
}
