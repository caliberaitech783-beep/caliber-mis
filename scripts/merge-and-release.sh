#!/usr/bin/env bash
# Merge a pull request into main and make it live, in one step
# (.github/workflows/merge-and-release.yml). No OTP and no Telegram approval
# (5 Dec 2026; before that Mr Anoop or Mr Mohit Chadda had to tap Approve).
#   1. The pull request must be open, against main, not a draft, mergeable,
#      its checks build and logbook-layout (MIS validation) both passed, and
#      every other check finished without failing; otherwise nothing is merged.
#      A pull request that lists no check is not a pass.
#   2. The PR is merged exactly as it was checked (same head commit).
#   3. The production release is started. (A merge made by a workflow's own
#      token does not start the "on push" release by itself, so it is started here.)
# Inputs: MERGE_PR, MERGE_REQUESTED_BY (optional, shown in the release report),
# GH_TOKEN/GH_REPO for gh.
set -uo pipefail
summary() { echo "$1"; echo "$1" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"; }
refuse() { summary "$1"; echo "::error::$1"; exit 1; }
# field: one value out of a JSON object.
source "$(dirname "${BASH_SOURCE[0]}")/release-api.sh"

PR="$(tr -d '[:space:]#' <<< "${MERGE_PR:-}")"
[[ "$PR" =~ ^[0-9]{1,6}$ ]] || refuse "Enter the pull request number to merge and make live."

# GitHub works out "mergeable" in the background; ask again for a short while.
for attempt in 1 2 3 4 5 6; do
  info="$(gh pr view "$PR" --json state,isDraft,baseRefName,headRefOid,title,mergeable,additions,deletions,changedFiles,statusCheckRollup,url,body)" || refuse "Pull request #${PR} could not be read."
  [[ "$(field mergeable <<< "$info")" == UNKNOWN ]] || break
  sleep 5
done
[[ "$(field state <<< "$info")" == OPEN ]] || refuse "Pull request #${PR} is not open."
[[ "$(field isDraft <<< "$info")" != true ]] || refuse "Pull request #${PR} is a draft."
[[ "$(field baseRefName <<< "$info")" == main ]] || refuse "Pull request #${PR} does not target main."
[[ "$(field mergeable <<< "$info")" == MERGEABLE ]] || refuse "Pull request #${PR} cannot be merged as it is ($(field mergeable <<< "$info")). Resolve conflicts first."
# "passed (n)" when build and logbook-layout both passed and every other check finished without failing;
# otherwise the names that block. A list with no check is not a pass (2 Dec 2026: GitHub started no check on
# PR 692 and its empty list read "passed (0)"), and logbook-layout is listed only once build has ended, so
# both are asked for by name (the jobs of .github/workflows/ci.yml; test/merge-and-release.test.mjs holds the names).
checks="$(node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const rows=JSON.parse(s).statusCheckRollup||[];
const name=r=>r.name||r.context||'check',done=r=>(r.status||'COMPLETED')==='COMPLETED'&&r.state!=='PENDING'&&r.state!=='EXPECTED';
const ok=r=>['SUCCESS','NEUTRAL','SKIPPED'].includes(r.conclusion||r.state);
const waiting=rows.filter(r=>!done(r)).map(name),failed=rows.filter(r=>done(r)&&!ok(r)).map(name);
const missing=['build','logbook-layout'].filter(must=>!rows.some(r=>name(r)===must&&done(r)&&(r.conclusion||r.state)==='SUCCESS'));
process.stdout.write(waiting.length?'waiting: '+waiting.join(', '):failed.length?'failed: '+failed.join(', '):missing.length?'missing: '+missing.join(', '):'passed ('+rows.length+')');})" <<< "$info")"
[[ "$checks" != missing* ]] || refuse "Pull request #${PR} has no passed check named ${checks#missing: }: MIS validation has not run on it, or has not reached that part yet. Nothing was merged."
[[ "$checks" == passed* ]] || refuse "Pull request #${PR} checks are not all green (${checks}). Nothing was merged."
HEAD_SHA="$(field headRefOid <<< "$info")" TITLE="$(field title <<< "$info")"
summary "PR #${PR} (${TITLE}): $(field changedFiles <<< "$info") files, +$(field additions <<< "$info") / -$(field deletions <<< "$info"); checks ${checks}."

# Merge exactly what was checked: a commit pushed meanwhile is refused by GitHub.
gh pr merge "$PR" --merge --match-head-commit "$HEAD_SHA" || refuse "GitHub refused to merge PR #${PR}. Nothing was released."
MERGED="$(gh pr view "$PR" --json mergeCommit --jq .mergeCommit.oid)"
summary "PR #${PR} merged into main (${MERGED:0:7})."

NOTE="Merged PR #${PR}${MERGE_REQUESTED_BY:+ for ${MERGE_REQUESTED_BY}}"
gh workflow run main_caliber-mis-783.yml --ref main -f when="${NOTE:0:200}" \
  || refuse "PR #${PR} is merged, but the production release could not be started. Start \"Build and deploy main to production\" with Run workflow."
summary "Production release started: ${GITHUB_SERVER_URL:-https://github.com}/${GH_REPO:-${GITHUB_REPOSITORY:-}}/actions/workflows/main_caliber-mis-783.yml"
