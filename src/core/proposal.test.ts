import { expect, test } from "bun:test";
import type { ProjectName } from "./config.ts";
import { checkProposal, createdNews, createItems, type Proposal, proposalFileText, proposalText } from "./proposal.ts";
import type { ProjectRepo, RepoSlug } from "./repo.ts";

const repo = "me/honk" as RepoSlug;
const github: ProjectRepo = { kind: "github", path: "/code/honk", repo };
const honk = "honk" as ProjectName;
const file = (items: unknown) => JSON.stringify({ items });
const errorOf = (text: string) => {
  const checked = checkProposal(text, github);
  return checked.ok ? null : checked.error;
};

test("a good proposal holds its milestones, in order; description and due date may be left out", () => {
  const text = file([
    { kind: "milestone", title: " v0.2: export ", description: "Export the report.\n", due: "2027-01-31" },
    { kind: "milestone", title: "v0.3" },
  ]);
  expect(checkProposal(text, github)).toEqual({
    ok: true,
    repo,
    proposal: {
      items: [
        { kind: "milestone", title: "v0.2: export", description: "Export the report.", due: "2027-01-31" },
        { kind: "milestone", title: "v0.3", description: "", due: null },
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
  expect(errorOf(file([{ title: "v0.2" }]))).toBe('item 1 has no kind: use "milestone"');
  expect(errorOf(file([{ kind: "label", title: "bug" }]))).toBe('item 1 has the kind "label": use "milestone"');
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
  expect(checkProposal(file([{ kind: "milestone", title: "a" }]), { kind: "local", path: "/code/honk" })).toEqual({
    ok: false,
    error: "remex cannot create anything: the project has no GitHub repo (no GitHub origin)",
  });
});

const proposal: Proposal = {
  items: [{ kind: "milestone", title: "v0.2: export", description: "Export the report so it can be shared.", due: "2027-01-31" as never }],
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
      { kind: "milestone", title: "a", description: "", due: null },
      { kind: "milestone", title: "b", description: "one\ntwo", due: null },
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
  expect(checkProposal(text, github)).toEqual({ ok: true, proposal, repo });
  expect(proposalFileText({ items: [{ kind: "milestone", title: "a", description: "", due: null }] })).not.toContain("due");
});

const items = (...titles: string[]) => titles.map((title) => ({ kind: "milestone" as const, title, description: "", due: null }));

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
