# Contributing to __NAME__

Thanks for helping. This page explains how to report a problem, how to set up
the code, and what a pull request needs before it can merge.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md). In
short: be excellent to each other.

## Report a bug or ask for a feature

Open an issue on [GitHub Issues](https://github.com/__OWNER__/__NAME__/issues).
For a security problem, do not open a public issue. Report it privately, as
[SECURITY.md](SECURITY.md) explains.

Before you start on a large change, open an issue first, so we can agree on the
design before you write the code.

## Set up

__NAME__ runs on [Bun](https://bun.sh).

```sh
git clone https://github.com/__OWNER__/__NAME__.git
cd __NAME__
bun install
git config core.hooksPath scripts/hooks
```

The last line turns on the pre-push hook. It runs the typecheck and the tests
before every push.

```sh
bun run start
bun run typecheck
bun run test
bun run build
```

[docs/design-rules.md](docs/design-rules.md) lists the rules for types and
function signatures that a review checks. [GLOSSARY.md](GLOSSARY.md) explains
the words the code uses, and [docs/adr/](docs/adr/) records the larger design
decisions.

## Pull requests

Make one pull request per user-visible change, on its own branch. Commits on
the branch can say anything. The pull request is squash merged into one commit
on main, and its title becomes that commit's subject.

The title follows [Conventional Commits](https://www.conventionalcommits.org).
For `feat`, `fix` and `perf`, it also becomes one line in CHANGELOG.md, so write
it for people who use __NAME__, in the imperative, lowercase after the colon:

```
feat: export the report as CSV
fix: an empty config file no longer crashes the start
```

[AGENTS.md](AGENTS.md) has the full rules: the types, breaking changes, and how
to list several changelog lines when one pull request holds more than one
change.

A pull request merges only after the `Typecheck and build` and
`Check commit messages` checks pass. Add tests for the change: a fix gets a
test that fails without it.

## Releasing

[release-please](https://github.com/googleapis/release-please) keeps a pull
request open, such as "chore(main): release 0.2.0", that sets the next version
in `package.json` and adds its section to `CHANGELOG.md`. It writes both from
the commit messages. To release, merge that pull request.

## License

By contributing, you agree that your contribution is licensed under the
[MIT License](LICENSE).
