// Every line the user types goes through parseInput. A line that starts with
// "/" is a command, and COMMANDS is the one table of commands.

/** A command that parsed, with its arguments. */
export type Command = { name: "quit" };

/** What a typed line means. */
export type Input =
  | { kind: "chat"; text: string }
  | { kind: "command"; command: Command }
  | { kind: "error"; message: string };

interface CommandSpec {
  /** Builds the command from the text after its name, or says what is wrong with it. */
  parse(rest: string): Exclude<Input, { kind: "chat" }>;
}

const COMMANDS: Record<string, CommandSpec> = {
  quit: {
    parse: () => ({ kind: "command", command: { name: "quit" } }),
  },
};

/** Whether remex takes `line` as a command, and not as chat: "  /quit" is one. */
export function isCommand(line: string): boolean {
  return line.trimStart().startsWith("/");
}

/**
 * What a typed line means:
 *
 *   parseInput("hello")  -> { kind: "chat", text: "hello" }
 *   parseInput("/quit")  -> { kind: "command", command: { name: "quit" } }
 *   parseInput("/foo")   -> { kind: "error", message: "unknown command '/foo'" }
 */
export function parseInput(line: string): Input {
  const text = line.trim();
  if (!isCommand(text)) return { kind: "chat", text };

  const [, name = "", rest = ""] = /^\/(\S*)\s*(.*)$/.exec(text) ?? [];
  const spec = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!spec) return { kind: "error", message: `unknown command '/${name}'` };

  return spec.parse(rest);
}
