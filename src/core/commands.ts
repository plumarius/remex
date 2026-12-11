// Every line the user types goes through parseInput. A line that starts with
// "/" is a command, and COMMANDS is the one table of commands.

import { fuzzyMatch } from "../shared/fuzzy.ts";

/** A command that parsed, with its arguments. */
export type Command =
  | { name: "quit" }
  /** On the current project. A null intention means the next step of the Now. */
  | { name: "pomodoro"; intention: string | null }
  /** `project` is checked against the config later: the parser does not know it. */
  | { name: "project"; project: string }
  | { name: "stop" }
  | { name: "close" }
  | { name: "week" }
  /** On the current project's proposal. */
  | { name: "create" }
  | { name: "drop" };

/** What a typed line means. */
export type Input =
  | { kind: "chat"; text: string }
  | { kind: "command"; command: Command }
  | { kind: "error"; message: string };

/** Where the values of an argument come from, for Tab. */
export type ValueSource = "projects";

/** The values of each source, such as the project names of the config. */
export type CompletionSources = Record<ValueSource, readonly string[]>;

interface CommandArg {
  /** As the hint after the cursor and the error lines show it: "<project>". */
  syntax: string;
  /** Where Tab finds its values. Without one, Tab completes nothing there. */
  values?: ValueSource;
  /** The command works without it. Only the last argument can be optional. */
  optional?: true;
}

interface CommandSpec {
  /** What it does, short: the Tab list shows it beside the name. */
  summary: string;
  /** Each argument is one word but the last, which takes the rest of the line. */
  args: CommandArg[];
  /** Builds the command from the words after its name; `words` has one entry per arg at most. */
  parse(words: string[]): Command;
}

const COMMANDS: Record<string, CommandSpec> = {
  quit: { summary: "Leave remex", args: [], parse: () => ({ name: "quit" }) },
  pomodoro: {
    summary: "Start a focus block on the current project",
    args: [{ syntax: "<intention>", optional: true }],
    parse: ([intention]) => ({ name: "pomodoro", intention: intention ?? null }),
  },
  project: {
    summary: "Select the project you work on",
    args: [{ syntax: "<project>", values: "projects" }],
    parse: ([project = ""]) => ({ name: "project", project }),
  },
  stop: { summary: "Stop the pomodoro or the break", args: [], parse: () => ({ name: "stop" }) },
  close: { summary: "Close the day with a summary", args: [], parse: () => ({ name: "close" }) },
  week: { summary: "Show what you finished in the last 7 days", args: [], parse: () => ({ name: "week" }) },
  create: { summary: "Create the proposal shown on GitHub", args: [], parse: () => ({ name: "create" }) },
  drop: { summary: "Drop the proposal without creating it", args: [], parse: () => ({ name: "drop" }) },
};

/** Whether remex takes `line` as a command, and not as chat: "  /quit" is one. */
export function isCommand(line: string): boolean {
  return line.trimStart().startsWith("/");
}

/**
 * What a typed line means:
 *
 *   parseInput("hello")                  -> { kind: "chat", text: "hello" }
 *   parseInput("/quit")                  -> { kind: "command", command: { name: "quit" } }
 *   parseInput("/pomodoro server login") -> { ..., command: { name: "pomodoro", intention: "server login" } }
 *   parseInput("/pomodoro")              -> { ..., command: { name: "pomodoro", intention: null } }
 *   parseInput("/project")               -> { kind: "error", message: "use: /project <project>" }
 *   parseInput("/foo")                   -> { kind: "error", message: "unknown command '/foo'" }
 */
export function parseInput(line: string): Input {
  const text = line.trim();
  if (!isCommand(text)) return { kind: "chat", text };

  const [, name = "", rest = ""] = /^\/(\S*)\s*(.*)$/s.exec(text) ?? [];
  const spec = lookup(name);
  if (!spec) return { kind: "error", message: `unknown command '/${name}'` };

  const words = splitArgs(rest, spec.args.length);
  const required = spec.args.filter((arg) => !arg.optional).length;
  if (words.length < required || words.length > spec.args.length) return { kind: "error", message: `use: ${usage(name, spec)}` };
  return { kind: "command", command: spec.parse(words) };
}

/**
 * The part of a command the user has not typed yet, to show dimmed after the
 * cursor, or null when there is nothing to show:
 *
 *   argsHint("/pom")         -> "odoro <intention>"
 *   argsHint("/pomodoro ")   -> "<intention>"
 *   argsHint("/pomodoro x")  -> null
 *   argsHint("hello")        -> null
 */
export function argsHint(line: string): string | null {
  const match = /^\/(\S*)(\s?.*)$/s.exec(line.trimStart());
  if (!match) return null;
  const [, typed = "", rest = ""] = match;
  if (rest === "") {
    // Still typing the name: complete it when only one command starts so.
    const names = Object.keys(COMMANDS).filter((name) => name.startsWith(typed));
    const only = names.length === 1 ? names[0] : undefined;
    const spec = only === undefined ? undefined : lookup(only);
    if (only === undefined || !spec) return null;
    const hint = only.slice(typed.length) + spec.args.map((arg) => ` ${arg.syntax}`).join("");
    return hint === "" ? null : hint;
  }
  const spec = lookup(typed);
  if (!spec) return null;
  // A word still being typed counts as typed: the hint starts after it.
  const left = spec.args.slice(splitArgs(rest, spec.args.length).length);
  if (left.length === 0) return null;
  const afterSpace = /\s$/.test(rest);
  return (afterSpace ? "" : " ") + left.map((arg) => arg.syntax).join(" ");
}

/** One match for the word at the cursor, as it goes in the input and as the Tab list shows it. */
export interface Completion {
  /** The whole input with the match put in: "/project honk ". */
  line: string;
  /** Where the cursor goes in `line`, as a UTF-16 index: after the match and its space. */
  cursor: number;
  /** Where the match starts in `line`, as a UTF-16 index: the Tab list lines up with it. */
  start: number;
  /** The match as the list shows it: "/pomodoro", "honk". */
  label: string;
  /** The UTF-16 indexes in `label` of the characters the typed word matched. */
  highlights: number[];
  /** Shown muted beside the label: a command's summary. */
  detail?: string;
}

/**
 * The matches for the word at `cursor` in `line`, best first: a command name
 * after a "/" at the start, or the value of an argument that has a source.
 * Each one carries the whole new line. `cursor` is a UTF-16 index.
 *
 *   completions("/pom", 4, sources)         -> [{ line: "/pomodoro ", cursor: 10, label: "/pomodoro", ... }]
 *   completions("/project ho", 11, sources) -> [{ line: "/project honk ", label: "honk" }, { ... "hotline" }]
 *   completions("hello", 5, sources)        -> []
 */
export function completions(line: string, cursor: number, sources: CompletionSources): Completion[] {
  const { before, word, after } = wordAt(line, cursor);
  /** The line with `text` in place of the word, and a space after it unless one follows. */
  const put = (text: string) => {
    const head = `${before}${text}${/^\s/.test(after) ? "" : " "}`;
    return { line: head + after, cursor: head.length, start: before.length };
  };

  // The first word of a command line is the command's name.
  if (before.trim() === "" && isCommand(word)) {
    const names = Object.keys(COMMANDS).map((name) => `/${name}`);
    return rank(word, names).map(({ name, positions }) => ({
      ...put(name),
      label: name,
      highlights: positions,
      detail: lookup(name.slice(1))?.summary,
    }));
  }

  // The word is an argument: find the command, and which of its arguments it is.
  const head = /^\s*\/(\S+)\s+(.*)$/s.exec(before);
  const spec = head ? lookup(head[1] ?? "") : undefined;
  if (!head || !spec) return [];
  const index = splitArgs(head[2] ?? "", spec.args.length).length;
  const source = spec.args[index]?.values;
  if (!source) return [];
  return rank(word, sources[source]).map(({ name, positions }) => ({ ...put(name), label: name, highlights: positions }));
}

/**
 * Splits `line` around the word the cursor is in or at the end of. The word
 * goes on to the next space, as in zsh:
 *
 *   wordAt("/project ho fix", 11) -> { before: "/project ", word: "ho", after: " fix" }
 *   wordAt("/pomodoro ", 10)      -> { before: "/pomodoro ", word: "", after: "" }
 */
function wordAt(line: string, cursor: number): { before: string; word: string; after: string } {
  const start = cursor - (/\S*$/.exec(line.slice(0, cursor))?.[0].length ?? 0);
  const end = cursor + (/^\S*/.exec(line.slice(cursor))?.[0].length ?? 0);
  return { before: line.slice(0, start), word: line.slice(start, end), after: line.slice(end) };
}

/**
 * The names that match `query`, best first: those that start with it, by
 * name, then the other fuzzy matches, by score (see fuzzy.ts). Case is ignored.
 *
 *   rank("s", ["close", "quit", "stop"]) -> stop (a prefix), then close
 */
function rank(query: string, names: readonly string[]): { name: string; positions: number[] }[] {
  return names
    .flatMap((name) => {
      const match = fuzzyMatch(query, name);
      if (!match) return [];
      // A prefix match covers the first characters of the name, one after the other.
      const prefix = match.positions.every((p, i) => p === i);
      return [{ name, positions: match.positions, score: prefix ? Number.POSITIVE_INFINITY : match.score }];
    })
    .sort((a, b) => (a.score === b.score ? a.name.localeCompare(b.name) : b.score - a.score));
}

function lookup(name: string): CommandSpec | undefined {
  return Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
}

/** "/pomodoro <intention>" */
function usage(name: string, spec: CommandSpec): string {
  return [`/${name}`, ...spec.args.map((arg) => arg.syntax)].join(" ");
}

/**
 * The words of `rest`, at most `count`: the last word takes the rest of the line.
 *
 *   splitArgs("honk server login", 2) -> ["honk", "server login"]
 */
function splitArgs(rest: string, count: number): string[] {
  const text = rest.trim();
  if (count === 0) return text === "" ? [] : [text];
  const words: string[] = [];
  let left = text;
  while (left !== "" && words.length < count - 1) {
    const [, word = "", after = ""] = /^(\S+)\s*(.*)$/s.exec(left) ?? [];
    words.push(word);
    left = after;
  }
  if (left !== "") words.push(left);
  return words;
}
