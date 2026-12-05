#!/usr/bin/env bash
# Decides whether this run releases main to production. Writes deploy=true|false
# to $GITHUB_OUTPUT.
# Owner, 5 Dec 2026: a merge to main is released at once, at any time, with no
# OTP and no Telegram approval. (Before that: seven fixed windows a day, and an
# urgent release needed an Approve tap or the owner's OTP.)
#   - A merge to main (push): releases, unless main has nothing new since the
#     commit Pulse-II serves, or only documentation (docs/**, top-level *.md)
#     changed since then.
#   - Run workflow (also started by "Merge a PR and make it live"): releases main now.
# Inputs: GITHUB_EVENT_NAME, RELEASE_COMMIT, GITHUB_OUTPUT.
# For tests: RELEASE_WINDOW_HEALTH_FILE replaces the live health check with a file.
set -uo pipefail

# decide true|false [approval]. The approval says how a release was started:
#   merge  - a merge (push) to main
#   manual - Run workflow, or "Merge a PR and make it live"
decide() {
  echo "deploy=$1" >> "$GITHUB_OUTPUT"
  if [[ -n "${2:-}" ]]; then echo "approval=$2" >> "$GITHUB_OUTPUT"; fi
  echo "Deploy now: $1${2:+ (started by: $2)}"; exit 0
}
summary() { echo "$1"; echo "$1" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"; }

if [[ "${GITHUB_EVENT_NAME:-}" == "workflow_dispatch" ]]; then
  summary "Run workflow: releasing main now."
  decide true manual
fi
if [[ "${GITHUB_EVENT_NAME:-}" != "push" ]]; then decide false; fi

HEALTH="${RELEASE_WINDOW_HEALTH_FILE:-}"
if [[ -z "$HEALTH" ]]; then
  HEALTH="${RUNNER_TEMP:-/tmp}/release-window-health.json"
  curl --fail --silent --max-time 15 https://pulse-ll.cmll.in/api/health -o "$HEALTH" || rm -f "$HEALTH"
fi
LIVE=''
if [[ -f "$HEALTH" ]]; then
  LIVE="$(node -e "const h=require(require('path').resolve(process.argv[1]));if(/^[0-9a-f]{40}$/.test(h.commit||''))process.stdout.write(h.commit)" "$HEALTH" 2>/dev/null || true)"
fi
echo "Pulse-II serves ${LIVE:-an unknown commit}; main is ${RELEASE_COMMIT}."

if [[ "$LIVE" == "$RELEASE_COMMIT" ]]; then
  summary "Nothing new on main since the last release. Nothing deployed."
  decide false
fi

# Unknown live commit: release, so production never stays behind main.
if [[ ! "$LIVE" =~ ^[0-9a-f]{40}$ ]]; then decide true merge; fi
git cat-file -e "${LIVE}^{commit}" 2>/dev/null || git fetch --quiet --depth=50 origin "$LIVE" 2>/dev/null || true
if ! git cat-file -e "${LIVE}^{commit}" 2>/dev/null || ! git merge-base --is-ancestor "$LIVE" "$RELEASE_COMMIT" 2>/dev/null; then
  decide true merge
fi

CHANGED="$(git diff --name-only "$LIVE" "$RELEASE_COMMIT")"
echo "Files changed since the last release:"
echo "${CHANGED:-(none)}"
if [[ -z "$CHANGED" ]] || ! grep -qvE '^docs/|^[^/]+\.md$' <<< "$CHANGED"; then
  summary "Only documentation changed since the last release. Nothing deployed."
  decide false
fi
summary "Merged to main: releasing now."
decide true merge
