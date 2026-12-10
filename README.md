# remex

remex is a project coach in your terminal, for one developer with several
projects of their own. It helps the projects move forward and get finished.

## Run it

remex runs on [Bun](https://bun.sh).

```sh
git clone https://github.com/plumarius/remex.git
cd remex
bun install
bun run start
```

Type a line and press Enter: the coach answers in the chat. Ctrl+J starts a
new line, and so do Shift+Enter, Ctrl+Enter and Alt+Enter in a terminal that
tells them apart from Enter. Up and Down bring back the lines you sent
before, also after a restart. A line that starts with `/` is a command:

| Command | What it does |
|---|---|
| `/pomodoro server login` | Starts 25 minutes of work on the current project, with the intention "server login". A 5 minute break follows by itself. |
| `/project remex` | Makes `remex` the current project: the one you work on now. A click on a project in the sidebar does the same. |
| `/stop` | Ends the pomodoro early, and its minutes still count. During a break, ends the break. |
| `/close` | Ends the day: the coach sets the day's numbers next to the plan, asks how you saw it and where to restart, and saves the record in `days/`. |
| `/quit` | Leaves remex, like Ctrl+C. |

There is always a current project. The sidebar marks it with `>`, the coach
hears it with each message, and remex keeps it across restarts. `/pomodoro`
works on it, and while a pomodoro runs, the current project cannot change.

Tab completes the word at the cursor: a command name, or the project of
`/project`. With one match it goes in at once. With several, the best one goes
in and a list shows them all: Tab, Shift+Tab, Up and Down put the next or
previous match in, typing goes on from the match, Enter closes the list and
keeps the match, and Esc puts back what you typed. `/po` finds `/pomodoro`,
and `/project ho` finds `honk`.

The status bar counts down, and the sidebar shows each project's focused time
of the day. A pomodoro never calls the coach. If remex stops in the middle of
one, it goes on after a restart while its time has not run out.

remex needs the [GitHub CLI](https://cli.github.com) (`gh`) and
[Claude Code](https://claude.com/claude-code) (`claude`), both logged in. The
coach runs `claude` with your own login. It can read and write files in
remex's folder. It can read, but not change, your projects' folders, except
secret files such as `.env` or `*.key`, `.git` and `node_modules`. Nothing
else: no shell, no other files, no network.

## Settings

remex keeps everything in one folder, `~/.remex`. List your projects in
`~/.remex/config.json`:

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

The file has one section for each feature. Every key but `projects` can be
left out, and so can a whole section: it then has the value above. A key remex
does not know is an error, so a typo never goes unseen.

| Key | What it does |
|---|---|
| `projects[].read` | More folders the coach may read for that project, besides its `path`. Each folder must exist. |
| `coach.model` | The Claude model of the coach. |
| `coach.language` | The coach's language: `en` or `es-AR`. |
| `pomodoro.workMinutes` | The length of a pomodoro. |
| `pomodoro.breakMinutes` | The length of the break after it. |
| `pomodoro.notifications` | Whether the end of a pomodoro and of a break shows a desktop notification. remex asks the terminal to show it, so it works over SSH too; a terminal that cannot show notifications ignores the request. |

| Variable | What it does |
|---|---|
| `REMEX_DIR` | Another folder instead of `~/.remex`. |
| `REMEX_CLAUDE_BIN` | The `claude` program to run. |
| `REMEX_GH_BIN` | The `gh` program to run. |
| `NO_COLOR` | Turns colors off (see below). |

To build one binary for this machine into `dist/remex`:

```sh
bun run build
./dist/remex
```

## Colors

remex picks a dark or a light theme from your terminal's background. Every
text color reaches the WCAG AA contrast of 4.5:1 against remex's background.
Set `NO_COLOR=1` to turn colors off: remex then uses your terminal's own
colors, and every state is still said in words.

## Develop

```sh
git config core.hooksPath scripts/hooks
bun run test
bun run typecheck
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for how changes land.
