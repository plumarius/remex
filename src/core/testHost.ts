// A Host for tests: a fixed clock, and GitHub facts from a table.

import type { FactsResult } from "./facts.ts";
import type { Host } from "./remex.ts";

/** 2026-12-09 at 10:40 local time, a Wednesday. */
export const TEST_NOW = new Date(2026, 11, 9, 10, 40);

export function testHost(facts: Record<string, FactsResult> = {}): Host & { now: Date } {
  const host = {
    now: TEST_NOW,
    clock: { now: () => host.now },
    quit: () => {},
    readFacts: async (repo: string) => facts[repo] ?? { ok: false as const, error: `no facts for '${repo}'` },
  };
  return host;
}
