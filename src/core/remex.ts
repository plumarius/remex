// What remex shows and what a typed line does. The screen reads the state
// through snapshot() and subscribe(), and sends each typed line to submit().

import { type Clock, clockTime, type Day, dayOf, dayRange, daysBefore, daysBetween, withinDays } from "../shared/day.ts";
import { awayFactsBlock, closeFactsBlock, leftOpenSummary, type ProjectDay, weekFactsBlock } from "./closeFacts.ts";
import { type Coach, isReturn, talked, type TurnResult } from "./coach.ts";
import { type Away, factsBlock, issuesList, type LeftOpen, type Message } from "./coachMessages.ts";
import { dayFile, isClosed, NOW_FILE, nowStep, partOf, projectFile } from "./files.ts";
import type { DayWorkResult } from "./github.ts";
import { type Command, parseInput } from "./commands.ts";
import { EXAMPLE_CONFIG, type PomodoroSettings, type ProjectName } from "./config.ts";
import { type Attention, type GitHubAttention, type LocalWork, type MainCi, type OpenPulls, type Read, settled } from "./attention.ts";
import { currentMilestone, type FactsResult, type FactsState, type MilestoneIssues, nextFactsState } from "./facts.ts";
import {
  catchUp,
  durationLine,
  FOCUS_DAYS,
  lookback,
  type PomodoroEntry,
  type RecentFocus,
  recentFocus,
  startWork,
  stop,
  type Timer,
  type TimerEvent,
  type Work,
} from "./pomodoro.ts";
import type { PomodoroStore } from "./pomodoroStore.ts";
import { type CurrentProjectStore, otherProjectNamedFirst, startingProject } from "./currentProject.ts";
import { type InputHistoryStore, remember } from "./inputHistory.ts";
import { notificationFor, type SendNotification } from "./notify.ts";
import { type ProjectView, settingsOf, type Startup } from "./projects.ts";
import {
  type CheckedProposal,
  checkProposal,
  createdNews,
  createItems,
  errorNews,
  type GitHubItem,
  type NewIssue,
  type NewMilestone,
  type OpenMilestone,
  type Proposal,
  type ProposalItem,
  type ProposalStore,
  proposalText,
} from "./proposal.ts";
import { type RepoSlug, repoNote } from "./repo.ts";

/** One line of the chat. Each kind has its own label on screen, so color is never the only sign. */
export type ChatLine =
  | { kind: "you"; text: string }
  /**
   * The coach's answer, in markdown. It grows while the answer streams in, and
   * `streaming` is set until the turn ends.
   */
  | { kind: "coach"; text: string; streaming?: true }
  | { kind: "error"; text: string }
  /** A message from remex itself, not from the coach. */
  | { kind: "note"; text: string };

export interface RemexState {
  readonly lines: readonly ChatLine[];
  /** In the order of the config file. */
  readonly projects: readonly ProjectView[];
  /** The GitHub facts of each project that has a GitHub repo. A project not in it is still being read. */
  readonly facts: ReadonlyMap<ProjectName, FactsState>;
  /** What needs attention in each project whose path is a git clone, from the last read. Only the coach sees it. */
  readonly attention: ReadonlyMap<ProjectName, Attention>;
  /**
   * The open issues of each project's current milestone, from the last read,
   * or null for a project with no milestone. Only the coach sees them.
   */
  readonly issues: ReadonlyMap<ProjectName, Read<MilestoneIssues | null>>;
  /** The remex day of the last read, for lines such as "due in 30 days". */
  readonly today: Day;
  /** How many coach turns run now: more than 0 means the coach is thinking. */
  readonly turnsRunning: number;
  /** The pomodoro or break that runs now. */
  readonly timer: Timer;
  /** The time of the last tick, for the countdown. */
  readonly now: Date;
  /** The finished and cut pomodoros of `day`, as the record holds them. */
  readonly pomodoros: { readonly day: Day; readonly entries: readonly PomodoroEntry[] };
  /** The lines the user sent, oldest first, for Up and Down in the input. */
  readonly history: readonly string[];
  /** The project the user works on now. Null only when the config has no projects. */
  readonly current: ProjectName | null;
}

/** The state remex starts with: the projects, and what the chat says about the config. */
/** `saved` is the current project as current-project.json holds it. */
function startState(startup: Startup, now: Date, saved: string | null): RemexState {
  const today = dayOf(now);
  const empty = {
    lines: [],
    projects: [],
    facts: new Map(),
    attention: new Map(),
    issues: new Map(),
    today,
    turnsRunning: 0,
    timer: { kind: "idle" } as const,
    now,
    pomodoros: { day: today, entries: [] },
    history: [],
    current: null,
  };
  switch (startup.kind) {
    case "ok":
      return { ...empty, projects: startup.projects, current: startingProject([saved], startup.projects) };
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
  /** Reads CI on one repo's default branch. */
  readMainCi(repo: RepoSlug): Promise<Read<MainCi>>;
  /** Reads one repo's open pull requests. */
  readPulls(repo: RepoSlug): Promise<Read<OpenPulls>>;
  /** Reads the open issues of one repo's milestone with the number `milestone`. */
  readMilestoneIssues(repo: RepoSlug, milestone: number): Promise<Read<MilestoneIssues>>;
  /** Reads the changes not committed and the commits not pushed in the git clone at `clone`, a path. */
  readLocalWork(clone: string): Promise<Read<LocalWork>>;
  /** Reads what happened in one repo from `from` to `to`, against the milestone with that number. */
  readDayWork(repo: RepoSlug, range: { milestone: number | null; from: Date; to: Date }): Promise<DayWorkResult>;
  /** Creates a milestone in one repo, and gives its number. */
  createMilestone(repo: RepoSlug, milestone: NewMilestone): Promise<Read<number>>;
  /** Creates an issue in one repo, and gives its number. */
  createIssue(repo: RepoSlug, issue: NewIssue): Promise<Read<number>>;
  proposals: Pick<ProposalStore, "read" | "write" | "remove">;
  coach: Pick<
    Coach,
    "turn" | "transcript" | "transcriptDays" | "dayStatus" | "setDayStatus" | "lastDayFile" | "hasFile" | "readFile" | "fileChanged"
  >;
  pomodoros: Pick<PomodoroStore, "entries" | "days" | "record" | "running" | "saveRunning">;
  history: Pick<InputHistoryStore, "read" | "save">;
  current: Pick<CurrentProjectStore, "read" | "save">;
  /** Asks the terminal to show a desktop notification. */
  notify: SendNotification;
  clock: Clock;
}

/**
 * A proposal file during a /create: what remex last read or wrote in it (null
 * once remex removed it), or a new proposal the coach wrote meanwhile.
 */
type ProposalFile = { kind: "ours"; text: string | null } | { kind: "replaced" };

/** How often a running timer saves the time remex last ran, for a restart after a crash. */
const SEEN_EVERY_MS = 60_000;
/** How long a quit waits for the pomodoro writes. */
const QUIT_WAIT_MS = 1000;

/** Days since the last day with remex from which the opening first says what moved meanwhile. A normal weekend stays under it. */
const AWAY_DAYS = 3;

export class Remex {
  #state: RemexState;
  readonly #listeners = new Set<() => void>();
  readonly #host: Host;
  /** Aborted on quit: it stops a coach turn that still runs. */
  readonly #quitting = new AbortController();
  readonly #pomodoro: PomodoroSettings;
  /** The pomodoro file writes, one after another, so they land in order. */
  #writing: Promise<void> = Promise.resolve();
  /** When running.json was last saved, in milliseconds. */
  #savedAt = 0;
  /** The error of the last read of the recent focus, already in the chat, or null when it worked. */
  #focusError: string | null = null;
  /**
   * The list of open issues the coach got last, from issuesList, or null for
   * none since remex started. The coach keeps its conversation all day, so a
   * message carries the current project's list only when it differs: after a
   * switch to another project, or after a refresh that changed it.
   */
  #issuesHeard: string | null = null;
  /**
   * The projects the coach heard about as the current project, on this
   * remex day: the one of the opening, then each project that a typed line
   * comes from after a switch. The first line from a project not in it tells
   * the coach to look for its destination. Starts again at each opening.
   */
  #projectsHeard = new Set<ProjectName>();
  /**
   * Each project's proposal file as remex last read it, and what it found in
   * it. A good one was shown when remex read that text: /create creates it,
   * and not what the file holds later.
   */
  readonly #proposals = new Map<ProjectName, { text: string; checked: CheckedProposal }>();
  /** What the coach hears with the next message, such as a /create. */
  #news: string[] = [];
  /** The proposal work, one after another: a check, a /create, a /drop. */
  #proposalWork: Promise<void> = Promise.resolve();
  /** The last coach turn started: the next one waits for it. */
  #lastTurn: Promise<unknown> = Promise.resolve();

  /**
   * Builds remex with today's conversation so far in the chat, then the start
   * lines. A pomodoro that ran when remex stopped goes on, or is recorded.
   */
  static async start(host: Host, startup: Startup): Promise<Remex> {
    let earlier: ChatLine[];
    // A transcript that cannot be read is not a return: no welcome back.
    let returning = false;
    try {
      const now = host.clock.now();
      const entries = await host.coach.transcript(dayOf(now));
      earlier = entries.map((entry) => ({ kind: entry.from, text: entry.text }));
      returning = isReturn(entries, now);
    } catch (err) {
      earlier = [{ kind: "error", text: `cannot read today's conversation: ${(err as Error).message}` }];
    }
    let history: readonly string[] = [];
    try {
      history = await host.history.read();
    } catch (err) {
      earlier.push({ kind: "error", text: `cannot read the input history: ${(err as Error).message}` });
    }
    let saved: string | null = null;
    try {
      saved = await host.current.read();
    } catch (err) {
      earlier.push({ kind: "error", text: `cannot read the current project: ${(err as Error).message}` });
    }
    const remex = new Remex(host, startup, earlier, { history, saved, returning });
    await remex.#restorePomodoro();
    return remex;
  }

  /** Whether this start comes after time away from a day already open: it gets a welcome back (see isReturn). */
  readonly #returning: boolean;
  /** The greeting that runs now, if any: a typed line waits for it. */
  #greeting: Promise<void> | null = null;
  /** Settles when every coach turn started so far has ended. */
  #turnsDone: Promise<unknown> = Promise.resolve();

  /** `lines` show before the start lines, such as today's conversation so far. */
  private constructor(
    host: Host,
    startup: Startup,
    lines: ChatLine[],
    { history, saved, returning }: { history: readonly string[]; saved: string | null; returning: boolean },
  ) {
    this.#host = host;
    this.#returning = returning;
    this.#pomodoro = settingsOf(startup).pomodoro;
    const state = startState(startup, host.clock.now(), saved);
    this.#state = { ...state, lines: [...lines, ...state.lines], history };
  }

  /** The state now. A new object after each change, so React sees the change. */
  snapshot = (): RemexState => this.#state;

  /** Calls `listener` after each change. Returns the function that stops it. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /**
   * Leaves remex, and stops a coach turn that still runs. A running pomodoro
   * is saved first, so a restart knows when remex stopped.
   */
  quit(): void {
    this.#quitting.abort();
    if (this.#state.timer.kind !== "idle") this.#saveTimer(this.#state.timer, this.#host.clock.now());
    // A write that hangs, such as on a lost network folder, must not keep remex open.
    // A /create that runs gets the same time to clean up its proposal file.
    const waited = new Promise((done) => setTimeout(done, QUIT_WAIT_MS));
    void Promise.race([Promise.all([this.#writing, this.#proposalWork]), waited]).then(() => this.#host.quit());
  }

  /** Handles one line the user typed and sent with Enter. */
  submit(line: string): void {
    this.#remember(line);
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
   * Reads the facts of every project with a GitHub repo, and the local work
   * of every git clone, all at the same time. It never rejects: a failed read becomes a value on screen.
   */
  async refreshFacts(): Promise<void> {
    await Promise.all(this.#state.projects.map((project) => this.#refreshProject(project)));
  }

  async #refreshProject({ name, repo }: ProjectView): Promise<void> {
    if (repo.kind === "problem") return;
    // Each part of what needs attention is its own read, and fails on its own.
    const [github, local] = await Promise.all([
      repo.kind === "github" ? this.#readGitHub(repo.repo) : null,
      settled(this.#host.readLocalWork(repo.path)),
    ]);
    const now = this.#host.clock.now();
    const facts = new Map(this.#state.facts);
    if (github !== null) facts.set(name, nextFactsState(this.#state.facts.get(name) ?? { kind: "reading" }, github.read, now));
    const attention = new Map(this.#state.attention).set(name, { github: github?.needs ?? null, local });
    const issues = new Map(this.#state.issues);
    if (github !== null) issues.set(name, github.list);
    this.#set({ facts, attention, issues, today: dayOf(now) });
  }

  /** One repo's facts, what needs attention on GitHub, and the open issues of its milestone. */
  async #readGitHub(slug: RepoSlug): Promise<{ read: FactsResult; needs: GitHubAttention; list: Read<MilestoneIssues | null> }> {
    // A read that throws, such as a bug in parsing, shows on screen like a failed read.
    const reading = this.#host.readFacts(slug).catch((err): FactsResult => ({ ok: false, error: String(err) }));
    const [read, ci, pulls, list] = await Promise.all([
      reading,
      settled(this.#host.readMainCi(slug)),
      settled(this.#host.readPulls(slug)),
      this.#readIssues(slug, reading),
    ]);
    return { read, needs: { ci, pulls }, list };
  }

  /**
   * The open issues of the milestone that `reading` finds. When the facts
   * cannot be read, the milestone is not known: the list fails with their
   * error, and no milestone of an older read stands in.
   */
  async #readIssues(repo: RepoSlug, reading: Promise<FactsResult>): Promise<Read<MilestoneIssues | null>> {
    const read = await reading;
    if (!read.ok) return read;
    const milestone = currentMilestone(read.facts.openMilestones);
    if (milestone === null) return { ok: true, value: null };
    return settled(this.#host.readMilestoneIssues(repo, milestone.number));
  }

  /**
   * Reads the facts, then the coach speaks first: the opening of the day, or
   * a short welcome back when the developer comes back to a day already open
   * (see isReturn). A line typed in the meantime waits for it.
   */
  async open(): Promise<void> {
    await this.#greet({ first: () => this.refreshFacts(), atStart: true });
    // Shown at start, unless the end of the opening already showed it.
    const project = this.#currentProject();
    if (project !== null) await this.#proposalTask("read the proposal", () => this.#checkProposal(project, { show: "when new" }));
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
      const current = this.#state.current;
      if (current === null) return;
      const coach = this.#host.coach;
      const at = this.#host.clock.now();
      const day = dayOf(at);
      const isNew = (await coach.dayStatus(day)) === "new";
      // A start on a day already open: the coach heard about this project
      // earlier today, in the same conversation.
      if (!isNew && atStart) this.#projectsHeard.add(current);
      // On a day already open, only a start after time away gets a welcome back.
      if (!isNew && !(atStart && this.#returning)) return;
      const facts = await this.#factsBlock(day);
      if (isNew) {
        const destination = { project: current, exists: await coach.hasFile(projectFile(current)) };
        const lastUsed = await this.#lastDayUsed(day);
        const [leftOpen, away] = await Promise.all([this.#leftOpen(lastUsed), this.#away({ lastUsed, today: day, at })]);
        const issues = this.#issuesNow();
        const result = await this.#coachTurn({
          kind: "opening",
          at,
          facts,
          issues,
          lastDay: await coach.lastDayFile(day),
          destination,
          leftOpen,
          away,
        });
        if (result.ok) {
          this.#issuesHeard = issues;
          // A new day is a new conversation.
          this.#projectsHeard = new Set([current]);
          await coach.setDayStatus(day, "open");
        }
        // Offered once: a yes closes it in its file, a no ends it.
        if (result.ok && leftOpen !== null) await coach.setDayStatus(leftOpen.day, "close offered");
      } else {
        await this.#coachTurn({ kind: "welcome back", at, facts });
      }
    })().finally(() => {
      this.#greeting = null;
    });
    return this.#greeting;
  }

  /** Sends one line to the coach. The chat shows it as the user's line. */
  #talk(text: string): Promise<void> {
    const at = this.#host.clock.now();
    this.#add({ kind: "you", text });
    const talk = (async () => {
      await this.#greet();
      const facts = await this.#factsBlock(dayOf(at));
      const list = this.#issuesNow();
      const issues = list === this.#issuesHeard ? null : list;
      // Marked at once, so a line typed during this turn does not send it again.
      if (issues !== null) this.#issuesHeard = issues;
      const current = this.#state.current;
      const newProject = current === null || this.#projectsHeard.has(current) ? null : current;
      if (newProject !== null) this.#projectsHeard.add(newProject);
      const result = await this.#coachTurn({ kind: "you", text, at, facts, issues, newProject });
      // What the coach did not get goes with the next message.
      if (!result.ok) {
        if (this.#issuesHeard === issues) this.#issuesHeard = null;
        if (newProject !== null) this.#projectsHeard.delete(newProject);
      }
    })();
    // Counted at once, though its turn starts after the greeting: a /close
    // typed right after it must wait for it.
    this.#turnsDone = Promise.all([this.#turnsDone, talk]);
    return talk;
  }

  /**
   * /close: reads the facts of the day, then the coach closes it with the
   * developer. The opening, if the day still needs one, comes first.
   */
  async #close(): Promise<void> {
    if (this.#state.projects.length === 0) {
      this.#add({ kind: "error", text: "no projects in the config: there is no day to close" });
      return;
    }
    const at = this.#host.clock.now();
    const day = dayOf(at);
    this.#add({ kind: "note", text: `closing the day ${day}: reading the pomodoros and GitHub...` });
    // The turns before it may still save the plan: read the day's file after them.
    // A day not opened yet is closed without its opening, which would ask for a plan.
    await Promise.all([this.#turnsDone, this.#greeting, this.refreshFacts()]);
    let message: Message;
    try {
      message = await this.#closeMessage(day, at);
    } catch (err) {
      this.#add({ kind: "error", text: `cannot close the day: ${(err as Error).message}` });
      return;
    }
    const result = await this.#coachTurn(message);
    if (result.ok && (await this.#host.coach.dayStatus(day)) === "new") await this.#host.coach.setDayStatus(day, "open");
  }

  /** /week: reads the last 7 days, then the coach shows what moved in them. */
  async #week(): Promise<void> {
    if (this.#state.projects.length === 0) {
      this.#add({ kind: "error", text: "no projects in the config: there is no week to show" });
      return;
    }
    const at = this.#host.clock.now();
    const today = dayOf(at);
    const from = daysBefore(today, FOCUS_DAYS - 1);
    this.#add({ kind: "note", text: `reading the 7 days from ${from} to ${today}: the pomodoros and GitHub...` });
    await this.refreshFacts();
    let message: Message;
    try {
      const { pomodoros } = this.#host;
      const days = (await pomodoros.days()).filter((day) => withinDays(day, today, FOCUS_DAYS));
      const [entries, github] = await Promise.all([
        Promise.all(days.map((day) => pomodoros.entries(day))).then((all) => all.flat()),
        this.#readDayGithub({ projects: this.#state.projects, from: dayRange(from).from, to: dayRange(today).to }),
      ]);
      for (const [name, project] of github) {
        if (project.kind === "read" && !project.work.ok) {
          this.#add({ kind: "error", text: `cannot read the 7 days of ${name} from GitHub: ${project.work.error}` });
        }
      }
      const running = this.#state.timer;
      const timer = running.kind === "work" ? running : ({ kind: "idle" } as const);
      const weekFacts = weekFactsBlock({ from, to: today, projects: this.#state.projects, entries, github, timer });
      message = { kind: "week", at, facts: await this.#factsBlock(today), from, weekFacts };
    } catch (err) {
      this.#add({ kind: "error", text: `cannot read the last 7 days: ${(err as Error).message}` });
      return;
    }
    await this.#coachTurn(message);
  }

  /** The close message for `day`. */
  async #closeMessage(day: Day, at: Date): Promise<Message> {
    const file = await this.#host.coach.readFile(dayFile(day));
    const dayFacts = await this.#dayFacts(day, file);
    return { kind: "close", at, facts: await this.#factsBlock(dayOf(at)), day, dayFacts, closed: file !== null && isClosed(file) };
  }

  /** The facts of `day`, from its pomodoros, its GitHub work, and its `file`. */
  async #dayFacts(day: Day, file: string | null): Promise<string> {
    const { from, to } = dayRange(day);
    const [entries, github] = await Promise.all([this.#host.pomodoros.entries(day), this.#readDayGithub({ projects: this.#state.projects, from, to })]);
    const plan = file === null ? null : partOf(file, "Plan");
    const energy = file === null ? null : partOf(file, "Energy");
    for (const [name, project] of github) {
      if (project.kind === "read" && !project.work.ok) {
        this.#add({ kind: "error", text: `cannot read ${day} of ${name} from GitHub: ${project.work.error}` });
      }
    }
    // A pomodoro that runs now belongs to the day it started in.
    const running = this.#state.timer;
    const timer = running.kind === "work" && dayOf(running.start) === day ? running : ({ kind: "idle" } as const);
    return closeFactsBlock({ day, projects: this.#state.projects, entries, github, plan, energy, timer });
  }

  /**
   * The most recent day before `today` that remex was used on, with
   * pomodoros or a conversation, or null. A failed read is reported, and
   * then counts as no such day.
   */
  async #lastDayUsed(today: Day): Promise<Day | null> {
    const { coach, pomodoros } = this.#host;
    try {
      const [withPomodoros, withTalk] = await Promise.all([pomodoros.days(), coach.transcriptDays()]);
      return [...withPomodoros, ...withTalk].filter((d) => d < today).sort().at(-1) ?? null;
    } catch (err) {
      this.#add({ kind: "error", text: `cannot look for the last day with remex: ${(err as Error).message}` });
      return null;
    }
  }

  /**
   * The last day used, `day`, when it was never closed and not offered yet.
   * Only that one day: a day without remex is a pause, never mentioned, and
   * older open days are not dug up. A failed read means no offer.
   */
  async #leftOpen(day: Day | null): Promise<LeftOpen | null> {
    const { coach, pomodoros } = this.#host;
    try {
      if (day === null || (await coach.dayStatus(day)) === "close offered") return null;
      const file = await coach.readFile(dayFile(day));
      if (file !== null && isClosed(file)) return null;
      const [entries, transcript, dayFacts] = await Promise.all([
        pomodoros.entries(day),
        coach.transcript(day),
        this.#dayFacts(day, file),
      ]);
      return { day, summary: leftOpenSummary(entries, talked(transcript)), dayFacts };
    } catch (err) {
      this.#add({ kind: "error", text: `cannot look for a day left open: ${(err as Error).message}` });
      return null;
    }
  }

  /**
   * What moved on GitHub since the last day used, when it was AWAY_DAYS or
   * more before `today`: from the end of that day until `at`.
   */
  async #away({ lastUsed, today, at }: { lastUsed: Day | null; today: Day; at: Date }): Promise<Away | null> {
    if (lastUsed === null || daysBetween(lastUsed, today) < AWAY_DAYS) return null;
    // Only the current project: the others wait until the developer picks them.
    const projects = this.#state.projects.filter((project) => project.name === this.#state.current);
    const github = await this.#readDayGithub({ projects, from: dayRange(lastUsed).to, to: at });
    for (const [name, project] of github) {
      if (project.kind === "read" && !project.work.ok) {
        this.#add({ kind: "error", text: `cannot read what moved in ${name} since ${lastUsed} on GitHub: ${project.work.error}` });
      }
    }
    return { facts: awayFactsBlock({ lastDay: lastUsed, today, projects, github }) };
  }

  /** What each of `projects` did on GitHub from `from` to `to`, all read at the same time. A failed read is a value. */
  async #readDayGithub({ projects, from, to }: { projects: readonly ProjectView[]; from: Date; to: Date }): Promise<Map<ProjectName, ProjectDay>> {
    const days = await Promise.all(
      projects.map(async ({ name, repo }): Promise<[ProjectName, ProjectDay]> => {
        if (repo.kind !== "github") return [name, { kind: "no repo", note: repoNote(repo) }];
        // The current milestone is the one of the last facts read.
        const facts = this.#state.facts.get(name);
        const current = facts?.kind === "known" ? currentMilestone(facts.facts.openMilestones) : undefined;
        const milestone = current === undefined ? "unknown" : current === null ? "none" : { title: current.title };
        const work = await this.#host
          .readDayWork(repo.repo, { milestone: current?.number ?? null, from, to })
          .catch((err): DayWorkResult => ({ ok: false, error: String(err) }));
        return [name, { kind: "read", milestone, work }];
      }),
    );
    return new Map(days);
  }

  /** The current project's list of open issues for the coach, from the last read. */
  #issuesNow(): string | null {
    const { current, issues } = this.#state;
    return current === null ? null : issuesList(current, issues.get(current));
  }

  /**
   * The facts block as of now, for the coach. `today` is the day of the
   * message: right after 4:00 the state may still show the day before.
   */
  async #factsBlock(today: Day): Promise<string> {
    const [focus, nowChanged] = await Promise.all([this.#readFocus(today), this.#nowChanged()]);
    const { projects, facts, attention, current } = this.#state;
    return factsBlock({ projects, facts, attention, focus, today, current, nowChanged });
  }

  /** When now.md last changed, or null when it is not there or cannot be read: the coach then gets no line about it. */
  async #nowChanged(): Promise<Date | null> {
    try {
      return await this.#host.coach.fileChanged(NOW_FILE);
    } catch (err) {
      this.#add({ kind: "error", text: `cannot read when '${NOW_FILE}' changed: ${(err as Error).message}` });
      return null;
    }
  }

  /**
   * Each project's recent focus on `today`, read from the record each time,
   * after the pomodoro saves before it, so it holds every finished pomodoro.
   * The one that runs now is not in it yet. Null when it cannot be read: the
   * chat shows why, once until a read works again, and the next message reads
   * it again.
   */
  async #readFocus(today: Day): Promise<Map<ProjectName, RecentFocus> | null> {
    try {
      await this.#writing;
      const { pomodoros } = this.#host;
      const days = lookback(await pomodoros.days(), today);
      const focus = recentFocus(await Promise.all(days.map(async (day) => ({ day, entries: await pomodoros.entries(day) }))), today);
      this.#focusError = null;
      return focus;
    } catch (err) {
      const text = `cannot read the pomodoros of the last days: ${(err as Error).message}`;
      if (text !== this.#focusError) this.#add({ kind: "error", text });
      this.#focusError = text;
      return null;
    }
  }

  /**
   * Runs one coach turn after the turns before it, and streams its answer
   * into one coach line. While it waits and runs, the status bar says the
   * coach is thinking. A failure shows as an error line, unless remex is
   * quitting.
   *
   * The news goes with the turn when it starts, after the proposal work
   * before it: the check at the end of the turn before, or a /create. A turn
   * that fails gives its news back for the next one.
   */
  #coachTurn(message: Message): Promise<TurnResult> {
    this.#set({ turnsRunning: this.#state.turnsRunning + 1 });
    // The project the message's facts name as current: its proposal is the
    // one the coach writes, though the developer may pick another before
    // the turn starts or ends.
    const project = this.#currentProject();
    const before = this.#lastTurn;
    const turn = (async () => {
      await before;
      await this.#proposalWork;
      const news = this.#news.splice(0);
      const result = await this.#runCoachTurn({ message, news, project });
      if (!result.ok) this.#news.unshift(...news);
      return result;
    })();
    this.#lastTurn = turn.catch(() => {});
    this.#turnsDone = Promise.all([this.#turnsDone, turn]);
    return turn;
  }

  async #runCoachTurn({ message, news, project }: { message: Message; news: readonly string[]; project: ProjectView | null }): Promise<TurnResult> {
    // The index of this turn's coach line, once the first text arrived.
    let at: number | null = null;
    let answer = "";
    const onText = (piece: string) => {
      answer += piece;
      const line: ChatLine = { kind: "coach", text: answer, streaming: true };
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
      .turn({ message, news, onText, onReset, signal: this.#quitting.signal })
      .catch(
      (err): TurnResult => ({ ok: false, error: String(err) }),
    );
    // The answer is complete: the screen draws it as a finished document.
    const { lines } = this.#state;
    this.#set({
      turnsRunning: this.#state.turnsRunning - 1,
      lines: at === null ? lines : lines.with(at, { kind: "coach", text: lines[at]?.text ?? "" }),
    });
    if (!result.ok && !this.#quitting.signal.aborted) {
      this.#add({ kind: "error", text: `the coach stopped: ${result.error}` });
    }
    // The coach may have written a proposal in this turn, even one that failed.
    if (!this.#quitting.signal.aborted && project !== null) void this.#proposalTask("read the proposal", () => this.#checkProposal(project, { show: "when new" }));
    return result;
  }

  #run(command: Command): void {
    switch (command.name) {
      case "quit":
        this.quit();
        return;
      case "pomodoro":
        if (command.intention === null) void this.#startPomodoroOnNow();
        else this.#startPomodoro(command.intention);
        return;
      case "project":
        this.selectProject(command.project);
        return;
      case "stop":
        this.#stopTimer();
        return;
      case "close":
        void this.#close();
        return;
      case "week":
        void this.#week();
        return;
      case "create":
        void this.#proposalTask("create the proposal", () => this.#create());
        return;
      case "drop":
        void this.#proposalTask("drop the proposal", () => this.#drop());
        return;
      default:
        return command satisfies never;
    }
  }

  /**
   * Moves the timer to the time now: work that reached its end is recorded,
   * and its break starts. index.tsx calls it once a second. The end of work
   * and of a break shows a desktop notification, unless the config turns them
   * off. A restart and /stop show none: the user is looking at remex then.
   */
  tick(): void {
    const events = this.#catchUp(this.#state.timer, this.#state.now, this.#host.clock.now());
    // Work and its break can end in one tick, such as with a 1 minute break
    // after a stall. Many terminals show only the newest banner: send that one.
    // The chat has a line for each.
    const last = events.at(-1);
    if (!this.#pomodoro.notifications || last === undefined) return;
    const { title, body } = notificationFor(last);
    // A terminal that cannot show it says false: the chat line still says it.
    this.#host.notify(body, title);
  }

  /** Moves `before`, as remex last saw it at `seen`, to `now`, and saves what changed. */
  #catchUp(before: Timer, seen: Date, now: Date): TimerEvent[] {
    const { timer, done, events } = catchUp({ timer: before, seen, now, lengths: this.#pomodoro });
    if (done) {
      this.#record(done);
      if (done.cut) this.#add({ kind: "note", text: `the pomodoro was cut while remex was not running: ${minutesLine(done)}.` });
    }
    for (const event of events) this.#add({ kind: "note", text: eventLine(event, timer) });
    const day = dayOf(now);
    // A new day starts at 4:00: the sidebar shows that day.
    if (day !== this.#state.today) this.#set({ today: day });
    if (day !== this.#state.pomodoros.day) this.#loadPomodoros(now);
    // With nothing running, nothing on screen changes.
    if (before.kind === "idle" && timer.kind === "idle") return events;
    this.#set({ timer, now });
    if (timer.kind !== before.kind || (timer.kind !== "idle" && now.getTime() - this.#savedAt >= SEEN_EVERY_MS)) {
      this.#saveTimer(timer, now);
    }
    return events;
  }

  /**
   * Makes `name` the current project, from a click in the sidebar or from
   * /project. Not while a pomodoro runs: it belongs to one project.
   */
  selectProject = (name: string): void => {
    const project = this.#project(name);
    if (project === null) return;
    if (project.name === this.#state.current) {
      this.#add({ kind: "note", text: `${project.name} is already the current project` });
      return;
    }
    if (this.#refuseWhileWorking()) return;
    this.#makeCurrent(project.name, { note: "say" });
    void this.#proposalTask("read the proposal", () => this.#checkProposal(project, { show: "always" }));
  };

  /** The project of the config with `name`, or null after an error line that names the known ones. */
  #project(name: string): ProjectView | null {
    const project = this.#state.projects.find((p) => p.name === name);
    if (project !== undefined) return project;
    const names = this.#state.projects.map((p) => p.name).join(", ");
    const known = names === "" ? "the config has no projects" : `use one of ${names}`;
    this.#add({ kind: "error", text: `unknown project '${name}': ${known}` });
    return null;
  }

  /** True, after an error line, when a pomodoro's work runs now. */
  #refuseWhileWorking(): boolean {
    const running = this.#state.timer;
    if (running.kind !== "work") return false;
    this.#add({
      kind: "error",
      text: `pomodoro ${running.number} on ${running.project} is still running: '/stop' ends it`,
    });
    return true;
  }

  /** Makes `name` the current project and saves it. With `note: "say"`, the chat says so. Nothing happens when it is already current. */
  #makeCurrent(name: ProjectName, { note }: { note: "say" | "quiet" }): void {
    if (name === this.#state.current) return;
    this.#set({ current: name });
    this.#write("save the current project", () => this.#host.current.save(name));
    if (note === "say") this.#add({ kind: "note", text: `current project: ${name}` });
  }

  /**
   * /pomodoro with no intention: the Now's next step is the intention, when
   * the Now is on the current project. Never rejects: a problem is an error line.
   */
  async #startPomodoroOnNow(): Promise<void> {
    if (this.#refuseWhileWorking()) return;
    let text: string | null;
    try {
      text = await this.#host.coach.readFile(NOW_FILE);
    } catch (err) {
      this.#add({ kind: "error", text: `cannot read '${NOW_FILE}': ${(err as Error).message}` });
      return;
    }
    const now = text === null ? null : nowStep(text);
    const current = this.#state.current;
    if (now === null) {
      this.#add({ kind: "error", text: `no next step in '${NOW_FILE}': give an intention, such as '/pomodoro server login'` });
    } else if (now.project !== null && current !== null && now.project !== current) {
      this.#add({ kind: "error", text: `the Now is on ${now.project}: '/project ${now.project}' first, or give an intention` });
    } else {
      this.#startPomodoro(now.step);
    }
  }

  /** Starts work on the current project. A break that runs ends: the user chose to work again. */
  #startPomodoro(intention: string): void {
    if (this.#refuseWhileWorking()) return;
    const project = this.#state.current;
    if (project === null) {
      this.#add({ kind: "error", text: "cannot start a pomodoro: the config has no projects" });
      return;
    }
    const now = this.#host.clock.now();
    const { day, entries } = this.#state.pomodoros;
    const earlier = day === dayOf(now) ? entries.length : 0;
    const timer = startWork({ project, intention, earlier, now, lengths: this.#pomodoro });
    this.#set({ timer, now });
    this.#add({ kind: "note", text: startLine(timer) });
    const other = otherProjectNamedFirst(intention, this.#state.projects, project);
    if (other !== null) {
      this.#add({ kind: "note", text: `this pomodoro is on ${project}: to work on ${other}, '/stop', then '/project ${other}'` });
    }
    this.#saveTimer(timer, now);
  }

  #stopTimer(): void {
    const running = this.#state.timer;
    if (running.kind === "idle") {
      this.#add({ kind: "error", text: "no pomodoro or break is running" });
      return;
    }
    const now = this.#host.clock.now();
    const { timer, done } = stop(running, now);
    this.#set({ timer, now });
    if (running.kind === "work" && done) {
      this.#add({ kind: "note", text: `pomodoro ${running.number} cut: ${minutesLine(done)}.` });
      this.#record(done);
    } else {
      this.#add({ kind: "note", text: "break ended." });
    }
    this.#saveTimer(timer, now);
  }

  /** The pomodoro that ran when remex stopped: it goes on, or is recorded as cut. */
  async #restorePomodoro(): Promise<void> {
    const now = this.#host.clock.now();
    try {
      const saved = await this.#host.pomodoros.running();
      if (saved !== null) this.#catchUp(saved.timer, saved.seen, now);
      // Work that goes on belongs to the project the user works on.
      const { timer, projects, current } = this.#state;
      const working = timer.kind === "work" ? timer.project : null;
      const starting = startingProject([working, current], projects);
      if (starting !== null) this.#makeCurrent(starting, { note: "quiet" });
    } catch (err) {
      this.#add({ kind: "error", text: `cannot restore the running pomodoro: ${(err as Error).message}` });
    }
    // On its own: a problem with the running timer must not hide the day's record.
    this.#loadPomodoros(now);
    await this.#writing;
  }

  /** Adds `entry` to the record, and to the sidebar at once when it is of the day shown. */
  #record(entry: PomodoroEntry): void {
    const { day, entries } = this.#state.pomodoros;
    if (dayOf(new Date(entry.start)) === day) this.#set({ pomodoros: { day, entries: [...entries, entry] } });
    this.#write("save the pomodoro", () => this.#host.pomodoros.record(entry));
  }

  /** Reads the pomodoros of the day of `now`, after the writes before it. */
  #loadPomodoros(now: Date): void {
    const day = dayOf(now);
    // Mark the day at once, so the next tick does not read it again.
    if (day !== this.#state.pomodoros.day) this.#set({ pomodoros: { day, entries: [] } });
    this.#write("read the pomodoros of the day", async () => {
      const entries = await this.#host.pomodoros.entries(day);
      if (this.#state.pomodoros.day === day) this.#set({ pomodoros: { day, entries } });
    });
  }

  /** Saves the running timer, with `now` as the last time remex ran. */
  #saveTimer(timer: Timer, now: Date): void {
    this.#savedAt = now.getTime();
    this.#write("save the running pomodoro", () => this.#host.pomodoros.saveRunning(timer, now));
  }

  /**
   * Runs `task` after the file work before it, so the files change in order.
   * A failure shows as "cannot <what>: ...", and the next task still runs.
   */
  #write(what: string, task: () => Promise<void>): void {
    this.#writing = this.#after(this.#writing, what, task);
  }

  /** `task` after `before`. A failure shows as "cannot <what>: ...". The result never rejects. */
  #after(before: Promise<void>, what: string, task: () => Promise<void>): Promise<void> {
    return before.then(task).catch((err: Error) => {
      this.#add({ kind: "error", text: `cannot ${what}: ${err.message}` });
    });
  }

  /** Runs `task` after the proposal work before it, so a /create never runs while the file is read. */
  #proposalTask(what: string, task: () => Promise<void>): Promise<void> {
    this.#proposalWork = this.#after(this.#proposalWork, what, task);
    return this.#proposalWork;
  }

  /** The current project, or null when the config has none. */
  #currentProject(): ProjectView | null {
    const { projects, current } = this.#state;
    return projects.find((project) => project.name === current) ?? null;
  }

  /**
   * Reads `project`'s proposal file. A good proposal shows in full when its
   * text is new since remex last read it, or always with "always".
   */
  async #checkProposal(project: ProjectView, { show }: { show: "when new" | "always" }): Promise<void> {
    const seen = await this.#readProposal(project);
    if (seen !== null && seen.checked.ok && (seen.isNew || show === "always")) this.#showProposal(project.name, seen.checked);
  }

  /**
   * Reads `project`'s proposal file, and keeps its text and what it holds.
   * `isNew` says that remex had not read that text as a good proposal
   * before, and `shown` is the good text remex read before, if any. A bad
   * proposal is never shown: the coach hears what is wrong with the file,
   * once per text and error. A bad text is checked again at each read,
   * since it can name an open milestone that the facts did not hold yet.
   * Null when there is no file.
   */
  async #readProposal(project: ProjectView): Promise<{ text: string; checked: CheckedProposal; isNew: boolean; shown: string | null } | null> {
    const text = await this.#host.proposals.read(project.name);
    const before = this.#proposals.get(project.name);
    if (text === null) {
      this.#proposals.delete(project.name);
      return null;
    }
    const shown = before?.checked.ok ? before.text : null;
    if (before?.checked.ok && before.text === text) return { text, checked: before.checked, isNew: false, shown };
    const checked = checkProposal(text, project.repo, this.#openMilestones(project.name));
    this.#proposals.set(project.name, { text, checked });
    // Only a fault of the file is the coach's to fix. A fault of the facts goes away when remex reads them.
    const heard = before?.text === text && !before.checked.ok && !checked.ok && before.checked.error === checked.error;
    if (!checked.ok && checked.fault === "file" && !heard) this.#news.push(errorNews(project.name, checked.error));
    return { text, checked, isNew: true, shown };
  }

  /** The open milestones of `project`'s repo, from the last facts read, or null when none were read. */
  #openMilestones(project: ProjectName): readonly OpenMilestone[] | null {
    const facts = this.#state.facts.get(project);
    return facts?.kind === "known" ? facts.facts.openMilestones : null;
  }

  #showProposal(project: ProjectName, { proposal, repo }: Extract<CheckedProposal, { ok: true }>): void {
    this.#add({ kind: "note", text: proposalText({ project, repo, proposal, current: this.#state.current }) });
  }

  /** The current project, or null after an error line, for /create and /drop. `what` is "create" or "drop". */
  #proposalProject(what: string): ProjectView | null {
    const project = this.#currentProject();
    if (project === null) this.#add({ kind: "error", text: `no projects in the config: there is no proposal to ${what}` });
    return project;
  }

  /**
   * /create: creates on GitHub the proposal remex showed, item by item, and
   * stops at the first failure. When the file changed after remex showed
   * it, nothing is created: remex shows the new one.
   */
  async #create(): Promise<void> {
    const project = this.#proposalProject("create");
    if (project === null) return;
    const { name } = project;
    const seen = await this.#readProposal(project);
    if (seen === null) {
      this.#add({ kind: "note", text: `No proposal for ${name}.` });
      return;
    }
    if (!seen.checked.ok) {
      const what = seen.checked.fault === "file" ? `the proposal for ${name} has an error` : `remex cannot check the proposal for ${name}`;
      this.#add({ kind: "error", text: `${what}, so nothing was created: ${seen.checked.error}` });
      return;
    }
    if (seen.isNew) {
      const why = seen.shown === null ? "remex had not shown it yet" : "it changed since remex showed it";
      this.#add({ kind: "note", text: `Nothing was created: ${why}. Here it is now:` });
      this.#showProposal(name, seen.checked);
      return;
    }
    const { proposal, repo } = seen.checked;
    let file: ProposalFile = { kind: "ours", text: seen.text };
    const outcome = await createItems(proposal.items, {
      create: (item) => this.#createOnGitHub(repo, item).catch((err): Read<number> => ({ ok: false, error: String(err) })),
      // Each item leaves the file once it is created: a quit loses at most the one GitHub is creating.
      created: async (rest) => {
        file = await this.#takeOut({ name, repo, file, rest });
      },
    });
    if (file.kind === "ours" && (await this.#host.proposals.read(name)) !== file.text) file = { kind: "replaced" };
    const news = createdNews(repo, outcome, { file: file.kind === "ours" ? "kept" : "replaced" });
    this.#news.push(news.coach);
    for (const line of news.screen) this.#add(line);
    // The sidebar and the coach see the new milestones now, not at the next refresh.
    if (outcome.created.length > 0) await this.#refreshProject(project);
  }

  #createOnGitHub(repo: RepoSlug, item: GitHubItem): Promise<Read<number>> {
    switch (item.kind) {
      case "milestone":
        return this.#host.createMilestone(repo, item);
      case "issue":
        return this.#host.createIssue(repo, item);
      default:
        return item satisfies never;
    }
  }

  /**
   * Writes `rest`, what a /create has still to create, as `name`'s
   * proposal file, or removes the file when nothing is left. When the file no
   * longer holds what remex last read or wrote in it, the coach wrote a new
   * proposal meanwhile: remex leaves it as it is, and the end of the coach's
   * turn shows it.
   */
  async #takeOut({ name, repo, file, rest }: { name: ProjectName; repo: RepoSlug; file: ProposalFile; rest: readonly ProposalItem[] }): Promise<ProposalFile> {
    if (file.kind === "replaced" || (await this.#host.proposals.read(name)) !== file.text) return { kind: "replaced" };
    const [first, ...more] = rest;
    if (first === undefined) {
      await this.#host.proposals.remove(name);
      this.#proposals.delete(name);
      return { kind: "ours", text: null };
    }
    // What is left was checked before, and its issues may now name a
    // milestone just created, which the facts do not hold yet.
    const proposal: Proposal = { items: [first, ...more] };
    const text = await this.#host.proposals.write(name, proposal);
    this.#proposals.set(name, { text, checked: { ok: true, proposal, repo } });
    return { kind: "ours", text };
  }

  /** /drop: removes the current project's proposal, and creates nothing. */
  async #drop(): Promise<void> {
    const project = this.#proposalProject("drop");
    if (project === null) return;
    const { name } = project;
    const text = await this.#host.proposals.read(name);
    this.#proposals.delete(name);
    if (text === null) {
      this.#add({ kind: "note", text: `No proposal for ${name}.` });
      return;
    }
    await this.#host.proposals.remove(name);
    this.#news.push(`The developer typed /drop: remex removed the proposal for ${name}, and created nothing.`);
    this.#add({ kind: "note", text: `Dropped the proposal for ${name}.` });
  }

  /** Keeps a sent line for Up and Down in the input, commands and mistakes too. */
  #remember(line: string): void {
    const history = remember(this.#state.history, line);
    if (history === this.#state.history) return;
    this.#set({ history });
    this.#write("save the input history", () => this.#host.history.save(history));
  }

  #add(line: ChatLine): void {
    this.#set({ lines: [...this.#state.lines, line] });
  }

  #set(change: Partial<RemexState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

/** 'pomodoro 2 on honk: "server login", until 11:05.' */
function startLine(timer: Work): string {
  return `pomodoro ${timer.number} on ${timer.project}: ${JSON.stringify(timer.intention)}, until ${clockTime(timer.end)}.`;
}

/** The chat line for something that ended while remex ran. `timer` is the timer after it. */
function eventLine(event: TimerEvent, timer: Timer): string {
  switch (event.kind) {
    case "work done": {
      const breakEnd = timer.kind === "break" ? ` Break until ${clockTime(timer.end)}.` : "";
      return `pomodoro done: ${event.project}, ${JSON.stringify(event.intention)}.${breakEnd}`;
    }
    case "break done":
      return "break over.";
    default:
      return event satisfies never;
  }
}

/** "12 minutes on honk" */
function minutesLine(entry: PomodoroEntry): string {
  return `${durationLine(entry.minutes)} on ${entry.project}`;
}
