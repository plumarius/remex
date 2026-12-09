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

TODO: write down how to run __NAME__ for a live check. For example: the
command that starts it, the test data or fake server it needs, and how to keep
it away from the user's real files (a scratch HOME or config folder).

## Before and after images

A pull request that changes how something looks gets a before and an after
image in its description. An issue about something visual gets an image of
the problem.

Look at each PNG before you post it. Give each new screenshot a new file name:
reading a PNG again at the same path can show the old image.

`gh` cannot upload images. Push the PNG to the orphan branch `pr-images`, in a
folder named after the pull request or issue number, and link it as
`https://github.com/__OWNER__/__NAME__/raw/pr-images/<number>/<file>.png`.

## Changed tests

A refactor may change a test, for example when the refactor removes a private
field the test reached into. The changed test must check the same behavior as
before. Put the test change in its own commit, before the refactor. Show that
it still catches its bug: it passes on the old code, and it fails when you put
the bug back. Say in the pull request what changed and why it tests the same
thing.
