# 1. The coach proposes, the developer confirms, remex creates on GitHub

Date: 2026-12-10

## Status

Accepted. ADR 0002 later lets the coach read the project folders too.
Its writes stay in `REMEX_DIR`, and everything below still holds.

## Context

The coach helps define where a project goes, and a milestone says what comes
next. Today remex only reads GitHub: the developer leaves the chat and runs
`gh` by hand to create the milestone and the issues the coach just helped
define.

The coach runs with files only: Read, Edit and Write inside `REMEX_DIR`, with
no shell, no `gh`, and no network (`src/core/claude.ts`). The coach also
reads text that remex did not write: titles of milestones, issues and pull
requests, and branch names. Today no text written by a stranger reaches it,
but that is a rule of the facts, not of the coach. A coach that could write
to GitHub would turn any text that slips in into a way to create things in
the developer's name.

## Decision

The coach proposes, the developer confirms, and remex creates.

1. The coach writes a proposal to `REMEX_DIR/proposals/<project>.json`, one
   file per project. A new proposal replaces the old one. The coach may write
   one on its own, for example after a destination is defined, but a
   proposal never does anything by itself.
2. A proposal holds milestones (title, description, optional due date) and
   issues (title, body, optional milestone). An issue's milestone is either an
   open milestone of the repo, by number, or a milestone of the same
   proposal. Nothing else: no labels, no assignees, no edits, no closing.
3. remex checks the file at the end of each coach turn. A bad proposal is not
   shown to the developer: the next message to the coach says what is wrong,
   such as `item 2 has no title`.
4. remex shows a good proposal in full, as its own message and not as part of
   the coach's answer: at the end of the turn that wrote it, at the start of
   remex, and on a switch to that project.

   ```
   Create in plumarius/remex:
     milestone  v0.2: export, due 2027-01-31
     issue      Export the report as CSV          (in v0.2: export)
   /create to create both, /drop to drop them
   ```

5. `/create` and `/drop` are remex commands and never reach the coach. They
   act on the current project's proposal. `/create` creates what remex
   showed, kept in memory, not what the file holds now. When the file changed
   after it was shown, remex creates nothing and shows the new proposal.
6. remex creates in order, with its own `gh api` calls, in the repo of the
   project the proposal belongs to. It stops at the first failure and says
   what was created and what failed. What was created leaves the proposal, so
   the next `/create` tries only the rest. An issue whose milestone was
   created points at that milestone's number.
7. After a full `/create`, remex removes the file, refreshes the GitHub facts
   at once, and tells the coach in the next message what was created, with
   numbers. After `/drop`, remex removes the file and tells the coach.

## Options considered

- **Give the coach `gh`.** The least code, but any text in front of the coach
  could make it write to GitHub, and nothing would stop it. Rejected.
- **A special block in the coach's answer instead of a file.** remex would
  have to find it in streamed text, and the developer would see it in the
  answer. Every other thing the coach saves is a file. Rejected.
- **Slash commands such as `/issue <title>`, with no coach.** `gh issue
  create` already does that. What remex adds is help deciding what to
  create. Left out.
- **One confirmation per item.** Safer on paper, but a milestone with five
  issues would need six confirmations. The developer sees the whole list
  before one `/create`. Rejected.

## Consequences

- The coach keeps only Read, Edit and Write (ADR 0002 adds reading the
  project folders, with Glob and Grep). AGENTS.md's rule ("The coach
  reads and writes files in `REMEX_DIR` and has no other tools") still holds.
- remex owns every write to GitHub, and there are exactly two kinds: create a
  milestone, and create an issue. A new kind of write needs its own decision.
- Text in a proposal can come from anywhere the coach read, the developer's
  own messages included. The guard is that the developer sees all of it
  before `/create`, and that `/create` cannot run what was not shown.
- `dev/fakegh` learns the two writes, so the live check runs without the real
  GitHub.
