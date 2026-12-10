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

Type a line and press Enter: the coach answers in the chat. `/quit` or Ctrl+C
leaves remex.

remex needs the [GitHub CLI](https://cli.github.com) (`gh`) and
[Claude Code](https://claude.com/claude-code) (`claude`), both logged in. The
coach runs `claude` with your own login. It can read and write files in
remex's folder, and nothing else: no shell, no other files, no network.

## Settings

remex keeps everything in one folder, `~/.remex`. List your projects in
`~/.remex/config.json`:

```json
{
  "projects": [
    { "name": "honk", "path": "~/code/honk" },
    { "name": "other", "path": "~/code/other" }
  ],
  "model": "sonnet"
}
```

`model` is the Claude model of the coach, and `sonnet` when left out.

| Variable | What it does |
|---|---|
| `REMEX_DIR` | Another folder instead of `~/.remex`. |
| `REMEX_LOCALE` | The coach's language: `en` (the default) or `es-AR`. |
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
