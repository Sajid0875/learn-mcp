# Transcript Verification

Audit of the CampusX "Agentic Coding using Claude Code" transcripts against this knowledge base. First pass 2026-11-27 (session 1); full audit, gap-filling, backup check and usability review on 2026-11-27 (session 2).

**How the audit was done:** every transcript was read in full during session 1 (that content was still available for session 2's comparison). Each transcript was compared topic by topic with the knowledge base, and the gaps found were filled from the transcript. Then 26 specific facts added or relied on in session 2 were grep-checked against the transcript files: all 26 were found in the transcript they're cited from. Claude Code behaviour was checked against the official docs at `code.claude.com/docs/en/` (hooks, sub-agents, skills, settings, permissions, memory).

## 1. Source files

| Item | Finding |
| --- | --- |
| Folder | `transcripts/` (the request said `transcriptions/`; no folder by that name exists) |
| Count | **15** `.txt` files, ~26,700 words, Hindi (Devanagari) with English technical terms |
| Readability | All 15 readable. None truncated or empty. |
| Form | **01–05 are raw speech-to-text** (full narration). **06–15 are condensed**: one or two raw intro paragraphs, then structured English notes (NotebookLM style), 375–1,569 words each. |
| Consequence | For 06–15 the knowledge base can only be as complete as the notes. Demos in those videos are summarised in the source, so they are summarised here. "COMPLETE" below means complete against the transcript text, not against the full video. |
| Transcription errors | "क्लॉट कोड" = Claude Code, "वाइप कोडिंग" = vibe coding; Ollama model names garbled. Terms normalised; garbled names not stated as fact. |

## 2. Coverage matrix

Status = after session 2's gap-filling. "Initially" shows the status found at the start of the audit.

| Transcript | Main topics | Knowledge-base location | Verification status | Missing information |
| --- | --- | --- | --- | --- |
| **T01** `01 - Learn AI Coding the Right Way (No Vibe Coding).txt` | Vibe coding (definition, 3-step loop, fine for MVPs/hackathons, not high-stakes); agentic coding; role shift to "manager"; why Claude Code over Cursor/Windsurf/Codex/Replit/Lovable; series project (expense tracker features); goals, audience, prerequisites | fundamentals §1; practical-workflows §8 | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: the 4 reasons for choosing Claude Code, the series goals and audience, the project feature list. Added. |
| **T02** `02 - How to Setup Claude Code on your System - Run Claude for Free.txt` | Paid plan; install; first run (trust folder, browser auth); VS Code + terminal layout; bash mode `!` and why; venv/pip/run commands; starter-project rationale; GitHub repo setup commands; 3 orientation questions; Ollama cloud/local models, usage limits, RAM sizing; OpenRouter/OpenCode | fundamentals §2, §3, §5; commands "First-time setup"; practical-workflows §6 | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: git init → push sequence, VS Code layout, starter-project rationale, Ollama usage figures and RAM guidance. Added. Ollama details flagged [⚠] as unverified and out of scope. |
| **T03** `03 - Slash Commands in Claude Code.txt` | Built-in vs custom commands; sessions (ID, history, auto-saved, `claude -r`, `/resume`); session hygiene (one task, `/rename`, commit at milestones); `/btw`, `/export`; `/logout` `/login` and login methods; models and Opus→Sonnet pattern; `/model`, `/usage`, `/extra-usage`, `/stats`, `/insights`, `/config`; `/permissions` (tabs, 3 scopes, `Bash(git init)`, settings.local.json); `/theme`, `/voice`; `/` lists all | fundamentals §4, §9–12; commands cheat sheet | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: `/btw` runs while Claude keeps working; the login-method choices; `/extra-usage` top-up amounts; how to verify and undo a permission rule; widen the window to read descriptions. Added. The model comparison table's numbers are not spoken in the transcript, so they can't be captured; noted [⚠]. |
| **T04** `04 - Making Code Changes using Claude Code - How to Add Image as Context.txt` | Prepared, polished prompts; `/rename`; `@` mentions; diff approval (green/red); browser check + commit per change; follow-up iteration; image → code; wrong-filename mistake; 7-requirement modal prompt; `/usage` and `/exit` at the end; simple workflow vs complex features | fundamentals §6–8; commands "Example prompts" | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: reading the diff colours, the "match the theme" follow-up pattern, the explicit point that this workflow is only for small edits, the end-of-session usage check. Added. |
| **T05** `05 - Context Window Management in Claude Code.txt` | Context and context window; 6 sources of context; 200k / 1M; fresh window per session; input and output tokens (~6×); statelessness and turn arithmetic; 4× saving from one feature per session; subagents; reserved tokens (~6k, ~8k, ~33k buffer, ~150k usable); `/context`; cost, workflow, quality; auto-compact, `/compact`, `/clear`; 5 best practices; terminal vs VS Code | context-management (all); fundamentals §2 | **COMPLETE** | Nothing missing. `.claudeignore` corrected (not supported); numbers flagged [⚠] as version-dependent. |
| **T06** `06 - Claude.md - The Most Important File in Claude Code.txt` | Why CLAUDE.md; persistent system prompt; manual vs `/init` (4 reasons, how `/init` works, ~30%); 7 ideal sections; rules of thumb; scaling (rules, imports, subdirectories); `.claude` folder scopes; auto memory, `/memory` | claude-md-and-memory (all); practical-workflows §6–7 | **COMPLETE** | Nothing missing. `memory.md` → `MEMORY.md` and rules loading corrected against docs. |
| **T07** `07 - Spec-Driven Development in Claude Code.txt` | Vibe coding problem (loss of control, auth example); SDD definition; 6 spec sections; 7-step workflow; vibe vs SDD comparison; series implementation (branch, spec, Plan Mode, validate, PR) | planning §1–4; fundamentals §1 | **COMPLETE** | Nothing missing. |
| **T08** `08 - Plan Mode in Claude Code - Ultraplan Mode.txt` | Recap; Feature 01 database setup (schemas, seed data, `db.py` helpers); 6-step execution with git; Plan Mode (definition, Shift+Tab ×2, `/plan`, prompt, "implement with manual approvals"); validation list; git cleanup; Opus/Sonnet split; extended thinking; effort; Ultraplan | planning §4–5; practical-workflows §8 | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: the exact table fields in the example spec, and the "implement with manual approvals" choice. Added. |
| **T09** `09 - Claude Code Custom Slash Commands - Stop Repeating Prompts.txt` | Definition; project vs user scope; frontmatter (`description`, `allowed-tools`, `argument-hint`), `$ARGUMENTS`, restart; `/seed_user`, `/seed_expense`, `/create_spec` (5 steps); Features 02 and 03 | skills-and-custom-commands §1; planning §4; practical-workflows §8 | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: what Features 02 (registration) and 03 (login/logout) contained. Added to the worked-example table. Tool names corrected. |
| **T10** `10 - Claude Code Skills Full Guide.txt` | Skills work in chat, Cowork and Code; problem; 5 reasons long prompts fail; definition; folder structure; progressive disclosure (3 levels); personal vs project; 3 ways to create; demo with `/rewind`; commands merged into skills (`disable-model-invocation`) | skills-and-custom-commands §2–4; practical-workflows §8 | **COMPLETE** | Nothing missing. `SKILL.md` casing corrected. |
| **T11** `11 - Claude SubAgents - Solve Context and Token Cost Problems.txt` | Statelessness cost (30k → 75k tokens); lost in the middle; definition; 4 advantages; 6 use cases; built-ins; implicit vs explicit; demo (`agents-observe`, ~147k free, 3 parallel agents) | subagents §1–3; hooks §5; practical-workflows §8 | **COMPLETE** | Nothing missing. Built-in names corrected. |
| **T12** `12 - Claude Custom Subagents (Build Your Own AI Workers).txt` | Why custom; file structure and frontmatter; `/agents` vs manual; test pipeline (sequential) and review pipeline (parallel) with named agents; orchestrating commands; Feature 06 date filter; 73/76; f-string SQL fix | subagents §4; code-review §1; testing §1; practical-workflows §8 | **COMPLETE** (initially PARTIALLY COVERED) | Was missing: the four agents' names and exact jobs (e.g. tests written to `tests/test_<feature>.py`), the sequential vs parallel pattern, the date-filter feature. Added. |
| **T13** `13 - Claude and MCP Explained.txt` | MCP definition; before vs after; default tools vs MCP; SQLite (stdio), Figma (OAuth, "Analytics coming soon" page), GitHub (PAT) demos; Feature 07; GitHub automation; 6 recommended servers; install few, `claude mcp remove` | mcp-integrations §1–4; practical-workflows §8 | **COMPLETE** | Nothing missing. |
| **T14** `14 - Hooks in Claude Code - Full Theory and Practical Use.txt` | LLM vs harness; risks; CLAUDE.md "98%"; deterministic guardrails; agent loop; 6 events; definition; structure; stdin JSON, exit 0/2; 5 use cases; Feature 08; `PreToolUse` DB-delete block; `PostToolUse` `black`; `/ship-feature` | hooks-and-automation §1–5; skills §1 (`/ship-feature`) | **COMPLETE** (initially PARTIALLY COVERED, minor) | Was missing: the "98%" figure. Added, flagged [⚠] as illustrative. |
| **T15** `15 - Plugins in Claude Code - Complete Guide and Deployment.txt` | Persona story; what plugins bundle; plugin folder structure; marketplaces (official, third-party); Feature 09; Vercel vs Railway; Railway CLI + plugin deploy (gunicorn, Procfile, live URL); series wrap-up | plugins (all); practical-workflows §8 | **COMPLETE** | Nothing missing. Plugin file layout flagged [⚠]. |

**Totals:** 15 files. **15 COMPLETE** after gap-filling (initially 7 complete, 8 partially covered, 0 not covered). 0 unreadable.

## 3. Corrections against current official docs

| # | Transcript claim | Current docs (2026-11-27) | KB status |
| --- | --- | --- | --- |
| 1 | Tool names `FileRead`, `FileEdit`, `FileWrite` (T09, T12, T14) | `Read`, `Edit`, `Write`, `Bash`, `Grep`, `Glob`, `WebFetch`… | Corrected |
| 2 | `skill.md` (T10) | `SKILL.md` | Corrected |
| 3 | "Claude Explore / Plan / General-Purpose" (T11) | `Explore`, `Plan`, `general-purpose` | Corrected |
| 4 | Use `.claudeignore` (T05) | Not supported; use `Read(...)` deny rules | Corrected |
| 5 | `memory.md`, top 200 lines (T06) | `MEMORY.md`; first 200 lines or 25KB | Corrected |
| 6 | `.claude/rules/` loads lazily (T06) | Loads at launch unless `paths:` frontmatter | Corrected |
| 7 | Six hook events (T14) | ~30 events | Extended |
| 8 | Exit 0 allow / 2 block (T14) | Correct; other non-zero codes don't block | Extended |
| 9 | Hook "event / matcher / command" (T14) | `hooks.<Event>[] → {matcher, hooks:[{type, command}]}` | Exact shape documented |
| 10 | Commands merged into skills (T10) | Confirmed; `.claude/commands/` still works | Confirmed |
| 11 | `/permissions` scopes (T03) | local / shared project / user files; deny → ask → allow | Clarified |
| 12 | `Bash(git init)` (T03) | Valid; `Bash(cmd *)` ≡ `Bash(cmd:*)` | Extended |
| 13 | Subagent frontmatter (T12) | Confirmed; only name + description required; more fields | Extended |
| 14 | Plugin `hooks/`, `mcp.json` (T15) | `hooks/hooks.json`; `.mcp.json` | Flagged [⚠] |

## 4. Outdated or unverified (kept, flagged [⚠])

Default model "Sonnet 3.5/3.7" (T03) · context sizes and reserved-token figures (T05) · auto-compact thresholds (T05) · "6× output" heuristic (T05) · "98%" instruction-following (T14) · `/plan`, `/ultraplan`, `/btw`, `/insights`, `/stats`, `/extra-usage`, `/voice`, `/effort` (T03, T08) · effort levels (T08; `xhigh` also exists now) · restart needed for new commands (T09) · prices (T02, T03) · "170+ plugins" (T15) · `ollama launch claude` and model names (T02) · "Notify.sh" (T14) · "200–300 lines" CLAUDE.md guidance (T06, good practice, not a limit).

## 5. Deliberate departures from the series

| Series practice | This repo | Reason |
| --- | --- | --- |
| Claude creates branches, commits, pushes, opens/merges PRs (T07–T09, T13–T15) | Claude never commits, tags or pushes; you work in GitHub Desktop on `main` with `step-NN-done` tags | AGENTS.md, README "How we work" |
| Specs in `.claude/specs/` | `agentic-engineering/specs/` | Keep `.claude/` for config; never in step folders |
| Test-writer subagent | Tests written in the main session | You must explain them in your defence video |
| `/init` | Not run | Repo `CLAUDE.md` is bootcamp-owned |
| New skills in `.claude/skills/` | `.claude/commands/` | `.claude/skills/` is vendored |
| `black` formatter hook | Not configured | No formatter in the step stack yet |
| GitHub / Figma / SQLite MCP | None installed | Your rule: ask before connecting accounts |
| Railway deploy plugin | `wrangler deploy`, only when you approve | Bootcamp stack |

## 6. Practical usability review

**Test type:** *Executed* = I ran something and saw the result. *Docs* = I only read and judged the documentation.

| # | Area | Where documented | Clear? | Usable? | Improvement made / still needed | Test type |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Explore an unfamiliar codebase | practical-workflows §6; fundamentals §3 | Was scattered | Now yes | **Added** a 7-step playbook. Session 1's repo inspection and this session's graphify build of the whole repo (1,049 nodes) are real explorations | Executed (on this repo) |
| 2 | Understand requirements | planning §4; `/step-spec` command | Yes | Yes | Maps README sections to spec sections | Docs |
| 3 | Plan a project | IMPLEMENTATION_ROADMAP; planning §6 | Yes | Yes | Awaits your approval | Docs |
| 4 | Spec-driven development | planning §1–6; `/step-spec` | Yes | Yes | **Added** the T08 spec example for detail level. `/step-spec` not run (it would start step work) | Docs; command loaded by harness |
| 5 | Use Claude Code effectively | fundamentals; commands cheat sheet | Yes | Yes | **Added** T02–T04 practical details | Docs |
| 6 | Plan Mode | planning §5 | Yes | Yes | **Added** "implement with manual approvals" | Docs |
| 7 | When to use Skills | skills §2–4; practical-workflows §2 | Yes | Yes | Decision table is concrete | Docs |
| 8 | When to use Subagents | subagents; practical-workflows §2 | Yes | Yes | **Added** sequential vs parallel pattern. Graphify run used 19 parallel general-purpose subagents successfully | Executed (parallel subagents); docs for custom agents |
| 9 | MCP servers and tools | mcp-integrations | Yes | Partly | No MCP server connected yet (needs your approval) | Docs |
| 10 | Hooks and automation | hooks-and-automation §7 | Yes | Yes | Hook: 23/23 scripted cases plus one live block; deny rules: 3 live write refusals | **Executed** |
| 11 | Manage context | context-management | Yes | Yes | — | Docs |
| 12 | Implement features | practical-workflows §4, §8 | Yes | Not yet proven | Proven only once Step 01 is built | Docs |
| 13 | Test and debug | testing-and-debugging; `step-test-runner` | Yes | Not yet proven | No step code exists to run | Docs |
| 14 | Review own code | code-review; `/step-review`, 2 reviewers | Yes | Not yet proven | Reviewers not run (nothing to review) | Docs; agents loaded by harness |
| 15 | Maintain documentation | practical-workflows §7; DEVELOPMENT_LOG | Was implicit | Now yes | **Added** a "what goes where" table | Docs |

"Loaded by harness" = after the files were created, Claude Code listed `step-spec`, `step-verify`, `step-review` as available skills and the three agents as available agent types. So they are recognised, but none of them has been run on step code.

## 7. Claude Code configuration review

| Item | Check | Result |
| --- | --- | --- |
| `CLAUDE.md`, `AGENTS.md`, `README.md`, step READMEs, `.claude/skills/` | Unchanged? | `git diff` empty: no tracked file modified |
| `.claude/rules/agentic-engineering.md` | Conflicts with AGENTS.md? | One difference: AGENTS.md allows pushing to your own fork on explicit request, but our deny rule blocks it. **Fixed:** the rule now says so and points to GitHub Desktop |
| `.claude/commands/*.md` (3) | Frontmatter valid, current format | Keys `description`, `argument-hint`, (`allowed-tools`); `.claude/commands/` still supported; listed by harness |
| `.claude/agents/*.md` (3) | Frontmatter valid, real tool names | `name, description, tools, model, color`; tools `Read, Grep, Glob` (+`Bash` for runner); listed by harness |
| Duplicated skills | Overlap with vendored skills? | None; ours are workflow commands, vendored are MCP-building skills |
| `.claude/settings.json` | Valid JSON; works | 22 deny + 22 ask rules; live-tested |
| `.claude/hooks/guard-bash.sh` | Syntax, executable, behaviour | `bash -n` OK, `rwx`, 23/23 cases + live block |
| MCP config | Present? | No `.mcp.json` (none added) |
| Secrets | Any in new files? | Pattern scan of `.claude/`, `agentic-engineering/`, graph report: none; no personal email |

## 8. External backup and Git

| Check | Result |
| --- | --- |
| Backup location given? | No. Found by filename search: a local copy outside the repo |
| Folder exists | Yes |
| File count | 15 (working copy: 15) |
| File names | Identical (`diff` of listings empty) |
| Content | **All 15 SHA-256 checksums identical** |
| Caveats | It was on the same disk as the working copy. A copy on another drive or cloud storage would be safer. |
| Current state (2026-11-28) | The originals now live in `agentic-engineering/transcripts/` (15 files, checksums identical), excluded from Git locally and protected from Claude's edits. Not committed, because the fork is public |
| Backup modified? | No. Only read (`ls`, `shasum`). |
| Transcripts tracked by Git? | No (0 tracked files; `git status` shows `?? transcripts/`) |
| Ignored by `.gitignore`? | No. Risk: GitHub Desktop pre-ticks untracked files, so a careless "commit all" would include them |
| Would removing `transcripts/` affect tracked files? | No |
| Also untracked: `graphify-out/` (3.5 MB) | Contains content extracted from the transcripts and the repo. Same commit risk |
