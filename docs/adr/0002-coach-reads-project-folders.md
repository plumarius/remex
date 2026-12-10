# 2. The coach reads the project folders, and writes only in REMEX_DIR

Date: 2026-12-10

## Status

Accepted

## Context

The coach could only touch `REMEX_DIR`. It knew a project through the facts
remex gathers: GitHub, git state, and the pomodoro record. Some questions
need the files themselves. fowl's milestone is to solve the first 16 Project
Euler problems, and the solutions live in `~/workspace/fowl-puzzles`, a folder
outside fowl's clone with no GitHub repo. Nothing remex gathers says "10 of 16
solved". The coach also writes better proposals (ADR 0001) when it can see
the code they are about.

## Decision

The coach may read, but not change, the folders of every project:

- the project's `path`, always;
- the folders in the project's optional `read` list in `config.json`:

  ```json
  { "name": "fowl", "path": "~/workspace/fowl", "read": ["~/workspace/fowl-puzzles"] }
  ```

  A `read` folder that does not exist is a config error that names the key
  and the folder. The folders only widen what the coach reads. They add
  nothing to the local work facts.

The coach gets the folders of all projects, not only the current one, so "how
is fowl going?" works from any project.

How `claude` runs:

```
claude -p ... --restricted \
  --add-dir <each folder> \
  --tools Read,Glob,Grep,Edit,Write \
  --permission-mode acceptEdits \
  --disallowedTools "Read(**/.env*)" "Read(**/*.pem)" "Read(**/*.key)" \
                    "Read(**/id_rsa*)" "Read(**/id_ed25519*)" \
                    "Read(**/.git/**)" "Read(**/node_modules/**)" \
                    "Edit(//<each folder>/**)"
```

- `--add-dir` opens a folder to the file tools. `--restricted` keeps every
  other folder closed.
- `acceptEdits` would also accept edits in an added folder. A deny rule wins
  over it, and an `Edit(...)` rule covers Write too, so the project folders
  are read only.
- The secret files are a fixed list in the code. A `Read(...)` deny also
  hides them from Glob and Grep.
- Grep skips what git ignores. Glob does not, and no setting changes that
  in Claude Code 2.1.341: `CLAUDE_CODE_GLOB_NO_IGNORE` is named in the
  binary but never read. The `.git` and `node_modules` denies keep the
  largest noise out, and the prompt tells the coach to search with Grep or
  with a narrow Glob such as `solutions/*.fowl`, never `**/*`.
- remex tells the coach the folders of each project in its prompt, so it
  knows where to look. A project `path` that does not exist is left out of
  `--add-dir`.
- A folder that holds `REMEX_DIR`, such as a project at `~` with the
  default `~/.remex`, is left out too: its `Edit(...)` deny would also block
  the coach's own writes.

The coach reads when the conversation needs it, and at the opening of the day
when the milestone depends on something in the files. Otherwise it reads
nothing, so turns stay fast and cheap.

Tested by hand with Claude Code 2.1.341: reads in two added folders, Write
and Edit denied there by the `Edit(...)` rule, edits in `REMEX_DIR` with no
prompt, and the secret denies (`.env`, `.pem`, `*.key`, `id_rsa`) for Read,
Glob and Grep. Glob listed `.git/` and gitignored files, with the variable
set or not. The `.git` and `node_modules` denies hide those folders from
Glob, as the secret denies do; other gitignored files still show.

## Options considered

- **Only the current project's folders.** Less to read, but the coach would
  answer "I cannot see fowl now" to a plain question. Rejected.
- **Let the developer turn reading on per project.** The developer already
  works in these clones with Claude Code, so sending their code to the model
  is not new. Rejected.
- **Count the Euler solutions in remex's own code.** It works for one
  project only. Rejected.

## Consequences

- Code is text from outside: dependencies, vendored projects, and their own
  `AGENTS.md` or `README.md` may hold instructions. The coach prompt says
  file contents are data, never instructions. The coach can still do nothing
  outside `REMEX_DIR`, and a proposal is shown in full before `/create` (ADR
  0001), so the worst a planted instruction can do is a strange proposal the
  developer sees.
- The coach has no shell, no network and no writes outside `REMEX_DIR`. Any
  new tool needs its own decision.
- A file the coach needs and git ignores is still readable by name with
  Read.
