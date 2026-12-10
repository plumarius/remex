// What remex shows and what a typed line does. The screen reads the state
// through snapshot() and subscribe(), and sends each typed line to submit().

import { type Command, parseInput } from "./commands.ts";
import { EXAMPLE_CONFIG } from "./config.ts";
import type { ProjectView, Startup } from "./projects.ts";

/** One line of the chat. Each kind has its own label on screen, so color is never the only sign. */
export type ChatLine =
  | { kind: "you"; text: string }
  | { kind: "error"; text: string }
  /** A message from remex itself, not from the coach. */
  | { kind: "note"; text: string };

interface RemexState {
  readonly lines: readonly ChatLine[];
  /** In the order of the config file. */
  readonly projects: readonly ProjectView[];
}

/** The state remex starts with: the projects, and what the chat says about the config. */
function startState(startup: Startup): RemexState {
  switch (startup.kind) {
    case "ok":
      return { lines: [], projects: startup.projects };
    case "missing": {
      const line: ChatLine = {
          kind: "note",
          text: `No config file yet. Create '${startup.file}' with your projects, like this:\n\n${EXAMPLE_CONFIG}\n\nThen start remex again.`,
      };
      return { lines: [line], projects: [] };
    }
    case "invalid":
      return { lines: [{ kind: "error", text: `cannot use '${startup.file}': ${startup.problem}` }], projects: [] };
    default:
      return startup satisfies never;
  }
}

/** What remex asks of the program around it. */
interface Host {
  /** Leaves remex and gives the terminal back. */
  quit(): void;
}

export class Remex {
  #state: RemexState;
  readonly #listeners = new Set<() => void>();
  readonly #host: Host;

  constructor(host: Host, startup: Startup) {
    this.#host = host;
    this.#state = startState(startup);
  }

  /** The state now. A new object after each change, so React sees the change. */
  snapshot = (): RemexState => this.#state;

  /** Calls `listener` after each change. Returns the function that stops it. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Leaves remex. */
  quit(): void {
    this.#host.quit();
  }

  /** Handles one line the user typed and sent with Enter. */
  submit(line: string): void {
    const input = parseInput(line);
    switch (input.kind) {
      case "chat":
        if (input.text !== "") this.#add({ kind: "you", text: input.text });
        return;
      case "error":
        this.#add({ kind: "error", text: input.message });
        return;
      case "command":
        this.#run(input.command);
        return;
      default:
        return input satisfies never;
    }
  }

  #run(command: Command): void {
    switch (command.name) {
      case "quit":
        this.quit();
        return;
      default:
        return command.name satisfies never;
    }
  }

  #add(line: ChatLine): void {
    this.#state = { ...this.#state, lines: [...this.#state.lines, line] };
    for (const listener of this.#listeners) listener();
  }
}
