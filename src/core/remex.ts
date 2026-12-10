// What remex shows and what a typed line does. The screen reads the state
// through snapshot() and subscribe(), and sends each typed line to submit().

import { type Clock, type Day, dayOf } from "../shared/day.ts";
import type { Coach, TurnResult } from "./coach.ts";
import { type Command, parseInput } from "./commands.ts";
import { EXAMPLE_CONFIG, type ProjectName } from "./config.ts";
import { type FactsResult, type FactsState, nextFactsState } from "./facts.ts";
import type { ProjectView, Startup } from "./projects.ts";
import type { RepoSlug } from "./repo.ts";

/** One line of the chat. Each kind has its own label on screen, so color is never the only sign. */
export type ChatLine =
  | { kind: "you"; text: string }
  /** The coach's answer. It grows while the answer streams in. */
  | { kind: "coach"; text: string }
  | { kind: "error"; text: string }
  /** A message from remex itself, not from the coach. */
  | { kind: "note"; text: string };

export interface RemexState {
  readonly lines: readonly ChatLine[];
  /** In the order of the config file. */
  readonly projects: readonly ProjectView[];
  /** The GitHub facts of each project that has a GitHub repo. A project not in it is still being read. */
  readonly facts: ReadonlyMap<ProjectName, FactsState>;
  /** The remex day of the last read, for lines such as "due in 30 days". */
  readonly today: Day;
  /** How many coach turns run now: more than 0 means the coach is thinking. */
  readonly turnsRunning: number;
}

/** The state remex starts with: the projects, and what the chat says about the config. */
function startState(startup: Startup, today: Day): RemexState {
  const empty = { lines: [], projects: [], facts: new Map(), today, turnsRunning: 0 };
  switch (startup.kind) {
    case "ok":
      return { ...empty, projects: startup.projects };
    case "missing": {
      const line: ChatLine = {
          kind: "note",
          text: `No config file yet. Create '${startup.file}' with your projects, like this:\n\n${EXAMPLE_CONFIG}\n\nThen start remex again.`,
      };
      return { ...empty, lines: [line] };
    }
    case "invalid":
      return { ...empty, lines: [{ kind: "error", text: `cannot use '${startup.file}': ${startup.problem}` }] };
    default:
      return startup satisfies never;
  }
}

/** What remex asks of the program around it. Tests pass fakes. */
export interface Host {
  /** Leaves remex and gives the terminal back. */
  quit(): void;
  /** Reads one repo's facts from GitHub. */
  readFacts(repo: RepoSlug): Promise<FactsResult>;
  coach: Pick<Coach, "turn" | "transcript">;
  clock: Clock;
}

export class Remex {
  #state: RemexState;
  readonly #listeners = new Set<() => void>();
  readonly #host: Host;
  /** Aborted on quit: it stops a coach turn that still runs. */
  readonly #quitting = new AbortController();

  /**
   * Builds remex with today's conversation so far in the chat, then the start
   * lines, then `notes`, such as a bad REMEX_LOCALE.
   */
  static async start(host: Host, startup: Startup, notes: ChatLine[] = []): Promise<Remex> {
    const today = dayOf(host.clock.now());
    let earlier: ChatLine[];
    try {
      earlier = (await host.coach.transcript(today)).map((entry) => ({ kind: entry.from, text: entry.text }));
    } catch (err) {
      earlier = [{ kind: "error", text: `cannot read today's conversation: ${(err as Error).message}` }];
    }
    return new Remex(host, startup, earlier, notes);
  }

  private constructor(host: Host, startup: Startup, earlier: ChatLine[], notes: ChatLine[]) {
    this.#host = host;
    const state = startState(startup, dayOf(host.clock.now()));
    this.#state = { ...state, lines: [...earlier, ...state.lines, ...notes] };
  }

  /** The state now. A new object after each change, so React sees the change. */
  snapshot = (): RemexState => this.#state;

  /** Calls `listener` after each change. Returns the function that stops it. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Leaves remex, and stops a coach turn that still runs. */
  quit(): void {
    this.#quitting.abort();
    this.#host.quit();
  }

  /** Handles one line the user typed and sent with Enter. */
  submit(line: string): void {
    const input = parseInput(line);
    switch (input.kind) {
      case "chat":
        if (input.text !== "") void this.#talk(input.text);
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

  /**
   * Reads the facts of every project with a GitHub repo, all at the same time.
   * It never rejects: a failed read becomes a value on screen.
   */
  async refreshFacts(): Promise<void> {
    await Promise.all(this.#state.projects.map((project) => this.#refreshProject(project)));
  }

  async #refreshProject({ name, repo }: ProjectView): Promise<void> {
    if (repo.kind !== "github") return;
    // A read that throws, such as a bug in parsing, shows on screen like a failed read.
    const read = await this.#host.readFacts(repo.repo).catch((err): FactsResult => ({ ok: false, error: String(err) }));
    const now = this.#host.clock.now();
    const facts = new Map(this.#state.facts);
    facts.set(name, nextFactsState(this.#state.facts.get(name) ?? { kind: "reading" }, read, now));
    this.#set({ facts, today: dayOf(now) });
  }

  /** Sends one line to the coach. The chat shows it as the user's line. */
  async #talk(text: string): Promise<void> {
    const now = this.#host.clock.now();
    this.#add({ kind: "you", text });
    await this.#coachTurn((handlers) => this.#host.coach.turn({ day: dayOf(now), said: { text, at: now }, ...handlers }));
  }

  /**
   * Runs one coach turn and streams its answer into one coach line. While it
   * runs, the status bar says the coach is thinking. A failure shows as an
   * error line, unless remex is quitting.
   */
  async #coachTurn(
    run: (handlers: { onText: (text: string) => void; onReset: () => void; signal: AbortSignal }) => Promise<TurnResult>,
  ): Promise<void> {
    this.#set({ turnsRunning: this.#state.turnsRunning + 1 });
    // The index of this turn's coach line, once the first text arrived.
    let at: number | null = null;
    let answer = "";
    const onText = (piece: string) => {
      answer += piece;
      const line: ChatLine = { kind: "coach", text: answer };
      if (at === null) {
        at = this.#state.lines.length;
        this.#add(line);
      } else {
        this.#set({ lines: this.#state.lines.with(at, line) });
      }
    };
    // Narration before a tool call, such as "I'll read the file.", goes away.
    // It stays on screen until the next text replaces it.
    const onReset = () => {
      answer = "";
    };
    const result = await run({ onText, onReset, signal: this.#quitting.signal }).catch(
      (err): TurnResult => ({ ok: false, error: String(err) }),
    );
    this.#set({ turnsRunning: this.#state.turnsRunning - 1 });
    if (!result.ok && !this.#quitting.signal.aborted) {
      this.#add({ kind: "error", text: `the coach stopped: ${result.error}` });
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
    this.#set({ lines: [...this.#state.lines, line] });
  }

  #set(change: Partial<RemexState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}
