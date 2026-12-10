import { expect, test } from "bun:test";
import type { ProjectName } from "./config.ts";
import { checkProposal, createdNews, createItems, type Proposal, proposalFileText, proposalText } from "./proposal.ts";
import type { ProjectRepo, RepoSlug } from "./repo.ts";

const repo = "me/honk" as RepoSlug;
const github: ProjectRepo = { kind: "github", path: "/code/honk", repo };
const honk = "honk" as ProjectName;
const file = (items: unknown) => JSON.stringify({ items });
/** The open milestones of me/honk. */
const OPEN = [{ number: 2, title: "Hosted honk" }];
const errorOf = (text: string) => {
  const checked = checkProposal(text, github, OPEN);
  return checked.ok ? null : checked.error;
};

test("a good proposal holds its milestones, in order; description and due date may be left out", () => {
  const text = file([
    { kind: "milestone", title: " v0.2: export ", description: "Export the report.\n", due: "2027-01-31" },
    { kind: "milestone", title: "v0.3" },
  ]);
  expect(checkProposal(text, github, OPEN)).toEqual({
    ok: true,
    repo,
    proposal: {
      items: [
        { kind: "milestone", id: null, title: "v0.2: export", description: "Export the report.", due: "2027-01-31" },
        { kind: "milestone", id: null, title: "v0.3", description: "", due: null },
      ],
    },
  } as never);
});

test("a bad proposal says the first thing wrong, so the coach can fix it", () => {
  expect(errorOf("{ items: [")).toBe("the file is not JSON");
  expect(errorOf("[]")).toBe('the file is not an object with an "items" list');
  expect(errorOf("{}")).toBe('the file has no "items" list');
  expect(errorOf(file([]))).toBe("the proposal has no items");
  expect(errorOf(JSON.stringify({ items: [], labels: [] }))).toBe("the file has the field 'labels', which remex does not know");
  expect(errorOf(file(["v0.2"]))).toBe("item 1 is not an object");
  expect(errorOf(file([{ title: "v0.2" }]))).toBe('item 1 has no kind: use "milestone" or "issue"');
  expect(errorOf(file([{ kind: "label", title: "bug" }]))).toBe('item 1 has the kind "label": use "milestone" or "issue"');
  expect(errorOf(file([{ kind: "milestone", title: "a" }, { kind: "milestone" }]))).toBe("item 2 has no title");
  expect(errorOf(file([{ kind: "milestone", title: "  " }]))).toBe("item 1 has no title");
  expect(errorOf(file([{ kind: "milestone", title: "a\nb" }]))).toBe("item 1 has a title on more than one line");
  expect(errorOf(file([{ kind: "milestone", title: "a", description: 3 }]))).toBe("item 1 has a description that is not text");
  expect(errorOf(file([{ kind: "milestone", title: "v0.2\u202Etropxe" }]))).toBe("item 1 has a title with characters that do not show, such as control characters");
  expect(errorOf(file([{ kind: "milestone", title: "v0.2\u200B" }]))).toContain("characters that do not show");
  expect(errorOf(file([{ kind: "milestone", title: "a", description: "one\x1b[2Jtwo" }]))).toBe(
    "item 1 has a description with characters that do not show, such as control characters",
  );
  expect(errorOf(file([{ kind: "milestone", title: "a", description: "one\r\ntwo" }]))).toBeNull();
  expect(errorOf(file([{ kind: "milestone", title: "a", due: "2027-02-30" }]))).toBe(
    'item 1 has the due date "2027-02-30": use a date such as "2027-01-31"',
  );
  expect(errorOf(file([{ kind: "milestone", title: "a", due: "31/01/2027" }]))).toContain('the due date "31/01/2027"');
  expect(errorOf(file([{ kind: "milestone", title: "a", state: "closed" }]))).toBe("item 1 has the field 'state', which remex does not know");
  expect(errorOf(file([{ kind: "milestone", title: "a" }, { kind: "milestone", title: "a" }]))).toBe('items 1 and 2 are the same milestone, "a"');
});

test("a project with no GitHub repo cannot have a proposal", () => {
  expect(checkProposal(file([{ kind: "milestone", title: "a" }]), { kind: "local", path: "/code/honk" }, OPEN)).toEqual({
    ok: false,
    error: "remex cannot create anything: the project has no GitHub repo (no GitHub origin)",
    fault: "file",
  });
});

const proposal: Proposal = {
  items: [{ kind: "milestone", id: null, title: "v0.2: export", description: "Export the report so it can be shared.", due: "2027-01-31" as never }],
};

test("a proposal shows in full, with what to type", () => {
  expect(proposalText({ project: honk, repo, proposal, current: honk })).toBe(
    [
      "Create in me/honk:",
      "  milestone  v0.2: export, due 2027-01-31",
      "             Export the report so it can be shared.",
      "/create to create it, /drop to drop it",
    ].join("\n"),
  );
});

test("several items show one after the other; a proposal of another project says to switch first", () => {
  const two: Proposal = {
    items: [
      { kind: "milestone", id: null, title: "a", description: "", due: null },
      { kind: "milestone", id: null, title: "b", description: "one\ntwo", due: null },
    ],
  };
  expect(proposalText({ project: honk, repo, proposal: two, current: "other" as ProjectName })).toBe(
    [
      "Create in me/honk:",
      "  milestone  a",
      "  milestone  b",
      "             one",
      "             two",
      "/project honk, then /create to create both, /drop to drop them",
    ].join("\n"),
  );
});

test("a proposal file that remex writes reads back the same", () => {
  const text = proposalFileText(proposal);
  expect(checkProposal(text, github, OPEN)).toEqual({ ok: true, proposal, repo });
  expect(proposalFileText({ items: [{ kind: "milestone", id: null, title: "a", description: "", due: null }] })).not.toContain("due");
});

const items = (...titles: string[]) => titles.map((title) => ({ kind: "milestone" as const, id: null, title, description: "", due: null }));

test("items are created in order, each one is reported at once, and the first failure stops the rest", async () => {
  const calls: string[] = [];
  const outcome = await createItems(items("a", "b", "c"), {
    create: async (item) => {
      calls.push(item.title);
      return item.title === "b" ? { ok: false, error: "gh: Validation Failed (HTTP 422)" } : { ok: true, value: calls.length };
    },
    created: async (rest) => {
      calls.push(`left: ${rest.map((item) => item.title).join(" ")}`);
    },
  });
  expect(calls).toEqual(["a", "left: b c", "b"]);
  expect(outcome).toEqual({
    kind: "stopped",
    created: [{ item: items("a")[0]!, number: 1 }],
    error: "gh: Validation Failed (HTTP 422)",
    rest: items("b", "c") as never,
  });
  const one = await createItems(items("a"), { create: async () => ({ ok: true, value: 7 }), created: async () => {} });
  expect(one).toEqual({ kind: "all", created: [{ item: items("a")[0]!, number: 7 }] });
});

test("after a /create, the screen and the coach hear what was created, with numbers", () => {
  const [a, b] = items("a", "b");
  expect(createdNews(repo, { kind: "all", created: [{ item: a!, number: 3 }, { item: b!, number: 4 }] }, { file: "kept" })).toEqual({
    screen: [{ kind: "note", text: 'Created in me/honk: milestone #3 "a" and milestone #4 "b".' }],
    coach: 'The developer typed /create: remex created milestone #3 "a" and milestone #4 "b" in me/honk.',
  });
});

test("after a /create that stopped, the coach gets only the HTTP status of the error", () => {
  const [a, b, c] = items("a", "b", "c");
  const stopped = { kind: "stopped" as const, created: [{ item: a!, number: 3 }], error: "gh: Validation Failed (HTTP 422)", rest: [b!, c!] as [typeof b & {}, typeof c & {}] };
  const news = createdNews(repo, stopped, { file: "kept" });
  expect(news.screen).toEqual([
    { kind: "note", text: 'Created in me/honk: milestone #3 "a".' },
    { kind: "error", text: 'cannot create milestone "b" in me/honk: gh: Validation Failed (HTTP 422)' },
    { kind: "note", text: "The proposal keeps the 2 items not created: /create tries again, /drop drops them." },
  ]);
  expect(news.coach).toBe(
    'The developer typed /create: remex created milestone #3 "a" in me/honk, and could not create milestone "b" (HTTP 422). The proposal file now holds only what was not created.',
  );
  const none = createdNews(repo, { kind: "stopped", created: [], error: "error connecting to api.github.com", rest: [b!] }, { file: "kept" });
  expect(none.screen).toEqual([
    { kind: "error", text: 'cannot create milestone "b" in me/honk: error connecting to api.github.com' },
    { kind: "note", text: "The proposal keeps it: /create tries again, /drop drops it." },
  ]);
  expect(none.coach).toStartWith('The developer typed /create: remex created nothing in me/honk, and could not create milestone "b".');

  // The coach wrote a new proposal meanwhile: remex left it, so it does not hold what was not created.
  const replaced = createdNews(repo, stopped, { file: "replaced" });
  expect(replaced.screen.at(-1)).toEqual({
    kind: "note",
    text: "The proposal changed meanwhile, so it does not keep what was not created: remex left the new one as it is.",
  });
  expect(replaced.coach).toEndWith("You wrote a new proposal meanwhile, and remex left it as it is: what was not created is not in it.");
  expect(createdNews(repo, { kind: "all", created: [{ item: a!, number: 3 }] }, { file: "replaced" }).coach).toBe(
    'The developer typed /create: remex created milestone #3 "a" in me/honk. You wrote a new proposal meanwhile, and remex left it as it is.',
  );
});

/** A proposal of a new milestone, an issue in it, and an issue in the open milestone #2. */
const withIssues = file([
  { kind: "milestone", id: "m1", title: "v0.2: export", description: "", due: "2027-01-31" },
  { kind: "issue", title: "Export the report as CSV", body: "The report can be saved as a CSV file.\n\n- one\n  - two\n", milestone: { new: "m1" } },
  { kind: "issue", title: "Sort the report by any column", milestone: { number: 2 } },
  { kind: "issue", title: "Write the docs" },
]);

test("an issue goes in a milestone of the same proposal, by id, or in an open one, by number", () => {
  const checked = checkProposal(withIssues, github, OPEN);
  expect(checked.ok && checked.proposal.items).toEqual([
    { kind: "milestone", id: "m1", title: "v0.2: export", description: "", due: "2027-01-31" as never },
    {
      kind: "issue",
      title: "Export the report as CSV",
      body: "The report can be saved as a CSV file.\n\n- one\n  - two",
      milestone: { kind: "new", id: "m1", title: "v0.2: export" },
    },
    { kind: "issue", title: "Sort the report by any column", body: "", milestone: { kind: "number", number: 2, title: "Hosted honk" } },
    { kind: "issue", title: "Write the docs", body: "", milestone: null },
  ]);
});

test("a bad issue, or a milestone it cannot be in, says why", () => {
  const issue = (more: object) => file([{ kind: "milestone", id: "m1", title: "v0.2" }, { kind: "issue", title: "a", ...more }]);
  expect(errorOf(issue({ labels: ["bug"] }))).toBe("item 2 has the field 'labels', which remex does not know");
  expect(errorOf(issue({ description: "x" }))).toBe("item 2 has the field 'description', which remex does not know");
  expect(errorOf(issue({ body: ["x"] }))).toBe("item 2 has a body that is not text");
  expect(errorOf(issue({ body: "x\u202Ey" }))).toBe("item 2 has a body with characters that do not show, such as control characters");
  expect(errorOf(issue({ body: "- a\n\t- b" }))).toBeNull();
  expect(errorOf(issue({ title: "a\tb" }))).toContain("characters that do not show");
  expect(errorOf(issue({ title: "a\nb" }))).toBe("item 2 has a title on more than one line");
  expect(errorOf(issue({ milestone: { new: "m2" } }))).toBe('item 2 is in the milestone "m2", but no milestone item before it has that id');
  expect(errorOf(issue({ milestone: { number: 7 } }))).toBe("item 2 is in milestone #7, which is not an open milestone of me/honk");
  expect(errorOf(issue({ milestone: 2 }))).toBe('item 2 has a milestone that is not { "new": "<id>" } or { "number": <number> }');
  expect(errorOf(issue({ milestone: { number: 2, new: "m1" } }))).toContain("has a milestone that is not");
  expect(errorOf(issue({ milestone: { number: "2" } }))).toContain("has a milestone that is not");
  expect(errorOf(issue({ milestone: { title: "v0.2" } }))).toContain("has a milestone that is not");
  // The milestone comes before its issues, so remex creates it first.
  expect(errorOf(file([{ kind: "issue", title: "a", milestone: { new: "m1" } }, { kind: "milestone", id: "m1", title: "v0.2" }]))).toBe(
    'item 1 is in the milestone "m1", but no milestone item before it has that id',
  );
  expect(errorOf(file([{ kind: "milestone", id: "m1", title: "a" }, { kind: "milestone", id: "m1", title: "b" }]))).toBe('items 1 and 2 have the same id "m1"');
  expect(errorOf(file([{ kind: "milestone", id: 1, title: "a" }]))).toBe('item 1 has an id that is not a word, such as "m1"');
  expect(errorOf(file([{ kind: "issue", title: "a" }, { kind: "issue", title: "a" }]))).toBe('items 1 and 2 are the same issue, "a"');
  expect(errorOf(file([{ kind: "issue", title: "a" }, { kind: "milestone", title: "a" }]))).toBeNull();
  // Without the open milestones, remex cannot check a number: that is no fault of the file.
  expect(checkProposal(issue({ milestone: { number: 2 } }), github, null)).toEqual({
    ok: false,
    error: "item 2 is in milestone #2, but remex could not read the open milestones of me/honk",
    fault: "facts",
  });
  expect(checkProposal(file([{ kind: "issue", title: "a", milestone: { number: 2 } }, { kind: "issue" }]), github, null)).toMatchObject({ fault: "file" });
  expect(checkProposal(issue({ milestone: { new: "m1" } }), github, null).ok).toBe(true);
  expect(errorOf(issue({ title: "a".repeat(257) }))).toBe("item 2 has a title longer than 256 characters, which GitHub refuses");
  expect(errorOf(issue({ title: "a".repeat(256) }))).toBeNull();
});

test("issues show with their milestone and their whole body", () => {
  const checked = checkProposal(withIssues, github, OPEN);
  if (!checked.ok) throw new Error(checked.error);
  expect(proposalText({ project: honk, repo, proposal: checked.proposal, current: honk })).toBe(
    [
      "Create in me/honk:",
      "  milestone  v0.2: export, due 2027-01-31",
      "  issue      Export the report as CSV  (in v0.2: export)",
      "             The report can be saved as a CSV file.",
      "",
      "             - one",
      "               - two",
      '  issue      Sort the report by any column  (in #2 "Hosted honk")',
      "  issue      Write the docs",
      "/create to create all 4, /drop to drop them",
    ].join("\n"),
  );
  expect(checkProposal(proposalFileText(checked.proposal), github, OPEN)).toEqual(checked);
  const tabbed: Proposal = { items: [{ kind: "issue", title: "a", body: "- one\n\t- two", milestone: null }] };
  expect(proposalText({ project: honk, repo, proposal: tabbed, current: honk }).split("\n").slice(1, 4)).toEqual([
    "  issue      a",
    "             - one",
    "                 - two",
  ]);
});

test("an issue in a new milestone goes in its number; after a stop, the issues left point at it", async () => {
  const checked = checkProposal(withIssues, github, OPEN);
  if (!checked.ok) throw new Error(checked.error);
  const calls: unknown[] = [];
  const outcome = await createItems(checked.proposal.items, {
    create: async (item) => {
      calls.push(item);
      return item.title === "Sort the report by any column" ? { ok: false, error: "gh: Server Error (HTTP 502)" } : { ok: true, value: calls.length + 10 };
    },
    created: async () => {},
  });
  expect(calls).toEqual([
    { kind: "milestone", title: "v0.2: export", description: "", due: "2027-01-31" },
    { kind: "issue", title: "Export the report as CSV", body: "The report can be saved as a CSV file.\n\n- one\n  - two", milestone: 11 },
    { kind: "issue", title: "Sort the report by any column", body: "", milestone: 2 },
  ]);
  expect(outcome.kind === "stopped" && outcome.created.map(({ item, number }) => `${item.kind} #${number}`)).toEqual(["milestone #11", "issue #12"]);
  expect(outcome.kind === "stopped" && outcome.rest).toEqual([
    { kind: "issue", title: "Sort the report by any column", body: "", milestone: { kind: "number", number: 2, title: "Hosted honk" } },
    { kind: "issue", title: "Write the docs", body: "", milestone: null },
  ] as never);

  // The milestone fails: its issues keep pointing at it, and the next /create tries both.
  const two = file([{ kind: "milestone", id: "m1", title: "v0.2" }, { kind: "issue", title: "a", milestone: { new: "m1" } }]);
  const first = checkProposal(two, github, OPEN);
  if (!first.ok) throw new Error(first.error);
  const failed = await createItems(first.proposal.items, { create: async () => ({ ok: false, error: "gh: Validation Failed (HTTP 422)" }), created: async () => {} });
  expect(failed.kind === "stopped" && failed.rest).toEqual(first.proposal.items as never);
});

test("once a milestone is created, the issues left in it point at its number at once, and after a stop", async () => {
  const two = file([
    { kind: "milestone", id: "m1", title: "v0.2" },
    { kind: "issue", title: "a", milestone: { new: "m1" } },
    { kind: "issue", title: "b", milestone: { new: "m1" } },
  ]);
  const checked = checkProposal(two, github, OPEN);
  if (!checked.ok) throw new Error(checked.error);
  const files: string[] = [];
  const outcome = await createItems(checked.proposal.items, {
    create: async (item) => (item.title === "a" ? { ok: false, error: "no network" } : { ok: true, value: 4 }),
    created: async (rest) => {
      files.push(proposalFileText({ items: rest as never }));
    },
  });
  if (outcome.kind !== "stopped") throw new Error("expected a stop");
  const inFour = [
    { kind: "issue", title: "a", body: "", milestone: { number: 4 } },
    { kind: "issue", title: "b", body: "", milestone: { number: 4 } },
  ];
  // Right after the milestone, before GitHub answers for "a": a quit then leaves this file.
  expect(files.map((text) => JSON.parse(text).items)).toEqual([inFour]);
  expect(JSON.parse(proposalFileText({ items: outcome.rest })).items).toEqual(inFour);
  expect(proposalText({ project: honk, repo, proposal: { items: outcome.rest }, current: honk })).toContain('issue      a  (in #4 "v0.2")');
});

test("the coach hears every issue created, with its number", () => {
  const [m] = items("v0.2");
  const issue = { kind: "issue" as const, title: "Export the report as CSV", body: "", milestone: { kind: "number" as const, number: 4, title: "v0.2" } };
  expect(createdNews(repo, { kind: "all", created: [{ item: m!, number: 4 }, { item: issue, number: 63 }] }, { file: "kept" }).coach).toBe(
    'The developer typed /create: remex created milestone #4 "v0.2" and issue #63 "Export the report as CSV" in me/honk.',
  );
});
