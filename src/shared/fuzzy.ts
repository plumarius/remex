/**
 * Fuzzy matching, scored the way fzf scores (its "v2" algorithm, see
 * junegunn/fzf src/algo/algo.go). Copied from honk's src/ui/fuzzy.ts, without
 * its accent folding and its Unicode case table: remex matches a few command
 * and project names, and toLowerCase is enough for them.
 *
 * Every query character must appear in the target, in order, case ignored. A
 * match scores higher when its characters start words and sit next to each
 * other, and lower for the characters skipped between them:
 *
 *   "po" in "pomodoro" -> both at the start, side by side: high score
 *   "po" in "stop"     -> spread out, inside the word:     lower score
 *   "ps" in "stop"     -> no "s" after the "p":            null
 *
 * The best way to place the query is found by dynamic programming over all
 * placements, so "ab" in "a_____ab" uses the "ab" at the end, not the first "a".
 */

export interface FuzzyMatch {
  score: number;
  /** The UTF-16 indexes in the target of the characters that matched, in order. */
  positions: number[];
}

// fzf's numbers. A matched character is worth 16; a word start adds up to 10,
// which is about what an 8-character gap costs, so a match far away can't win
// by a boundary alone.
const SCORE_MATCH = 16;
const SCORE_GAP_START = -3;
const SCORE_GAP_EXTENSION = -1;
const BONUS_BOUNDARY = SCORE_MATCH / 2;
const BONUS_BOUNDARY_WHITE = BONUS_BOUNDARY + 2;
const BONUS_BOUNDARY_DELIMITER = BONUS_BOUNDARY + 1;
const BONUS_NON_WORD = SCORE_MATCH / 2;
const BONUS_CAMEL_123 = BONUS_BOUNDARY + SCORE_GAP_EXTENSION;
const BONUS_CONSECUTIVE = -(SCORE_GAP_START + SCORE_GAP_EXTENSION);
const BONUS_FIRST_CHAR_MULTIPLIER = 2;

const enum CharClass {
  White,
  NonWord,
  Delimiter,
  Lower,
  Upper,
  Letter,
  Number,
}

const DELIMITERS = "/,:;|";

function classOf(ch: string): CharClass {
  if (/\p{Ll}/u.test(ch)) return CharClass.Lower;
  if (/\p{Lu}/u.test(ch)) return CharClass.Upper;
  if (/\p{N}/u.test(ch)) return CharClass.Number;
  if (/\p{L}/u.test(ch)) return CharClass.Letter;
  if (/\s/.test(ch)) return CharClass.White;
  if (DELIMITERS.includes(ch)) return CharClass.Delimiter;
  return CharClass.NonWord;
}

/** The bonus for a character, given the class of the one before it. */
function bonusFor(prev: CharClass, cur: CharClass): number {
  if (cur > CharClass.NonWord) {
    if (prev === CharClass.White) return BONUS_BOUNDARY_WHITE;
    if (prev === CharClass.Delimiter) return BONUS_BOUNDARY_DELIMITER;
    if (prev === CharClass.NonWord) return BONUS_BOUNDARY;
  }
  if ((prev === CharClass.Lower && cur === CharClass.Upper) || (prev !== CharClass.Number && cur === CharClass.Number)) {
    return BONUS_CAMEL_123;
  }
  if (cur === CharClass.NonWord || cur === CharClass.Delimiter) return BONUS_NON_WORD;
  if (cur === CharClass.White) return BONUS_BOUNDARY_WHITE;
  return 0;
}

/** A character in lower case, when that is still one character: "A" -> "a". */
function fold(ch: string): string {
  const lower = ch.toLowerCase();
  return [...lower].length === 1 ? lower : ch;
}

/**
 * How well `query` matches `target`, ignoring case, or null if it doesn't. An
 * empty query matches everything with score 0. Characters are compared as code
 * points, so an emoji matches only as a whole; positions count UTF-16 units,
 * and list both units of such a character.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const q = [...query].map(fold);
  const chars = [...target];
  const n = q.length;
  const m = chars.length;
  if (n === 0) return { score: 0, positions: [] };
  if (n > m) return null;

  // The target folded, the bonus of each character, and the unit each starts at.
  const t = chars.map(fold);
  const bonus: number[] = [];
  const start: number[] = [];
  let unit = 0;
  let prev = CharClass.White;
  for (const ch of chars) {
    const cls = classOf(ch);
    bonus.push(bonusFor(prev, cls));
    start.push(unit);
    prev = cls;
    unit += ch.length;
  }
  start.push(unit);

  // score[i][j]: the best score with query[i] matched at target[j] (or -Infinity).
  // runBonus[i][j]: the bonus that a run ending there passes on to the next character.
  // from[i][j]: where query[i - 1] matched on that best path.
  const NONE = Number.NEGATIVE_INFINITY;
  const score: number[][] = [];
  const runBonus: number[][] = [];
  const from: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = new Array(m).fill(NONE);
    const runs: number[] = new Array(m).fill(0);
    const back: number[] = new Array(m).fill(-1);
    const prevRow = i > 0 ? score[i - 1]! : null;
    const prevRuns = i > 0 ? runBonus[i - 1]! : null;
    // The best score of a match of query[i - 1] before j - 1, with the gap up to j paid.
    let gapBest = NONE;
    let gapFrom = -1;
    for (let j = i; j < m; j++) {
      if (prevRow && j >= 2) {
        // Extend every open gap by one character, or open a new one after j - 2.
        const extended = gapBest + SCORE_GAP_EXTENSION;
        const opened = prevRow[j - 2]! + SCORE_GAP_START;
        if (opened >= extended) {
          gapBest = opened;
          gapFrom = j - 2;
        } else {
          gapBest = extended;
        }
      }
      if (t[j] !== q[i]) continue;
      const b = bonus[j]!;
      if (i === 0) {
        row[j] = SCORE_MATCH + b * BONUS_FIRST_CHAR_MULTIPLIER;
        runs[j] = b;
        continue;
      }
      // Right after the previous character: a run keeps the bonus of its first
      // character, unless this one starts a stronger word boundary.
      let best = NONE;
      if (prevRow![j - 1]! !== NONE) {
        const carried = prevRuns![j - 1]!;
        const runStart = b >= BONUS_BOUNDARY && b > carried ? b : carried;
        best = prevRow![j - 1]! + SCORE_MATCH + Math.max(b, runStart, BONUS_CONSECUTIVE);
        row[j] = best;
        runs[j] = runStart;
        back[j] = j - 1;
      }
      // After a gap: a new run starts here.
      if (gapBest !== NONE) {
        const withGap = gapBest + SCORE_MATCH + b;
        if (withGap > best) {
          row[j] = withGap;
          runs[j] = b;
          back[j] = gapFrom;
        }
      }
    }
    score.push(row);
    runBonus.push(runs);
    from.push(back);
  }

  // The best end, then walk back to find each character's place.
  const last = score[n - 1]!;
  let end = -1;
  for (let j = 0; j < m; j++) {
    if (last[j]! !== NONE && (end === -1 || last[j]! > last[end]!)) end = j;
  }
  if (end === -1) return null;
  // Every unit of each matched character, last first.
  const positions: number[] = [];
  for (let i = n - 1, j = end; i >= 0; i--) {
    for (let u = start[j + 1]! - 1; u >= start[j]!; u--) positions.push(u);
    j = from[i]![j]!;
  }
  return { score: last[end]!, positions: positions.reverse() };
}
