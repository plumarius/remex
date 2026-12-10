// What remex shows and what a typed line does. The screen reads the state
// through snapshot() and subscribe(), and sends each typed line to submit().

import { type Clock, type Day, dayOf } from "../shared/day.ts";
import type { Coach, TurnResult } from "./coach.ts";
import { factsBlock, type Message } from "./coachMessages.ts";
import { projectFile } from "./files.ts";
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
  coach: Pick<Coach, "turn" | "transcript" | "dayStatus" | "setDayStatus" | "lastDayFile" | "hasFile">;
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
    let earlier: ChatLine[];
    try {
      const entries = await host.coach.transcript(dayOf(host.clock.now()));
      earlier = entries.map((entry) => ({ kind: entry.from, text: entry.text }));
    } catch (err) {
      earlier = [{ kind: "error", text: `cannot read today's conversation: ${(err as Error).message}` }];
    }
    return new Remex(host, startup, [...earlier, ...notes]);
  }

  /** The greeting that runs now, if any: a typed line waits for it. */
  #greeting: Promise<void> | null = null;

  /** `lines` show before the start lines, such as today's conversation so far. */
  private constructor(host: Host, startup: Startup, lines: ChatLine[]) {
    this.#host = host;
    const state = startState(startup, dayOf(host.clock.now()));
    this.#state = { ...state, lines: [...lines, ...state.lines] };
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

  /**
   * Reads the facts, then the coach speaks first: the opening of the day, or
   * a short welcome back when the day is already open. A line typed in the
   * meantime waits for it.
   */
  open(): Promise<void> {
    return this.#greet({ first: () => this.refreshFacts(), atStart: true });
  }

  /**
   * The coach opens the day, unless it is open. An opening that failed runs
   * again before the next typed line, and a day that starts at 4:00 while
   * remex runs gets its own opening. Only a start gets a welcome back.
   */
  #greet({ first = async () => {}, atStart = false } = {}): Promise<void> {
    this.#greeting ??= (async () => {
      await first();
      // Nothing to open with no projects, such as with no config.
      const [firstProject] = this.#state.projects;
      if (firstProject === undefined) return;
      const coach = this.#host.coach;
      const at = this.#host.clock.now();
      const day = dayOf(at);
      const facts = this.#factsBlock();
      if ((await coach.dayStatus(day)) === "new") {
        const destination = { project: firstProject.name, exists: await coach.hasFile(projectFile(firstProject.name)) };
        const result = await this.#coachTurn({
          kind: "opening",
          at,
          facts,
          lastDay: await coach.lastDayFile(day),
          destination,
        });
        if (result.ok) await coach.setDayStatus(day, "open");
      } else if (atStart) {
        await this.#coachTurn({ kind: "welcome back", at, facts });
      }
    })().finally(() => {
      this.#greeting = null;
    });
    return this.#greeting;
  }

  /** Sends one line to the coach. The chat shows it as the user's line. */
  async #talk(text: string): Promise<void> {
    const at = this.#host.clock.now();
    this.#add({ kind: "you", text });
    await this.#greet();
    await this.#coachTurn({ kind: "you", text, at, facts: this.#factsBlock() });
  }

  /** The facts block as of now, for the coach. */
  #factsBlock(): string {
    const { projects, facts, today } = this.#state;
    return factsBlock({ projects, facts, today });
  }

  /**
   * Runs one coach turn and streams its answer into one coach line. While it
   * runs, the status bar says the coach is thinking. A failure shows as an
   * error line, unless remex is quitting.
   */
  async #coachTurn(message: Message): Promise<TurnResult> {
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
    const result = await this.#host.coach
      .turn({ message, onText, onReset, signal: this.#quitting.signal })
      .catch(
      (err): TurnResult => ({ ok: false, error: String(err) }),
    );
    this.#set({ turnsRunning: this.#state.turnsRunning - 1 });
    if (!result.ok && !this.#quitting.signal.aborted) {
      this.#add({ kind: "error", text: `the coach stopped: ${result.error}` });
    }
    return result;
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
