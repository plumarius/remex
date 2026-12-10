// A proposal: what the coach wants created on GitHub for one project. The
// coach writes it to REMEX_DIR/proposals/<project>.json; remex checks it,
// shows it in full, and creates it only when the developer types /create.
// See docs/adr/0001-coach-proposes-remex-creates.md.
//
//   { "items": [{ "kind": "milestone", "title": "v0.2: export",
//                 "description": "Export the report so it can be shared.", "due": "2027-01-31" }] }
//
// The decisions are pure functions of plain values. remex.ts reads and writes
// the file through ProposalStore, and createItems takes the GitHub write as a
// function.

import { join } from "node:path";
import type { Day } from "../shared/day.ts";
import type { Read } from "./attention.ts";
import type { ProjectName } from "./config.ts";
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

/** One thing a proposal creates. Each kind has its own fields. */
export type ProposalItem = { kind: "milestone" } & NewMilestone;

/** What the coach wants created, in order. */
export interface Proposal {
  items: readonly [ProposalItem, ...ProposalItem[]];
}

/** A proposal remex can show and create, in the repo of its project, or what is wrong with it. */
export type CheckedProposal = { ok: true; proposal: Proposal; repo: RepoSlug } | { ok: false; error: string };

const ITEM_FIELDS: Record<ProposalItem["kind"], readonly string[]> = {
  milestone: ["kind", "title", "description", "due"],
};

/**
 * The proposal in `text`, a proposal file, for a project whose repo is
 * `repo`, or the first thing wrong with it, said so that the coach can fix it:
 *
 *   checkProposal('{"items":[{"kind":"milestone","title":"v0.2"}]}', github) -> { ok: true, ... }
 *   checkProposal('{"items":[{"kind":"milestone"}]}', github)                -> { ok: false, error: "item 1 has no title" }
 */
export function checkProposal(text: string, repo: ProjectRepo): CheckedProposal {
  if (repo.kind !== "github") return { ok: false, error: `remex cannot create anything: the project has no GitHub repo (${repoNote(repo)})` };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "the file is not JSON" };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ok: false, error: 'the file is not an object with an "items" list' };
  const unknown = unknownField(data, ["items"]);
  if (unknown !== null) return { ok: false, error: `the file has the field '${unknown}', which remex does not know` };
  const list = (data as { items?: unknown }).items;
  if (!Array.isArray(list)) return { ok: false, error: 'the file has no "items" list' };
  const items: ProposalItem[] = [];
  for (const [index, value] of list.entries()) {
    const item = checkItem(value, `item ${index + 1}`);
    if (typeof item === "string") return { ok: false, error: item };
    const same = items.findIndex((other) => other.kind === item.kind && other.title === item.title);
    if (same !== -1) return { ok: false, error: `items ${same + 1} and ${index + 1} are the same ${item.kind}, ${JSON.stringify(item.title)}` };
    items.push(item);
  }
  const [first, ...more] = items;
  if (first === undefined) return { ok: false, error: "the proposal has no items" };
  return { ok: true, proposal: { items: [first, ...more] }, repo: repo.repo };
}

/** The item in `value`, or what is wrong with it. `name` is "item 2". */
function checkItem(value: unknown, name: string): ProposalItem | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return `${name} is not an object`;
  const { kind, title, description = "", due = null } = value as Record<string, unknown>;
  if (kind === undefined) return `${name} has no kind: use "milestone"`;
  if (kind !== "milestone") return `${name} has the kind ${JSON.stringify(kind)}: use "milestone"`;
  const unknown = unknownField(value, ITEM_FIELDS[kind]);
  if (unknown !== null) return `${name} has the field '${unknown}', which remex does not know`;
  if (typeof title !== "string" || title.trim() === "") return `${name} has no title`;
  if (/[\r\n]/.test(title)) return `${name} has a title on more than one line`;
  if (HIDDEN.test(title)) return `${name} has a title with characters that do not show, such as control characters`;
  if (typeof description !== "string") return `${name} has a description that is not text`;
  if (HIDDEN.test(description.replace(/\r?\n/g, ""))) return `${name} has a description with characters that do not show, such as control characters`;
  if (due !== null && !isDate(due)) return `${name} has the due date ${JSON.stringify(due)}: use a date such as "2027-01-31"`;
  return { kind, title: title.trim(), description: description.trim(), due };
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
  return jsonText({ items: proposal.items.map(({ kind, title, description, due }) => ({ kind, title, description, ...(due === null ? {} : { due }) })) });
}

/** The column where an item's title starts, after "  milestone  ". */
const TITLE_COLUMN = 13;

/**
 * The proposal as remex shows it, in full. The last line says how to act on
 * it from the current project, or how to get there first:
 *
 *   Create in plumarius/remex:
 *     milestone  v0.2: export, due 2027-01-31
 *                Export the report so it can be shared.
 *   /create to create it, /drop to drop it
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
  const lines = proposal.items.flatMap(({ kind, title, description, due }) => [
    `  ${kind.padEnd(TITLE_COLUMN - 2)}${title}${due === null ? "" : `, due ${due}`}`,
    ...description
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => `${" ".repeat(TITLE_COLUMN)}${line.trim()}`),
  ]);
  const count = proposal.items.length;
  const what = count === 1 ? "it" : count === 2 ? "both" : `all ${count}`;
  const them = count === 1 ? "it" : "them";
  const act = `/create to create ${what}, /drop to drop ${them}`;
  return [`Create in ${repo}:`, ...lines, project === current ? act : `/project ${project}, then ${act}`].join("\n");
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
 * fails. After each item it creates, `created` gets the items still to
 * create, so the proposal file can leave it out at once.
 */
export async function createItems(
  items: readonly ProposalItem[],
  { create, created: onCreated }: { create: (item: ProposalItem) => Promise<Read<number>>; created: (rest: readonly ProposalItem[]) => Promise<void> },
): Promise<CreateOutcome> {
  const created: Created[] = [];
  for (const [index, item] of items.entries()) {
    const result = await create(item);
    if (!result.ok) return { kind: "stopped", created, error: result.error, rest: [item, ...items.slice(index + 1)] };
    created.push({ item, number: result.value });
    await onCreated(items.slice(index + 1));
  }
  return { kind: "all", created };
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
