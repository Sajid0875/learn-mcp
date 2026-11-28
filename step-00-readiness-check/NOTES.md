# Step 00: Readiness check – notes

Date: 2026-11-28 · Worked in the **Code** tab of Claude Desktop (the README's fallback to a Claude project).

## Tool versions

| Tool | Version | OK? |
| --- | --- | --- |
| `node --version` | v24.12.0 | ✅ (24 or later required) |
| `npm --version` | 11.6.2 | ✅ |
| `git --version` | 2.50.1 (Apple Git-155) | ✅ |
| `npx wrangler --version` | 4.169.0 | ✅ (downloaded to the npx cache on first run) |

## The seven checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Yes | Nothing needed. Forked and cloned; this file is committed, tagged `step-00-done` and pushed by me, not by Claude. |
| 2. The terminal | Yes (self-assessed) | Nothing needed. |
| 3. Reading TypeScript | Yes (self-assessed) | Nothing needed. |
| 4. HTTP, JSON and APIs | Yes | Nothing needed. `curl -i https://api.github.com/repos/panaversity/learn-mcp` returned `HTTP/2 200`, `content-type: application/json; charset=utf-8`, `"default_branch": "main"`. |
| 5. SQL basics | Yes (self-assessed) | Nothing needed. |
| 6. Keeping secrets safe | Yes (self-assessed) | Nothing needed. `.gitignore` lines 11–13 keep `.dev.vars` and `.dev.vars.*` out of Git, except `.dev.vars.example`. |
| 7. Working with Claude | Yes | Nothing needed. "Never commit or push" is enforced, not only instructed: `.claude/settings.json` denies `git commit`/`git push`, and a PreToolUse hook blocks them, even in chained commands. |

"Self-assessed" means I am confident in the skill and did not write my test answers down here.

## Setup

- Fork: `Sajid0875/learn-mcp`, cloned locally.
- Claude Code project config (in the fork): `.claude/settings.json` (deny/ask permission rules), `.claude/hooks/guard-bash.sh`, `.claude/rules/agentic-engineering.md`, custom commands `/step-spec`, `/step-verify`, `/step-review`, and read-only reviewer subagents.
- Bootcamp skills available in this session: `build-mcp-server`, `build-mcp-app`, `build-mcpb`.
