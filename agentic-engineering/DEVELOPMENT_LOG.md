# Development Log

Newest entry first. Each entry: what was done, decisions and why, what was verified, what is still open. Claude writes these; the learner commits them.

---

## 2026-11-28 – Session 3: Step 00 readiness check

**Goal:** finish Step 00 (approved by the learner).

### Done
- Version checks run by Claude: node v24.12.0, npm 11.6.2, git 2.50.1, wrangler 4.169.0 (via `npx`, downloaded to the npx cache only, nothing added to the repo).
- Check 4 run by Claude: `curl -i` on the GitHub API returned 200, JSON content type, `default_branch` `main`.
- `step-00-readiness-check/NOTES.md` written: versions, the seven checks, setup.

### Decisions
- The learner said they are confident in all seven checks. Checks 2, 3, 5 and 6 are marked "self-assessed" in NOTES.md because their test answers were not recorded. Checks 1, 4 and 7 rest on evidence (the learner's own push, the curl output, the enforced deny rules and hook).

### Open
- The learner commits `step-00: readiness check`, tags `step-00-done` and pushes in GitHub Desktop.
- Next is Step 01, starting with `/step-spec 01`.

---

## 2026-11-27 – Session 2: transcript audit, gap-filling, graphify, backup check

**Goal:** verify the knowledge base against every transcript before the working copy of the transcripts is removed; check the backup and the Claude Code config. Step 00 still **not** started.

### Done
- **graphify knowledge graph** of the repo (`/graphify`): 137 files detected; semantic extraction on 93 docs + 12 diagrams (only the light PNG of each diagram, since dark PNGs and SVG sources are duplicates) by 19 parallel Claude subagents. You chose subagents over sending files to Gemini. Result: `graphify-out/graph.html`, `graph.json`, `GRAPH_REPORT.md` with 1,049 nodes, 1,694 edges and 63 labelled communities. Health check: 1 self-loop and 13 collapsed duplicate edges (minor). The installed skill folder lacks `references/`; used the spec shipped inside the graphify package instead.
- **Audit:** all 15 transcripts compared with the KB. Initially 7 complete, 8 partially covered; after gap-filling 15 complete (against transcript text; files 06–15 are condensed notes, not full transcripts). 26 added or relied-on facts grep-checked against their cited transcript: 26/26 found.
- **KB updates:** `claude-code-fundamentals.md` (why Claude Code, series goals, setup layout, starter-project rationale, git first push, Ollama details, diff colours, follow-up iteration, simple-vs-complex workflow, end-of-session usage, login methods, `/btw` behaviour, permission verify/undo, top-ups); `planning-and-spec-driven-development.md` (example spec fields, "implement with manual approvals"); `subagents.md` (named series agents, sequential vs parallel pattern); `hooks-and-automation.md` ("98%" claim, flagged); `commands-and-examples.md` (first-time setup commands); `practical-workflows.md` (§6 exploration playbook, §7 documentation table, §8 worked-example table); `KNOWLEDGE_INDEX.md` (new rows, archiving note); `TRANSCRIPT_VERIFICATION.md` (rewritten: coverage matrix, usability review, config review, backup and Git).
- **Config:** `.claude/rules/agentic-engineering.md` now explains the one difference from AGENTS.md (push to own fork is denied here). Frontmatter, JSON, hook syntax and permissions re-checked; secret scan clean; no tracked file modified.
- **Backup:** found a local copy outside the repo by filename search; 15 files, identical names and SHA-256 checksums.
- **Cleanup:** deleted Claude's own temporary transcript copies and generator scripts from its session scratch space.

### Archiving (done by the learner)
- The learner moved the working `transcripts/` folder out of the repo root (reversibly) and excluded `/transcripts/` and `/graphify-out/` locally via `.git/info/exclude`.
- After some back-and-forth, the originals settled in `agentic-engineering/transcripts/` on 2026-11-28 (15 files, checksums identical). Claude added `/agentic-engineering/transcripts/` to `.git/info/exclude` (never committed: third-party content, public fork), added `Edit(/agentic-engineering/transcripts/**)` to the deny rules, and repointed the `KNOWLEDGE_INDEX.md` links (15 links, none broken).
- Pre-commit audit (2026-11-28): no secrets found in the new files; machine-specific paths removed from the docs; `.claude/settings.local.json` and `CLAUDE.local.md` added to `.git/info/exclude`. `.gitignore` left unchanged (bootcamp file).

### Not verified / open
- `/step-spec`, `/step-verify`, `/step-review` and the three custom agents are recognised by Claude Code but not yet run on step code (none exists).
- The transcripts exist only on this machine (not in Git); a second copy on another drive or cloud storage is advisable.

---

## 2026-11-27 – Session 1: knowledge extraction and Claude Code setup

**Goal:** turn the CampusX "Agentic Coding using Claude Code" transcripts into a project knowledge base, configure Claude Code for this fork, and draft the hackathon roadmap. Step 00 deliberately **not** started.

### Inspected
- Working directory `~/Documents/learn-mcp`; `origin` = `Sajid0875/learn-mcp` ✅; branch `main`; only `transcripts/` untracked.
- `AGENTS.md`, `CLAUDE.md` (`@AGENTS.md`), `README.md`, `SUBMITTING.md`, `docs/fde-hackathon.md`, `.gitignore`, `.claude/skills/` (3 vendored skills), the step 00 and step 01 READMEs, step folder list (00–21, README only).
- No existing `.claude/settings*.json`, agents, commands, rules or hooks in the repo. User-level `~/.claude/settings.json` read, not changed.
- Tools: Node 24.12.0, npm 11.6.2, git 2.50.1, gh, jq present; wrangler not installed (expected).

### Transcripts
- 15 files read in full (~26,700 words, Hindi/English). 01–05 are raw speech-to-text; 06–15 are condensed notes after a short raw intro. Recorded in `TRANSCRIPT_VERIFICATION.md`.
- Claims checked against the official Claude Code docs (hooks, sub-agents, skills, settings, permissions, memory) via a web-fetch of code.claude.com. 14 corrections recorded (tool names, `SKILL.md`, `.claudeignore` unsupported, `MEMORY.md`, rules loading, hook exit codes…).

### Created
- `agentic-engineering/KNOWLEDGE_INDEX.md`, `TRANSCRIPT_VERIFICATION.md`, `IMPLEMENTATION_ROADMAP.md`, this log, `specs/README.md`.
- `agentic-engineering/knowledge-base/` – 13 files: fundamentals, context management, CLAUDE.md & memory, planning & SDD, skills & commands, subagents, MCP integrations, hooks & automation, plugins, testing & debugging, code review, practical workflows, commands cheat sheet.
- `.claude/rules/agentic-engineering.md` – always-loaded working rules.
- `.claude/commands/step-spec.md`, `step-verify.md`, `step-review.md`.
- `.claude/agents/tenant-security-reviewer.md`, `mcp-quality-reviewer.md` (read-only), `step-test-runner.md`.
- `.claude/settings.json` – deny/ask permission rules + PreToolUse hook registration.
- `.claude/hooks/guard-bash.sh` – blocks git history/remote writes, transcript deletion, printing secret files.

### Decisions (and why)
- **Did not edit `CLAUDE.md` or `AGENTS.md`:** both are bootcamp-owned; edits cause merge conflicts when syncing the fork. Used `.claude/rules/` instead, which loads at launch.
- **Workflows as `.claude/commands/`, not new skills:** `.claude/skills/` is vendored; commands are still supported and are user-triggered, which is what we want.
- **Specs in `agentic-engineering/specs/`:** never in step folders (copied forward by each step's first prompt).
- **Read-only reviewers + separate test runner:** the author shouldn't review its own code (T11/T12); noisy test output stays out of the main context.
- **Permissions for simple rules, a hook for logic:** deny/ask rules cover prefixes; the hook catches compound commands like `cd x && git push`.
- **Ask on every direct `wrangler` command:** it touches your Cloudflare account; `npm run dev/typecheck/test` stay prompt-free.
- **No MCP servers installed:** candidates listed in `knowledge-base/mcp-integrations.md` for your decision.
- **Not adopted from the series:** Claude-driven branches/commits/PRs, `/init`, test-writer agent, formatter hook (reasons in `TRANSCRIPT_VERIFICATION.md` §4).

### Verified
- `settings.json` parses (jq).
- `guard-bash.sh` exercised directly with 23 sample commands: all 23 behaved as intended (blocks `git push`, chained `git commit`, `git tag step-01-done`, `rm -rf transcripts`, `cat .dev.vars`; allows `git status`, `git tag -l`, `cat .dev.vars.example`, `npm test`).

- **Live in this session** (settings reloaded without a restart):
  - The first version, `Edit(**/README.md)`, blocked my own `agentic-engineering/specs/README.md`. Too broad, so I narrowed it to root-anchored rules: `Edit(/README.md)`, `Edit(/step-*/README.md)`, etc.
  - With the anchored rules, writing `agentic-engineering/specs/README.md` succeeds, while writes to `step-99-permcheck/README.md` and `transcripts/zz-permcheck.txt` are refused. Neither test file was created.
  - The hook fired inside the harness: `cat step-99-nonexistent/.dev.vars` was blocked with the hook's message.

### Not verified / open
- Whether Claude project *threads* load `.claude/rules`, commands and agents is unknown (the README says threads don't load repo skills).
- Transcript slash commands not in the docs I fetched (`/plan`, `/ultraplan`, `/btw`, `/insights`…) remain unverified.
- Open decisions for the learner: see `IMPLEMENTATION_ROADMAP.md` §7.
