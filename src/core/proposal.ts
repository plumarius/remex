// A proposal: what the coach wants created on GitHub for one project. The
// coach writes it to REMEX_DIR/proposals/<project>.json; remex checks it,
// shows it in full, and creates it only when the developer types /create.
// See docs/adr/0001-coach-proposes-remex-creates.md.
//
//   { "items": [
//     { "kind": "milestone", "id": "m1", "title": "v0.2: export",
//       "description": "Export the report so it can be shared.", "due": "2027-01-31" },
//     { "kind": "issue", "title": "Export the report as CSV",
//       "body": "The report can be saved as a CSV file.", "milestone": { "new": "m1" } }
//   ] }
//
// The decisions are pure functions of plain values. remex.ts reads and writes
// the file through ProposalStore, and createItems takes the GitHub write as a
// function.

import { join } from "node:path";
import type { Day } from "../shared/day.ts";
import type { Read } from "./attention.ts";
import type { ProjectName } from "./config.ts";
import type { Milestone } from "./facts.ts";
import { httpStatus, listed } from "./coachMessages.ts";
import { jsonText, readIfThere, removeFile, writeText } from "./dataFiles.ts";
import { proposalFile } from "./files.ts";
import { type ProjectRepo, type RepoSlug, repoNote } from "./repo.ts";

/** A milestone to create on GitHub. */
export interface NewMilestone {
  title: string;
  /** Empty when it has none. */
  description: string;
  due: Day | null;
}

/** An issue to create on GitHub, in the milestone with the number `milestone`, or in none. */
export interface NewIssue {
  title: string;
  /** Empty when it has none. */
  body: string;
  milestone: number | null;
}

/**
 * The milestone of a proposed issue: a milestone item of the same proposal,
 * by its id, or an open milestone of the repo, by its number. `title` is the
 * milestone's, for the screen.
 */
export type IssueMilestone = { kind: "new"; id: string; title: string } | { kind: "number"; number: number; title: string };

/** One thing a proposal creates. Each kind has its own fields. */
export type ProposalItem =
  /** `id` is the name an issue of the same proposal uses for it, or null. */
  | ({ kind: "milestone"; id: string | null } & NewMilestone)
  | { kind: "issue"; title: string; body: string; milestone: IssueMilestone | null };

/** What remex asks GitHub to create for one item: an issue's milestone is a number by then. */
export type GitHubItem = ({ kind: "milestone" } & NewMilestone) | ({ kind: "issue" } & NewIssue);

/** What the coach wants created, in order. */
export interface Proposal {
  items: readonly [ProposalItem, ...ProposalItem[]];
}

/** A proposal remex can show and create, in the repo of its project, or what is wrong with it. */
export type CheckedProposal =
  | { ok: true; proposal: Proposal; repo: RepoSlug }
  /**
   * `fault` says who can fix it: the coach rewrites a bad "file", and
   * "facts" waits for remex to read the open milestones of the repo.
   */
  | { ok: false; error: string; fault: "file" | "facts" };

/** An open milestone of the repo, as a proposed issue can name it. */
export type OpenMilestone = Pick<Milestone, "number" | "title">;

/** The longest issue title GitHub takes. */
const MAX_ISSUE_TITLE = 256;

const ITEM_FIELDS: Record<ProposalItem["kind"], readonly string[]> = {
  milestone: ["kind", "id", "title", "description", "due"],
  issue: ["kind", "title", "body", "milestone"],
};

/**
 * The proposal in `text`, a proposal file, for a project whose repo is
 * `repo`, or the first thing wrong with it, said so that the coach can fix it.
 * `open` holds the open milestones of the repo, or is null when remex could
 * not read them:
 *
 *   checkProposal('{"items":[{"kind":"milestone","title":"v0.2"}]}', github, open) -> { ok: true, ... }
 *   checkProposal('{"items":[{"kind":"milestone"}]}', github, open)                -> { ok: false, error: "item 1 has no title" }
 */
export function checkProposal(text: string, repo: ProjectRepo, open: readonly OpenMilestone[] | null): CheckedProposal {
  const bad = (error: string): CheckedProposal => ({ ok: false, error, fault: "file" });
  if (repo.kind !== "github") return bad(`remex cannot create anything: the project has no GitHub repo (${repoNote(repo)})`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return bad("the file is not JSON");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return bad('the file is not an object with an "items" list');
  const unknown = unknownField(data, ["items"]);
  if (unknown !== null) return bad(`the file has the field '${unknown}', which remex does not know`);
  const list = (data as { items?: unknown }).items;
  if (!Array.isArray(list)) return bad('the file has no "items" list');
  const items: ProposalItem[] = [];
  /** The milestone items so far that have an id, by id. */
  const ids = new Map<string, { index: number; title: string }>();
  /** Without the open milestones: the first issue that names one by number. Not a fault of the file. */
  let unchecked: string | null = null;
  for (const [index, value] of list.entries()) {
    const item = checkItem(value, { name: `item ${index + 1}`, ids, open, repo: repo.repo });
    if (typeof item === "string") return bad(item);
    if (open === null && unchecked === null && item.kind === "issue" && item.milestone?.kind === "number") {
      unchecked = `item ${index + 1} is in milestone #${item.milestone.number}, but remex could not read the open milestones of ${repo.repo}`;
    }
    const same = items.findIndex((other) => other.kind === item.kind && other.title === item.title);
    if (same !== -1) return bad(`items ${same + 1} and ${index + 1} are the same ${item.kind}, ${JSON.stringify(item.title)}`);
    if (item.kind === "milestone" && item.id !== null) {
      const other = ids.get(item.id);
      if (other !== undefined) return bad(`items ${other.index + 1} and ${index + 1} have the same id ${JSON.stringify(item.id)}`);
      ids.set(item.id, { index, title: item.title });
    }
    items.push(item);
  }
  const [first, ...more] = items;
  if (first === undefined) return bad("the proposal has no items");
  if (unchecked !== null) return { ok: false, error: unchecked, fault: "facts" };
  return { ok: true, proposal: { items: [first, ...more] }, repo: repo.repo };
}

/**
 * What an item is checked against. `name` is "item 2", `ids` the milestone
 * items before it, which an issue may name, and `open` the open milestones
 * of `repo`, or null when remex could not read them.
 */
type ItemContext = { name: string; ids: ReadonlyMap<string, { title: string }>; open: readonly OpenMilestone[] | null; repo: RepoSlug };

/** The item in `value`, or what is wrong with it. */
function checkItem(value: unknown, context: ItemContext): ProposalItem | string {
  const { name } = context;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return `${name} is not an object`;
  const fields = value as Record<string, unknown>;
  const { kind } = fields;
  if (kind === undefined) return `${name} has no kind: use "milestone" or "issue"`;
  if (kind !== "milestone" && kind !== "issue") return `${name} has the kind ${JSON.stringify(kind)}: use "milestone" or "issue"`;
  const unknown = unknownField(value, ITEM_FIELDS[kind]);
  if (unknown !== null) return `${name} has the field '${unknown}', which remex does not know`;
  const title = checkTitle(fields.title, name);
  if (!title.ok) return title.error;
  if (kind === "issue" && title.value.length > MAX_ISSUE_TITLE) return `${name} has a title longer than ${MAX_ISSUE_TITLE} characters, which GitHub refuses`;
  switch (kind) {
    case "milestone": {
      const { id = null, description = "", due = null } = fields;
      if (id !== null && (typeof id !== "string" || id.trim() === "")) return `${name} has an id that is not a word, such as "m1"`;
      const text = checkText(description, `${name} has a description`);
      if (!text.ok) return text.error;
      if (due !== null && !isDate(due)) return `${name} has the due date ${JSON.stringify(due)}: use a date such as "2027-01-31"`;
      return { kind, id, title: title.value, description: text.value, due };
    }
    case "issue": {
      const { body = "", milestone = null } = fields;
      const text = checkText(body, `${name} has a body`);
      if (!text.ok) return text.error;
      const where = milestone === null ? null : checkIssueMilestone(milestone, context);
      if (typeof where === "string") return where;
      return { kind, title: title.value, body: text.value, milestone: where };
    }
    default:
      return kind satisfies never;
  }
}

/** A title, trimmed, or what is wrong with it: titles are one line. */
function checkTitle(title: unknown, name: string): Read<string> {
  if (typeof title !== "string" || title.trim() === "") return { ok: false, error: `${name} has no title` };
  if (/[\r\n]/.test(title)) return { ok: false, error: `${name} has a title on more than one line` };
  if (HIDDEN.test(title)) return { ok: false, error: `${name} has a title with characters that do not show, such as control characters` };
  return { ok: true, value: title.trim() };
}

/** A description or a body, trimmed, or what is wrong with it. `what` is "item 2 has a body". */
function checkText(text: unknown, what: string): Read<string> {
  if (typeof text !== "string") return { ok: false, error: `${what} that is not text` };
  if (HIDDEN.test(text.replace(/\r?\n|\t/g, ""))) return { ok: false, error: `${what} with characters that do not show, such as control characters` };
  return { ok: true, value: text.trim() };
}

/** The milestone an issue names, `{ "new": "m1" }` or `{ "number": 2 }`, or what is wrong with it. */
function checkIssueMilestone(value: unknown, { name, ids, open, repo }: ItemContext): IssueMilestone | string {
  const shape = `${name} has a milestone that is not { "new": "<id>" } or { "number": <number> }`;
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.keys(value).length !== 1) return shape;
  const ref = value as { new?: unknown; number?: unknown };
  if (typeof ref.new === "string") {
    const item = ids.get(ref.new);
    if (item === undefined) return `${name} is in the milestone ${JSON.stringify(ref.new)}, but no milestone item before it has that id`;
    return { kind: "new", id: ref.new, title: item.title };
  }
  if (typeof ref.number === "number" && Number.isInteger(ref.number) && ref.number > 0) {
    // Without the open milestones, checkProposal says so once the rest of the file is good.
    // The title is not known then, and the proposal is not shown.
    if (open === null) return { kind: "number", number: ref.number, title: "" };
    const found = open.find((milestone) => milestone.number === ref.number);
    if (found === undefined) return `${name} is in milestone #${ref.number}, which is not an open milestone of ${repo}`;
    return { kind: "number", number: found.number, title: found.title };
  }
  return shape;
}

/**
 * Characters that do not show as themselves, so the developer could confirm
 * text other than what GitHub gets: control characters, bidi controls such
 * as U+202E (RIGHT-TO-LEFT OVERRIDE), and zero-width characters.
 */
const HIDDEN = /[\p{Cc}\p{Bidi_Control}\u200B-\u200D\u2060\uFEFF]/u;

/** The first key of `data` that is not in `known`, or null. */
function unknownField(data: object, known: readonly string[]): string | null {
  return Object.keys(data).find((key) => !known.includes(key)) ?? null;
}

/** Whether `value` is a real day written as YYYY-MM-DD: "2027-02-30" is not. */
function isDate(value: unknown): value is Day {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The text of a proposal file that holds `proposal`, as remex writes it after a /create that stopped halfway. */
export function proposalFileText(proposal: Proposal): string {
  return jsonText({ items: proposal.items.map(fileItem) });
}

/** An item as the proposal file holds it: what is null or empty is left out. */
function fileItem(item: ProposalItem): Record<string, unknown> {
  switch (item.kind) {
    case "milestone": {
      const { kind, id, title, description, due } = item;
      return { kind, ...(id === null ? {} : { id }), title, description, ...(due === null ? {} : { due }) };
    }
    case "issue": {
      const { kind, title, body, milestone } = item;
      const where = milestone === null ? {} : { milestone: milestone.kind === "new" ? { new: milestone.id } : { number: milestone.number } };
      return { kind, title, body, ...where };
    }
    default:
      return item satisfies never;
  }
}

/** The column where an item's title starts, after "  milestone  ". */
const TITLE_COLUMN = 13;

/**
 * The proposal as remex shows it, in full: an issue's body is what GitHub
 * publishes. The last line says how to act on it from the current project,
 * or how to get there first:
 *
 *   Create in plumarius/remex:
 *     milestone  v0.2: export, due 2027-01-31
 *                Export the report so it can be shared.
 *     issue      Export the report as CSV  (in v0.2: export)
 *                The report can be saved as a CSV file.
 *     issue      Sort the report by any column  (in #2 "The coach suggests the next step")
 *   /create to create all 3, /drop to drop them
 */
export function proposalText({
  project,
  repo,
  proposal,
  current,
}: {
  project: ProjectName;
  repo: RepoSlug;
  proposal: Proposal;
  current: ProjectName | null;
}): string {
  const lines = proposal.items.flatMap((item) => {
    const { head, text } = shownItem(item);
    return [`  ${item.kind.padEnd(TITLE_COLUMN - 2)}${head}`, ...textLines(text)];
  });
  const count = proposal.items.length;
  const what = count === 1 ? "it" : count === 2 ? "both" : `all ${count}`;
  const them = count === 1 ? "it" : "them";
  const act = `/create to create ${what}, /drop to drop ${them}`;
  return [`Create in ${repo}:`, ...lines, project === current ? act : `/project ${project}, then ${act}`].join("\n");
}

/** The first line of an item on screen, after its kind, and the text under it. */
function shownItem(item: ProposalItem): { head: string; text: string } {
  switch (item.kind) {
    case "milestone":
      return { head: `${item.title}${item.due === null ? "" : `, due ${item.due}`}`, text: item.description };
    case "issue": {
      const { milestone } = item;
      const where =
        milestone === null ? "" : milestone.kind === "new" ? `  (in ${milestone.title})` : `  (in #${milestone.number} ${JSON.stringify(milestone.title)})`;
      return { head: `${item.title}${where}`, text: item.body };
    }
    default:
      return item satisfies never;
  }
}

/** A description or a body under its item's title, line by line, with its blank lines and indents. A tab shows as 4 spaces. */
function textLines(text: string): string[] {
  if (text === "") return [];
  return text.split(/\r?\n/).map((line) => (line.trim() === "" ? "" : `${" ".repeat(TITLE_COLUMN)}${line.trimEnd().replaceAll("\t", "    ")}`));
}

/** What the coach hears about a proposal file with `error`, from checkProposal. */
export function errorNews(project: ProjectName, error: string): string {
  return `The proposal for ${project} has an error: ${error}.`;
}

/** An item remex created, with the number GitHub gave it. */
interface Created {
  item: ProposalItem;
  number: number;
}

/** How a /create went: every item created, or it stopped at `failed`. */
type CreateOutcome =
  | { kind: "all"; created: Created[] }
  /** `rest` starts with the item that failed: what the proposal still holds. */
  | { kind: "stopped"; created: Created[]; error: string; rest: [ProposalItem, ...ProposalItem[]] };

/**
 * Creates the items in order, with `create`, and stops at the first one that
 * fails. An issue in a milestone of the proposal goes in the number GitHub
 * gave that milestone. After each item it creates, `created` gets the items
 * still to create, with that number already in their issues, so the proposal
 * file can leave it out at once.
 */
export async function createItems(
  items: readonly ProposalItem[],
  { create, created: onCreated }: { create: (item: GitHubItem) => Promise<Read<number>>; created: (rest: readonly ProposalItem[]) => Promise<void> },
): Promise<CreateOutcome> {
  const created: Created[] = [];
  /** The number of each milestone created, by its id. */
  const numbers = new Map<string, number>();
  for (const [index, item] of items.entries()) {
    const ready = withNumber(item, numbers);
    const result = await createOne(ready, create);
    if (!result.ok) {
      return { kind: "stopped", created, error: result.error, rest: [ready, ...items.slice(index + 1).map((rest) => withNumber(rest, numbers))] };
    }
    created.push({ item: ready, number: result.value });
    if (ready.kind === "milestone" && ready.id !== null) numbers.set(ready.id, result.value);
    await onCreated(items.slice(index + 1).map((rest) => withNumber(rest, numbers)));
  }
  return { kind: "all", created };
}

/** `item`, with the number of its milestone when that milestone of the proposal was created. */
function withNumber(item: ProposalItem, numbers: ReadonlyMap<string, number>): ProposalItem {
  if (item.kind !== "issue" || item.milestone?.kind !== "new") return item;
  const number = numbers.get(item.milestone.id);
  return number === undefined ? item : { ...item, milestone: { kind: "number", number, title: item.milestone.title } };
}

/** Creates `item` with `create`. */
function createOne(item: ProposalItem, create: (item: GitHubItem) => Promise<Read<number>>): Promise<Read<number>> {
  switch (item.kind) {
    case "milestone": {
      const { title, description, due } = item;
      return create({ kind: "milestone", title, description, due });
    }
    case "issue": {
      const { title, body, milestone } = item;
      // checkProposal puts a milestone before its issues, and createItems stops at the first failure.
      if (milestone?.kind === "new") throw new Error(`the milestone ${JSON.stringify(milestone.id)} of an issue was not created before it`);
      return create({ kind: "issue", title, body, milestone: milestone?.number ?? null });
    }
    default:
      return item satisfies never;
  }
}

/** 'milestone #3 "v0.2: export"', or 'milestone "v0.2: export"' with no number. */
function itemLine(item: ProposalItem, number: number | null = null): string {
  return `${item.kind}${number === null ? "" : ` #${number}`} ${JSON.stringify(item.title)}`;
}

function createdLines(created: readonly Created[]): string {
  return listed(created.map(({ item, number }) => itemLine(item, number)));
}

/** A line of the chat about a /create: remex's own note, or an error. */
type ScreenLine = { kind: "note" | "error"; text: string };

/**
 * What remex says on screen, and what the coach hears with the next message,
 * after a /create in `repo`. `file` says whether the proposal file still
 * holds what remex left in it, or a new proposal the coach wrote meanwhile,
 * which remex left as it is:
 *
 *   screen: 'Created in plumarius/remex: milestone #3 "v0.2: export".'
 *   coach:  'The developer typed /create: remex created milestone #3 "v0.2: export" in plumarius/remex.'
 *
 * gh's whole error goes on screen. The coach gets only its HTTP status: the
 * message can hold text from GitHub's answer.
 */
export function createdNews(
  repo: RepoSlug,
  outcome: CreateOutcome,
  { file }: { file: "kept" | "replaced" },
): { screen: ScreenLine[]; coach: string } {
  const { created } = outcome;
  const made = created.length === 0 ? null : createdLines(created);
  const createdNote: ScreenLine[] = made === null ? [] : [{ kind: "note", text: `Created in ${repo}: ${made}.` }];
  const replaced = file === "replaced";
  switch (outcome.kind) {
    case "all":
      return {
        screen: createdNote,
        coach: [
          `The developer typed /create: remex created ${made} in ${repo}.`,
          ...(replaced ? ["You wrote a new proposal meanwhile, and remex left it as it is."] : []),
        ].join(" "),
      };
    case "stopped": {
      const failed = itemLine(outcome.rest[0]);
      const status = httpStatus(outcome.error);
      const one = outcome.rest.length === 1;
      return {
        screen: [
          ...createdNote,
          { kind: "error", text: `cannot create ${failed} in ${repo}: ${outcome.error}` },
          replaced
            ? { kind: "note", text: "The proposal changed meanwhile, so it does not keep what was not created: remex left the new one as it is." }
            : {
                kind: "note",
                text: `The proposal keeps ${one ? "it" : `the ${outcome.rest.length} items not created`}: /create tries again, /drop drops ${one ? "it" : "them"}.`,
              },
        ],
        coach: [
          `The developer typed /create: remex ${made === null ? "created nothing" : `created ${made}`} in ${repo},`,
          `and could not create ${failed}${status === null ? "" : ` (${status})`}.`,
          replaced
            ? "You wrote a new proposal meanwhile, and remex left it as it is: what was not created is not in it."
            : "The proposal file now holds only what was not created.",
        ].join(" "),
      };
    }
    default:
      return outcome satisfies never;
  }
}

/** The proposal files in REMEX_DIR/proposals/, one per project. */
export class ProposalStore {
  readonly #dir: string;

  /** `dir` is REMEX_DIR. */
  constructor(dir: string) {
    this.#dir = dir;
  }

  /** The text of `project`'s proposal file, or null when there is none. */
  async read(project: ProjectName): Promise<string | null> {
    return readIfThere(this.#file(project));
  }

  /** Writes `proposal` as `project`'s proposal file, and gives the text it wrote. */
  async write(project: ProjectName, proposal: Proposal): Promise<string> {
    const text = proposalFileText(proposal);
    await writeText(this.#file(project), text);
    return text;
  }

  async remove(project: ProjectName): Promise<void> {
    await removeFile(this.#file(project));
  }

  #file(project: ProjectName): string {
    return join(this.#dir, proposalFile(project));
  }
}
