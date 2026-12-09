#!/bin/sh
# One-time setup for a repo made from plumarius/ts-template. Run it in the new
# clone:
#
#   sh scripts/setup-repo.sh
#
# A GitHub template copies files only. This script does the rest:
#
#   1. Puts the repo's name, owner and the year into the files (__NAME__ ...).
#   2. Sets how pull requests merge: squash only, PR title as the subject,
#      no body, auto-merge on, branch deleted after the merge.
#   3. Lets Actions open pull requests, which release-please needs.
#   4. Makes the triage labels that docs/agents/triage-labels.md lists.
#   5. Turns on the pre-push hook and installs the packages.
#   6. Commits, deletes this script and TEMPLATE.md, and pushes to main.
#   7. Adds the rulesets: main needs the two checks, and release tags can't
#      be moved or deleted. On a free plan, a private repo can't have
#      rulesets, so this step only warns there.
#
# Each step can run again without harm.
set -eu

cd "$(git rev-parse --show-toplevel)"
repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
owner=${repo%/*}
name=${repo#*/}
year=$(date +%Y)
say() { echo "setup-repo: $*"; }
warn() { echo "setup-repo: WARNING: $*" >&2; }

say "setting up $repo"

# 1. Placeholders.
files=$(git grep -l -e __NAME__ -e __OWNER__ -e __YEAR__ -- . ':!scripts/setup-repo.sh' ':!TEMPLATE.md' || true)
for f in $files; do
  sed -i.bak -e "s/__NAME__/$name/g" -e "s/__OWNER__/$owner/g" -e "s/__YEAR__/$year/g" "$f"
  rm "$f.bak"
done
say "1/7 filled in the name in $(echo "$files" | wc -w | tr -d ' ') files"

# 2. Merge settings.
gh api -X PATCH "repos/$repo" --silent \
  -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK \
  -F allow_auto_merge=true -F delete_branch_on_merge=true
say "2/7 squash merge only, PR title as the subject, auto-merge on"

# 3. Actions may open pull requests. An org can forbid this for all its repos;
# then the org owner must allow it in the org's Actions settings.
if gh api -X PUT "repos/$repo/actions/permissions/workflow" --silent \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true; then
  say "3/7 Actions may open pull requests"
else
  warn "could not let Actions open pull requests, so release-please can't open its release PR."
  warn "allow it in the Actions settings of the repo, or of the org if the repo's setting is grey."
fi

# 4. Labels.
label() { gh label create "$1" --color "$2" --description "$3" --force >/dev/null; }
label needs-triage d4c5f9 "Maintainer needs to evaluate this issue"
label needs-info fbca04 "Waiting on the reporter for more information"
label ready-for-agent 0e8a16 "Fully specified, ready for an agent"
label ready-for-human 1d76db "Needs a person to do it"
label wontfix ffffff "Will not be done"
say "4/7 triage labels made"

# 5. Hook and packages.
git config core.hooksPath scripts/hooks
bun install
say "5/7 pre-push hook on, packages installed"

# 6. Commit and push. The ruleset in step 7 lets admins push to main.
git rm -q scripts/setup-repo.sh TEMPLATE.md
git add -A
if git diff --cached --quiet; then
  say "6/7 nothing to commit"
else
  git commit -q -m "chore: set up the repo from ts-template"
  git push -q origin HEAD:main
  say "6/7 pushed the setup commit to main"
fi

# 7. Rulesets. GitHub Actions has integration id 15368. Admins (role 5) may
# push to main straight, for docs, chore and ci changes (see AGENTS.md).
ruleset() {
  if gh api "repos/$repo/rulesets" --jq '.[].name' 2>/dev/null | grep -qx "$1"; then
    say "ruleset \"$1\" is already there"
  elif printf '%s' "$2" | gh api -X POST "repos/$repo/rulesets" --input - --silent 2>/dev/null; then
    say "added ruleset \"$1\""
  else
    warn "could not add ruleset \"$1\". A private repo on a free plan can't have rulesets."
  fi
}
ruleset main '{
  "name": "main", "target": "branch", "enforcement": "active",
  "conditions": {"ref_name": {"include": ["~DEFAULT_BRANCH"], "exclude": []}},
  "bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}],
  "rules": [
    {"type": "deletion"},
    {"type": "non_fast_forward"},
    {"type": "required_status_checks", "parameters": {
      "strict_required_status_checks_policy": false,
      "required_status_checks": [
        {"context": "Typecheck and build", "integration_id": 15368},
        {"context": "Check commit messages", "integration_id": 15368}
      ]}}
  ]
}'
# No "creation" rule: release-please makes the tags with the default token, and
# a blocked tag looks like success to it.
ruleset "release tags" '{
  "name": "release tags", "target": "tag", "enforcement": "active",
  "conditions": {"ref_name": {"include": ["refs/tags/v*"], "exclude": []}},
  "bypass_actors": [{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}],
  "rules": [{"type": "update"}, {"type": "deletion"}]
}'
say "7/7 done. Next: write README.md, and the live-check part of docs/agents/verify-a-change.md."
