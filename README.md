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

Type a line and press Enter. `/quit` or Ctrl+C leaves remex.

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
