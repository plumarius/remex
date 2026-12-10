// Moving through the sent lines with Up and Down in the input.

/**
 * Where the input is in the history: `back` lines back from the newest, from 1
 * up. `draft` is what the user was typing before the first step back, and
 * comes back after the newest line. null when the input is not in the history.
 */
export type HistorySpot = { back: number; draft: string } | null;

/** The sent line the input shows at `spot`, or null when it is not in the history. */
export function shownLine(history: readonly string[], spot: HistorySpot): string | null {
  return spot === null ? null : (history[history.length - spot.back] ?? null);
}

/**
 * One step through `history` (oldest first) from `spot`, with `text` in the
 * input now. Returns the new spot and the text to show, or null at the end of
 * the history.
 */
export function step(
  history: readonly string[],
  spot: HistorySpot,
  text: string,
  direction: "older" | "newer",
): { spot: HistorySpot; text: string } | null {
  const back = (spot?.back ?? 0) + (direction === "older" ? 1 : -1);
  if (back < 0 || back > history.length) return null;
  const draft = spot?.draft ?? text;
  if (back === 0) return { spot: null, text: draft };
  return { spot: { back, draft }, text: history[history.length - back]! };
}
