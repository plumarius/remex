# remex

These are the words the code, issues, and docs of remex use. Each entry
names one thing, says what it is, and lists the words to avoid for it.

<!--
**Term**:
What it is, in one or two sentences.
_Avoid_: other words people use for it
-->

**Destination**:
What a whole project is for, in one or two sentences, with what is out of
scope and the decisions about scope. It lives in `projects/<name>.md` in
`REMEX_DIR`. A milestone says what comes next; the destination says where
the project ends.
_Avoid_: goal, vision, roadmap

**Now**:
The one thing the developer works toward now, across all projects, or
nothing. It has what counts as done and the next step, and lives in
`REMEX_DIR/now.md`. A finished Now becomes a line in `done.md`; a paused one
goes to `later.md`. See `docs/adr/0003-one-thing-in-now.md`.
_Avoid_: current task, focus, active item

**Done when**:
What counts as finished and done well, for a Now or for the plan of a day.
_Avoid_: acceptance criteria, definition of done

**Next step**:
The exact next action toward the Now, small enough to start without
thinking. The coach keeps it under `## Next step` in `now.md`.
_Avoid_: todo, next action

**Developer notes**:
What the developer wrote about themselves in `REMEX_DIR/me.md`: who they
are, what they are after, how they work best. remex puts them in the coach's
system prompt when it starts.
_Avoid_: profile, bio, about me

**Pomodoro**:
A fixed time of work on one project with one intention, 25 minutes by
default, then a short break. It measures the user's attention, not what
changed in git. One stopped early with `/stop` is a cut pomodoro, and its
real minutes still count.
_Avoid_: session, focus block, sprint

**Current project**:
The project the developer works on now. There is always one when the config
has projects. It is chosen with a click in the sidebar or `/project`, and
`/pomodoro` works on it. It is kept in
`REMEX_DIR/current-project.json`.
_Avoid_: active project, selected project, focus

**Focused time**:
The minutes of a day's pomodoros, finished and cut, added up per project.
The pomodoro record in `REMEX_DIR/pomodoros/` is its one owner.
_Avoid_: work time, tracked time

**Recent focus**:
For one project, the focused time of the last 7 days, today included, and
the last day with a pomodoro on it, looking back at most 90 days. remex
computes it from the pomodoro record for each message to the coach.
_Avoid_: trend, streak, activity

**Close of the day**:
What `/close` does: the coach sets the facts of the day (focused time, pull
requests merged, issues closed) next to the plan of the morning, asks what is
left and the exact next step, and saves the record, with no yes first, under
"What happened" and after in the day's file. A day with that part is closed.
_Avoid_: retro, review, end-of-day report

**Resume note**:
For one project, where to restart, written at the close of the day. The next
opening reads it. For the Now's project it is also the Now's next step.
_Avoid_: handoff, todo

**Day left open**:
The most recent day before today that remex was used on, with pomodoros or a
conversation, that was never closed. The next opening offers once to close
it. A day without remex is a pause, never a day left open.
_Avoid_: missed day, unfinished day

**Proposal**:
Milestones and issues the coach wants created on GitHub for one project. The
coach writes it to `REMEX_DIR/proposals/<name>.json`; remex shows it in full,
and creates it only when the developer types `/create`. See
`docs/adr/0001-coach-proposes-remex-creates.md`.
_Avoid_: draft, suggestion
