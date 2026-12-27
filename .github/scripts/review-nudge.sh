#!/usr/bin/env bash
# Asks CodeRabbit for one review: of the oldest open pull request whose newest commit it has not
# reviewed. Run hourly by .github/workflows/review-nudge.yml, because the free plan reviews about
# one pull request an hour and answers "Review limit reached" to the rest.
#
#   GITHUB_REPOSITORY=owner/name DRY_RUN=1 bash .github/scripts/review-nudge.sh   says what it would do
#
# It gives up on a commit after MAX_NUDGES requests, so a pull request CodeRabbit will not review
# (or a setup in which it does not answer this account) is not asked about for ever.
set -euo pipefail

repo="${GITHUB_REPOSITORY:?set GITHUB_REPOSITORY to owner/name}"
bot='coderabbitai[bot]'
max="${MAX_NUDGES:-3}"
# The same titles .coderabbit.yaml tells CodeRabbit to leave alone, lower case.
skip_titles='wip|\[skip review\]'

gh pr list --repo "$repo" --state open --limit 100 --json number,isDraft,headRefOid,title,createdAt \
  --jq 'sort_by(.createdAt) | .[] | select(.isDraft | not) | [.number, .headRefOid, .title] | @tsv' |
while IFS=$'\t' read -r number sha title; do
  if printf '%s' "$title" | tr '[:upper:]' '[:lower:]' | grep -Eq "$skip_titles"; then
    echo "#$number: skipped by its title"
    continue
  fi
  comments=$(gh api --paginate "repos/$repo/issues/$number/comments" --jq '.[] | {user: .user.login, body}' | jq -s .)
  reviews=$(gh api --paginate "repos/$repo/pulls/$number/reviews" --jq '.[] | {user: .user.login, commit: .commit_id}' | jq -s .)
  # Reviewed: it left a review of this commit, or its summary names this commit and is not the limit notice.
  reviewed=$(jq -n --argjson c "$comments" --argjson r "$reviews" --arg bot "$bot" --arg sha "$sha" \
    '([$r[] | select(.user == $bot and .commit == $sha)] | length > 0)
      or ([$c[] | select(.user == $bot and (.body | contains($sha)) and (.body | contains("Review limit reached") | not))] | length > 0)')
  if [ "$reviewed" = true ]; then
    echo "#$number: reviewed at ${sha:0:7}"
    continue
  fi
  asked=$(jq -n --argjson c "$comments" --arg mark "review-nudge $sha" '[$c[] | select(.body | contains($mark))] | length')
  if [ "$asked" -ge "$max" ]; then
    echo "#$number: asked $asked times about ${sha:0:7} already, leaving it"
    continue
  fi
  if [ -n "${DRY_RUN:-}" ]; then
    echo "#$number: would ask for a review of ${sha:0:7} (asked $asked times so far)"
  else
    gh pr comment "$number" --repo "$repo" --body "@coderabbitai review

<!-- review-nudge $sha -->"
    echo "#$number: asked for a review of ${sha:0:7}"
  fi
  # One an hour is all the plan gives.
  break
done
