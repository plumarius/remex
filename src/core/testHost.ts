// A Host for tests: a fixed clock, GitHub facts from a table, and a coach that
// says back what it heard.

import type { Said, TranscriptEntry } from "./coach.ts";
import type { FactsResult } from "./facts.ts";
import type { Host } from "./remex.ts";

/** 2026-12-09 at 10:40 local time, a Wednesday. */
export const TEST_NOW = new Date(2026, 11, 9, 10, 40);

export function testHost(
  facts: Record<string, FactsResult> = {},
): Host & { now: Date; said: Said[]; transcript: TranscriptEntry[] } {
  const host = {
    now: TEST_NOW,
    /** Each line the coach got. */
    said: [] as Said[],
    /** What coach.transcript() reads for any day. */
    transcript: [] as TranscriptEntry[],
    clock: { now: () => host.now },
    quit: () => {},
    readFacts: async (repo: string) => facts[repo] ?? { ok: false as const, error: `no facts for '${repo}'` },
    coach: {
      // Streams "heard: <text>" in two pieces.
      turn: async ({ said, onText }: { said: Said; onText: (text: string) => void }) => {
        host.said.push(said);
        onText("heard: ");
        onText(said.text);
        return { ok: true as const, text: `heard: ${said.text}` };
      },
      transcript: async () => host.transcript,
    },
  };
  return host;
}
