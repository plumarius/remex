// What remex shows and what a typed line does. The screen reads the state
// through snapshot() and subscribe(), and sends each typed line to submit().

import { type Command, parseInput } from "./commands.ts";

/** One line of the chat. Each kind has its own label on screen, so color is never the only sign. */
export type ChatLine = { kind: "you"; text: string } | { kind: "error"; text: string };

interface RemexState {
  readonly lines: readonly ChatLine[];
}

/** What remex asks of the program around it. */
interface Host {
  /** Leaves remex and gives the terminal back. */
  quit(): void;
}

export class Remex {
  #state: RemexState = { lines: [] };
  readonly #listeners = new Set<() => void>();
  readonly #host: Host;

  constructor(host: Host) {
    this.#host = host;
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
