# 3. One thing in Now, kept by the coach in now.md

Date: 2026-12-11

## Status

Accepted.

## Context

The developer works on several projects and tends to open new things before
the old ones are done. An interruption or a bad night also makes them lose
where they were. Until now the coach kept the plan of each day in
`days/YYYY-MM-DD.md`, a resume note per project at the close of a day, and
`context.md` for what carries over. In practice:

- A day's plan could hold three things in two projects, and nothing in the
  rules pushed back.
- The resume note lived only in the day it was written. The opening reads
  the newest day file, so a project not touched that day lost its note.
- `context.md` was never written in the developer's real folder.

## Decision

There is one Now across all projects, or none. The coach keeps it in
`REMEX_DIR/now.md`: the thing, what counts as done (`## Done when`), the
exact next step (`## Next step`), and the decisions about it.

1. Setting a Now needs the developer's yes. The next step and the decisions
   are saved as soon as they appear, with a one-line say-back and no yes, so
   the thread survives a day that never reaches `/close`.
2. When the developer wants to start something else, the coach first asks
   what happens with the Now: keep it, pause it or drop it. An urgent stop,
   such as main failing, needs no question.
3. A finished Now becomes one line in `done.md`. A paused Now and ideas for
   later go to `later.md`, not to the project's file: remex takes a project
   file to mean that its destination is defined.
4. The plan of the day is one step toward the Now, sized to the time the
   developer has.
5. `context.md` goes away. The opening reads `now.md` instead.

remex itself does not parse `now.md` yet. The coach reads and writes it
with its file tools, as it does the other files in `REMEX_DIR`.

## Options considered

- **One Now per project.** It does not stop the problem it is meant to stop:
  five projects with five things open each.
- **The Now as a GitHub issue.** It needs a repo, the issue's text would be
  public, and the next step changes too often for an issue body.
- **Keep the plan of the day only.** It resets each day, and is the place
  where the three-things plan happened.

## Consequences

- The coach pushes back on new work, which a developer who wants that
  finds useful and another may find slow. The rule lives in
  `src/coach-prompt.md`, so it can change without code.
- `done.md` is a record of finished work that a later change can show back,
  such as a `/week` command.
- An old `context.md` is left in place and no longer read.
