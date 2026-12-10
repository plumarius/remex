// Every line the user types goes through parseInput. A line that starts with
// "/" is a command, and COMMANDS is the one table of commands.

/** A command that parsed, with its arguments. */
export type Command =
  | { name: "quit" }
  /** `project` is checked against the config later: the parser does not know it. */
  | { name: "pomodoro"; project: string; intention: string }
  | { name: "stop" }
  | { name: "close" };

/** What a typed line means. */
export type Input =
  | { kind: "chat"; text: string }
  | { kind: "command"; command: Command }
  | { kind: "error"; message: string };

interface CommandSpec {
  /** The arguments, as the hint after the cursor and the error lines show them. Each is one word but the last. */
  args: string[];
  /** Builds the command from the words after its name; `words` has one entry per arg at most. */
  parse(words: string[]): Command;
}

const COMMANDS: Record<string, CommandSpec> = {
  quit: { args: [], parse: () => ({ name: "quit" }) },
  pomodoro: {
    args: ["<project>", "<intention>"],
    parse: ([project = "", intention = ""]) => ({ name: "pomodoro", project, intention }),
  },
  stop: { args: [], parse: () => ({ name: "stop" }) },
  close: { args: [], parse: () => ({ name: "close" }) },
};

/** Whether remex takes `line` as a command, and not as chat: "  /quit" is one. */
export function isCommand(line: string): boolean {
  return line.trimStart().startsWith("/");
}

/**
 * What a typed line means:
 *
 *   parseInput("hello")                       -> { kind: "chat", text: "hello" }
 *   parseInput("/quit")                       -> { kind: "command", command: { name: "quit" } }
 *   parseInput("/pomodoro honk server login") -> { ..., command: { name: "pomodoro", project: "honk", intention: "server login" } }
 *   parseInput("/pomodoro honk")              -> { kind: "error", message: "use: /pomodoro <project> <intention>" }
 *   parseInput("/foo")                        -> { kind: "error", message: "unknown command '/foo'" }
 */
export function parseInput(line: string): Input {
  const text = line.trim();
  if (!isCommand(text)) return { kind: "chat", text };

  const [, name = "", rest = ""] = /^\/(\S*)\s*(.*)$/s.exec(text) ?? [];
  const spec = lookup(name);
  if (!spec) return { kind: "error", message: `unknown command '/${name}'` };

  const words = splitArgs(rest, spec.args.length);
  if (words.length !== spec.args.length) return { kind: "error", message: `use: ${usage(name, spec)}` };
  return { kind: "command", command: spec.parse(words) };
}

/**
 * The part of a command the user has not typed yet, to show dimmed after the
 * cursor, or null when there is nothing to show:
 *
 *   argsHint("/pom")            -> "odoro <project> <intention>"
 *   argsHint("/pomodoro ")      -> "<project> <intention>"
 *   argsHint("/pomodoro honk")  -> " <intention>"
 *   argsHint("/pomodoro honk x") -> null
 *   argsHint("hello")           -> null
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
    const hint = only.slice(typed.length) + spec.args.map((arg) => ` ${arg}`).join("");
    return hint === "" ? null : hint;
  }
  const spec = lookup(typed);
  if (!spec) return null;
  // A word still being typed counts as typed: the hint starts after it.
  const left = spec.args.slice(splitArgs(rest, spec.args.length).length);
  if (left.length === 0) return null;
  const afterSpace = /\s$/.test(rest);
  return (afterSpace ? "" : " ") + left.join(" ");
}

function lookup(name: string): CommandSpec | undefined {
  return Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
}

/** "/pomodoro <project> <intention>" */
function usage(name: string, spec: CommandSpec): string {
  return [`/${name}`, ...spec.args].join(" ");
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
