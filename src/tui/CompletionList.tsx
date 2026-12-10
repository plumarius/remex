// The matches of a Tab completion, drawn above the input. The selected match
// is the one in the input. The letters the typed word matched are bold, in the
// warn color; the ">" marks the selection in words too, so color is never the
// only sign:
//
//   +----------------------------------------------+
//   | > /stop   Stop the pomodoro or the break     |
//   |   /close  Close the day with a summary       |
//   +----------------------------------------------+

import type { Completion } from "../core/commands.ts";
import type { Theme } from "./theme.ts";

/** The most matches the list shows at once. More scroll with the selection. */
export const COMPLETION_ROWS = 8;

/** How many rows the list takes, borders and the "3 of 20" line included. */
export function completionListHeight(count: number): number {
  const rows = Math.min(count, COMPLETION_ROWS);
  return rows + 2 + (count > COMPLETION_ROWS ? 1 : 0);
}

/**
 * The first of `count` matches the list shows, so the selected one stays in
 * view: it sits in the middle once the list scrolls, and the window stops at
 * both ends.
 *
 *   windowStart(0, 20, 8)  -> 0
 *   windowStart(10, 20, 8) -> 6
 *   windowStart(19, 20, 8) -> 12
 */
export function windowStart(selected: number, count: number, rows: number): number {
  if (count <= rows) return 0;
  return Math.min(Math.max(0, selected - Math.floor(rows / 2)), count - rows);
}

export function CompletionList({
  matches,
  selected,
  left,
  top,
  maxWidth,
  theme,
}: {
  matches: readonly Completion[];
  selected: number;
  /** The column the list starts at. Moved left when the list would not fit. */
  left: number;
  /** The row the list starts at, from the top of the input box: negative, above it. */
  top: number;
  /** The most columns the list may take, borders included. */
  maxWidth: number;
  theme: Theme;
}) {
  const c = theme.colors;
  const rows = Math.min(matches.length, COMPLETION_ROWS);
  const start = windowStart(selected, matches.length, rows);
  const counter = matches.length > rows ? `${selected + 1} of ${matches.length}` : "";
  // All the matches and the widest counter, not only what is in view, so the
  // box keeps its width as it scrolls.
  const counterWidth = counter ? `${matches.length} of ${matches.length}`.length : 0;
  const labelWidth = Math.max(...matches.map((m) => m.label.length));
  const detailWidth = Math.max(0, ...matches.map((m) => (m.detail ? m.detail.length + 2 : 0)));
  // The borders, the marker and its space, and a space at the end.
  const width = Math.min(maxWidth, Math.max(counterWidth, labelWidth + detailWidth) + 2 + 2 + 1);

  return (
    <box
      position="absolute"
      top={top}
      left={Math.max(0, Math.min(left, maxWidth - width))}
      width={width}
      zIndex={50}
      flexDirection="column"
      border
      borderStyle="rounded"
      borderColor={c.border}
      backgroundColor={c.panel}
    >
      {matches.slice(start, start + rows).map((match, row) => {
        const isSelected = start + row === selected;
        return (
          <box key={match.label} height={1} flexDirection="row" backgroundColor={c.panel}>
            <text flexShrink={0} fg={isSelected ? c.command : c.text}>
              {isSelected ? "> " : "  "}
              <Label match={match} labelWidth={labelWidth} selected={isSelected} theme={theme} />
            </text>
            {match.detail ? (
              <text flexShrink={1} wrapMode="none" fg={c.muted}>
                {`  ${match.detail}`}
              </text>
            ) : null}
          </box>
        );
      })}
      {counter ? <text fg={c.muted}>{`  ${counter}`}</text> : null}
    </box>
  );
}

/** A match's label padded to `labelWidth`, with the letters the typed word matched in bold. */
function Label({ match, labelWidth, selected, theme }: { match: Completion; labelWidth: number; selected: boolean; theme: Theme }) {
  const c = theme.colors;
  const hits = new Set(match.highlights);
  // The highlights count UTF-16 units, and an emoji takes two.
  let unit = 0;
  return [...match.label.padEnd(labelWidth)].map((ch, i) => {
    const hit = hits.has(unit);
    unit += ch.length;
    return hit ? (
      <span key={i} fg={c.warn}>
        <strong>{ch}</strong>
      </span>
    ) : (
      <span key={i} fg={selected ? c.command : c.text}>
        {selected ? <strong>{ch}</strong> : ch}
      </span>
    );
  });
}
