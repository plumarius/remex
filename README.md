# remex

A project coach in your terminal, for one developer with several projects of
their own.

![A remex session: the coach opens the day with the facts of each project, saves the plan, and proposes two issues; a pomodoro runs in the status bar.](docs/images/session.png)

## Why

You have a few projects of your own, of different sizes. Some weeks you drift
to the fun part, or to a new idea, and the project that mattered stops moving.
remex is a coach that keeps asking where each project is going and what comes
next.

The coach starts from facts. Each morning it reads what remex gathered: the milestone and its due date, the issues
closed, a red CI on main, the pull requests you left open, the commits you
never pushed, and the minutes you spent on each project this week. Then it
says where you stopped, asks how much time and energy you have, and
suggests one task of that size.

## A day with remex

1. **Morning.** The coach says where you stopped and the next step, asks
   how much time and energy you have, and suggests one task of that size.
2. **Work.** `/pomodoro fix the deploy` starts 25 minutes on the current
   project. The status bar counts down, and the sidebar adds up your focused
   time.
3. **Plan the next step.** Ask the coach to define where a project ends, or to
   split a milestone into issues. It writes a proposal, and remex shows it in
   full. `/create` creates it on GitHub, and `/drop` throws it away.
4. **Evening.** `/close` puts the day's numbers next to the morning plan,
   asks one question, what is left and the exact next step, saves it, and
   shows you what it saved.

## Run it

You need [Bun](https://bun.sh), the [GitHub CLI](https://cli.github.com)
(`gh`) and [Claude Code](https://claude.com/claude-code) (`claude`), both
logged in.

```sh
git clone https://github.com/plumarius/remex.git
cd remex
bun install
bun run start
```

List your projects in `~/.remex/config.json` (see [Settings](#settings)):

```json
{ "projects": [{ "name": "honk", "path": "~/code/honk" }] }
```

## Commands

Type a line and press Enter to talk to the coach. A line that starts with `/`
is a command:

| Command | What it does |
|---|---|
| `/pomodoro server login` | Starts 25 minutes of work on the current project, with the intention "server login". A 5 minute break follows by itself. |
| `/pomodoro` | The same, with the next step of the Now in `now.md` as the intention. The Now must be on the current project. |
| `/stop` | Ends the pomodoro early, and its minutes still count. During a break, ends the break. |
| `/project remex` | Makes `remex` the current project. A click on it in the sidebar does the same. |
| `/create` | Creates on GitHub the milestones and issues of the proposal remex shows. |
| `/drop` | Throws the proposal away. |
| `/close` | Closes the day and saves its record in `~/.remex/days/`. |
| `/week` | Shows what you finished in the last 7 days: the Nows in `done.md`, then the focused time, pull requests merged and issues closed of each project. |
| `/quit` | Leaves remex, like Ctrl+C. |

Tab completes a command or a project name. Up and Down bring back the lines
you sent, also after a restart. Ctrl+J starts a new line, and so do
Shift+Enter, Ctrl+Enter and Alt+Enter in a terminal that tells them apart from
Enter.

The coach keeps one thing at a time for you, across all your projects: the
Now, in `~/.remex/now.md`, with what counts as done and the exact next step.
When you want to start something else, it first asks what happens with the
Now. When the Now has not moved for 3 days or more, it asks what got stuck
and offers a smaller next step. A finished Now goes to `done.md`; a paused one, and ideas for later, go
to `later.md`.

When you start remex in the morning, the coach says where you stopped and
the exact next step, asks how much time and energy you have, and suggests
one task of that size, with what counts as done.

There is always a current project. The sidebar marks it with `>`, and the
coach hears it with each message. While a pomodoro runs, the current project
cannot change. If remex stops in the middle of a pomodoro, the pomodoro goes
on after a restart, while its time has not run out.

## What the coach can touch

The coach runs `claude` with your own login, and with fewer tools than
Claude Code normally has:

- It reads and writes files only in `~/.remex`.
- It reads your projects' folders but never changes them. Secret files
  (`.env`, `*.pem`, `*.key`, SSH keys), `.git` and `node_modules` stay
  closed to it.
- It has no shell and no network. It cannot run `git` or `gh`.

remex gathers the facts with its own code. Nothing reaches GitHub until you
type `/create`, and `/create` creates exactly what remex showed you. The
reasons are in [ADR 0001](docs/adr/0001-coach-proposes-remex-creates.md) and
[ADR 0002](docs/adr/0002-coach-reads-project-folders.md).

## Settings

remex keeps everything in one folder, `~/.remex`. This is a full
`~/.remex/config.json`, with every default:

```json
{
  "projects": [
    { "name": "honk", "path": "~/code/honk" },
    { "name": "other", "path": "~/code/other", "read": ["~/code/other-notes"] }
  ],
  "coach": {
    "model": "sonnet",
    "language": "en"
  },
  "pomodoro": {
    "workMinutes": 25,
    "breakMinutes": 5,
    "notifications": true
  }
}
```

Every key but `projects` can be left out, and so can a whole section. A key
remex does not know is an error, so a typo never goes unseen.

| Key | What it does |
|---|---|
| `projects[].read` | More folders the coach may read for that project, besides its `path`. Each folder must exist. |
| `coach.model` | The Claude model of the coach. |
| `coach.language` | The coach's language: `en` or `es-AR`. |
| `pomodoro.workMinutes` | The length of a pomodoro. |
| `pomodoro.breakMinutes` | The length of the break after it. |
| `pomodoro.notifications` | Whether the end of a pomodoro and of a break shows a desktop notification. remex asks the terminal to show it, so it works over SSH too. A terminal that cannot show notifications ignores the request. |

Tell the coach about yourself in `~/.remex/me.md`, in your own words: who
you are, what you are after, and how you work best. remex gives the file to
the coach each time it starts, and the coach uses it to choose what to
recommend and how to talk to you:

```markdown
I work best when "done" is clear from the start.
Keep one thing at a time: when I want to start something new, ask me about the old one first.
Some days I have one good hour, some days four.
```

| Variable | What it does |
|---|---|
| `REMEX_DIR` | Another folder instead of `~/.remex`. |
| `REMEX_CLAUDE_BIN` | The `claude` program to run. |
| `REMEX_GH_BIN` | The `gh` program to run. |
| `NO_COLOR` | Turns colors off. |

remex picks a dark or a light theme from your terminal's background. Every
text color reaches the WCAG AA contrast of 4.5:1. With `NO_COLOR=1`, remex
uses your terminal's own colors, and every state is still said in words.

To build one binary for this machine into `dist/remex`:

```sh
bun run build
./dist/remex
```

## Develop

```sh
git config core.hooksPath scripts/hooks
bun run test
bun run typecheck
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for how changes land.
