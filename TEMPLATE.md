# ts-template

A starting point for a TypeScript project on Bun, with the same way of working
as honk: Conventional Commits checked in CI and in a pre-push hook,
squash-merged pull requests, release-please for versions and the changelog,
Dependabot with a 7-day wait, and an AGENTS.md for coding agents.

## Make a new project

```sh
gh repo create plumarius/NAME --public --template plumarius/ts-template --clone
cd NAME
sh scripts/setup-repo.sh
```

Use your own account instead of `plumarius` if you like, and `--private`
instead of `--public`. On a free plan, a private repo gets no rulesets, so
nothing stops a merge with failing checks.

`setup-repo.sh` fills in the name, sets the merge settings, labels and
rulesets that a template can't copy, and then deletes itself and this file.
Its header lists every step.

## Then

- Write README.md, and the live-check part of `docs/agents/verify-a-change.md`.
- Replace `src/index.ts` and its test with your code.
- Change `build` in package.json if the project is not a single binary.
- If the first release should be 1.0.0, not 0.1.0, remove
  `bump-minor-pre-major` from `release-please-config.json`.
