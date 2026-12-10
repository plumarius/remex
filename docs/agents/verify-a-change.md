# Verify a change before its pull request

Passing CI is not a review, and unit tests are not a live check. Every change
goes through these steps, in this order, before its pull request opens.

1. Commit the change.
2. Check the diff against each rule in `docs/design-rules.md`. Then run
   `/code-review` and fix what it finds. Do this for work another agent
   wrote too, before you vouch for it.
3. Run `/simplify` and apply its cleanups.
4. Check the change live, on this final code (see below). The step is done
   when each item of the checklist has an observed result.
5. When the change shows on screen, make before and after images (see below).
6. Open the pull request. Its "Checks" section lists what you ran live, and
   names anything you did not run, and why.

## Check the change live

Make a checklist from the diff. Each setting, command, flag, or code path that
the change adds or alters gets one live step, with a result you observed:
output in the terminal, a response from the server, a line in a log. Add a
step for each way the change meets another feature.

Run remex in tmux, so you can type into it and read the screen:

```sh
S=$(mktemp -d)
tmux new-session -d -s check -x 110 -y 30 "REMEX_DIR=$S bun run start"
tmux send-keys -t check 'hello' Enter
tmux capture-pane -t check -p
```

### GitHub

remex reads GitHub through `gh`. Live checks use `dev/fakegh` instead, which
answers with fixed data and makes no network call: `remex-demo/big` has two
open milestones, and every other repo has none. `FAKEGH_FAIL=1` makes every
call fail, as with no network.

```sh
REMEX_DIR=$S REMEX_GH_BIN=dev/fakegh bun run start
```

Give each scratch project a clone with that origin:

```sh
git init -q $S/big && git -C $S/big remote add origin git@github.com:remex-demo/big.git
```

A tmux server may have no access to the macOS keychain, so the real `gh` in it
says it is not logged in, while `gh` in your shell works. To check real data,
call the code from your shell, such as `bun -e` with `readFacts(spawnGh("gh"), repo)`.

### The coach

The coach runs the `claude` CLI. Live checks use `dev/fakeclaude` instead,
which streams a fixed answer in the same stream-json form, so a check does not
spend the user's tokens:

```sh
REMEX_DIR=$S REMEX_CLAUDE_BIN=dev/fakeclaude bun run start
```

It says back the last line of its prompt. `FAKECLAUDE_FAIL=1` fails before any
text, as a stale session does; `FAKECLAUDE_FAIL=midway` fails halfway;
`FAKECLAUDE_FAIL=login` answers as a `claude` that is not logged in.
`FAKECLAUDE_DELAY_MS` sets the time between pieces, and `FAKECLAUDE_LOG`
names a file that gets the arguments of each run.

A change to the coach prompt, or to the flags remex passes to `claude`, needs
the real `claude`. Keep that check to a few turns, and say in the pull request
how many you ran. As with `gh`, call the code from your shell when the tmux
server cannot reach the keychain.

### Keep remex away from the user's real files

All of the user's data lives in `REMEX_DIR`, which is `~/.remex` when the
variable is not set. A live check that leaves it out reads and writes the
user's real projects, transcripts and days. Give every run its own scratch
folder, as above, and never set `REMEX_DIR` to a folder under this repo.

Stop remex with `/quit`, or close the tmux session you started it in.

### Colors and narrow terminals

- `NO_COLOR=1` turns every color off. Check that the screen still says
  everything in words.
- A terminal with a light background gets the light theme. To try it without
  changing your terminal, run remex in a terminal set to a light profile.
- Below 80 columns the sidebar hides. Try a change at `-x 70` too, and resize
  the session with `tmux resize-window -t check -x 120`.

## Before and after images

A pull request that changes how something looks gets a before and an after
image in its description. An issue about something visual gets an image of
the problem.

1. Run remex from main and from the branch side by side, each with its own
   scratch `REMEX_DIR`, in two tmux sessions of the same size. Run "before"
   from a fresh worktree of origin/main, not from the main checkout, which
   may be out of date:

   ```sh
   git fetch origin
   git worktree add --detach ../remex-before origin/main
   (cd ../remex-before && bun install)
   S1=$(mktemp -d); S2=$(mktemp -d)
   tmux new-session -d -s before -x 100 -y 28 -c ../remex-before "REMEX_DIR=$S1 bun run start"
   tmux new-session -d -s after -x 100 -y 28 "REMEX_DIR=$S2 bun run start"
   ```

   Remove `../remex-before` when you are done.

2. Send both the same keys, then capture each pane with its colors:
   `tmux capture-pane -t before -e -p > before.ansi`, and the same for
   `after`. In a Rex terminal, `rex capture -b BLOCK --format=html` gives HTML
   straight away.
3. Turn the captures into HTML with a small ANSI-to-HTML script, put both in
   one page side by side, and screenshot it:

   ```sh
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
     --screenshot=out.png --window-size=W,H file://$PWD/page.html
   ```

   Give each new screenshot a new file name: reading a PNG again at the same
   path can show the old image. Look at the PNG before you post it. When
   colors matter, check the `rgb()` values in the capture, not only the image.
4. `gh` cannot upload images. Push the PNG to the orphan branch `pr-images`,
   in a folder named after the pull request or issue number, and link it as
   `https://github.com/plumarius/remex/raw/pr-images/<number>/<file>.png`.

## Changed tests

A refactor may change a test, for example when the refactor removes a private
field the test reached into. The changed test must check the same behavior as
before. Put the test change in its own commit, before the refactor. Show that
it still catches its bug: it passes on the old code, and it fails when you put
the bug back. Say in the pull request what changed and why it tests the same
thing.
