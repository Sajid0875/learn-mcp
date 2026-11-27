#!/usr/bin/env bash
# PreToolUse hook for the Bash tool.
#
# Why: permission rules match a command's prefix, but Claude can chain commands
# ("cd step-01 && git push"). This hook reads the whole command and blocks the
# few things this fork never lets Claude do, whatever the model decides:
#   - git writes to history or remotes (the learner commits, tags and pushes in GitHub Desktop)
#   - deleting or moving the original transcripts
#   - printing local secret files (.dev.vars / .env, except the *.example templates)
#
# Contract (Claude Code hooks): the event arrives as JSON on stdin.
# Exit 0 = allow. Exit 2 = block, and stderr is shown to Claude as the reason.
# Any other exit code does NOT block, so this script only ever exits 0 or 2.

set -u

if ! command -v jq >/dev/null 2>&1; then
  echo "guard-bash: jq not found, hook skipped (permission rules still apply)" >&2
  exit 0
fi

cmd="$(jq -r '.tool_input.command // empty' 2>/dev/null)"
[ -z "$cmd" ] && exit 0

block() {
  echo "Blocked by .claude/hooks/guard-bash.sh: $1" >&2
  echo "If the learner wants this done, they run it themselves (GitHub Desktop or their own terminal)." >&2
  exit 2
}

# "git" optionally followed by global options such as -C <dir> or --no-pager.
GIT='(^|[;&|(`[:space:]])git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+|[[:space:]]+--[a-z-]+(=[^[:space:]]+)?)*[[:space:]]+'

if printf '%s' "$cmd" | grep -Eq "${GIT}(commit|push|rebase|filter-branch|filter-repo|clean|cherry-pick|am|replace)([[:space:]]|$)"; then
  block "git commit/push/rebase/clean and other history or remote writes are reserved for the learner."
fi
if printf '%s' "$cmd" | grep -Eq "${GIT}reset([[:space:]].*)?--hard"; then
  block "git reset --hard discards work."
fi
# Creating, moving or deleting tags is blocked; listing (git tag, -l, --list, -n) is allowed.
if printf '%s' "$cmd" | grep -Eq "${GIT}tag[[:space:]]+(-a|-s|-f|-d|-m|--delete|--force|--annotate|[^-[:space:]])"; then
  block "tags (step-NN-done) are created by the learner in GitHub Desktop."
fi
if printf '%s' "$cmd" | grep -Eq '(^|[;&|(`[:space:]])gh[[:space:]]+(pr[[:space:]]+(create|merge|close|edit|review)|repo[[:space:]]+(delete|sync|fork|create)|release[[:space:]]+create)'; then
  block "pull requests, releases and repo changes are the learner's call (and never to panaversity/learn-mcp)."
fi

# The original transcripts must never be deleted, moved or overwritten.
if printf '%s' "$cmd" | grep -q 'transcripts'; then
  if printf '%s' "$cmd" | grep -Eq '(^|[;&|(`[:space:]])(rm|rmdir|mv|unlink|shred|truncate|trash|git[[:space:]]+rm|git[[:space:]]+mv)([[:space:]]|$)|>[[:space:]]*[^[:space:]]*transcripts/'; then
    block "the transcripts/ folder is source material and must not be deleted, moved or overwritten."
  fi
fi

# Never print secret files into the conversation. Templates (*.example) are fine.
stripped="$(printf '%s' "$cmd" | sed -E 's/\.(dev\.vars|env)\.example//g')"
if printf '%s' "$stripped" | grep -Eq '(^|[;&|(`[:space:]])(cat|less|more|head|tail|bat|nl|grep|rg|awk|sed|xxd|od|strings|base64|source|open)([[:space:]][^;&|]*)?\.(dev\.vars|env)([.[:space:]]|$)'; then
  block "reading .dev.vars or .env would put secrets into the chat. Ask the learner to confirm key names instead."
fi

exit 0
