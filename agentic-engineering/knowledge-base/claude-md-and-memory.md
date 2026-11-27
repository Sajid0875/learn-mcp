# CLAUDE.md, Rules and Memory

How Claude Code remembers a project between sessions. Primary source: **T06** (CLAUDE.md – The Most Important File).

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / corrected against official docs on 2026-11-27.

---

## 1. The problem CLAUDE.md solves

**[T]** (T06) LLMs have no memory between sessions, so without help you would re-explain the database, libraries, conventions and commands every time. That is tedious, error-prone (you forget something) and makes generated code inconsistent, which hurts most on large projects. The fix: write the project's details once in a file that Claude reads automatically at the start of each session, like a **persistent system prompt**.

## 2. Creating it

- **[T] Manually:** create `CLAUDE.md` (capitals) in the project root.
- **[T] With `/init`:** Claude runs an internal agent that scans high-signal files first (`package.json`, `requirements.txt`, `README.md`…), the directory tree, the tech stack, folder layout and naming conventions, then writes `CLAUDE.md`. The instructor prefers `/init` for unfamiliar or large codebases and for speed.
- **[T] `/init` gives you ~30% of a good file.** The other ~70% (workflows, critical constraints, what to avoid, deployment rules) must be added and refined by the programmer.

## 3. What a good CLAUDE.md contains

**[T]** (T06)

1. **Project overview** – one or two lines.
2. **Architecture and directory structure** – main folders and where things belong.
3. **Coding style and conventions** – types, naming, small focused functions.
4. **Preferred libraries and tools** – and what *not* to use.
5. **Build, test and run commands** – exact commands.
6. **Critical rules / things to avoid** – e.g. never delete database files, never build SQL by string concatenation, always use parameterised queries, never touch the schema unless asked.
7. **Roadmap / status table** – optional but effective.

## 4. Rules of thumb

- **[T]** Keep it under ~200–300 lines; instruction-following degrades as instruction count grows.
- **[T]** "If everything is important, nothing is" – use `IMPORTANT` sparingly.
- **[T]** It is a living document: update and commit it as the project evolves; audit and prune stale rules.

## 5. Scaling past ~200 lines

| Technique | How | Source |
| --- | --- | --- |
| Rules files | Topic files in `.claude/rules/` (`code_style.md`, `testing.md`, `security.md`) | T06 |
| Imports | `@path/to/guidelines.md` inside CLAUDE.md | T06 |
| Subdirectory CLAUDE.md | `frontend/CLAUDE.md`, `backend/CLAUDE.md` load only when working there | T06 |

**[⚠ verified, partly corrected]** Current docs:
- Rules in `.claude/rules/*.md` (scanned recursively) **load at launch unless they have a `paths:` frontmatter list**, in which case they load only when Claude works on matching files (e.g. `paths: ["step-*/src/**/*.ts"]`). T06's "they all load lazily" is only true for path-scoped rules.
- `@imports` resolve relative to the importing file, up to four hops deep.
- CLAUDE.md can live at `./CLAUDE.md` or `./.claude/CLAUDE.md`; `./CLAUDE.local.md` is for personal, uncommitted notes; `~/.claude/CLAUDE.md` applies to all your projects.

## 6. The `.claude` folder

**[T]** (T06)
- **Project `.claude/`** (repo root): settings, project commands, skills, agents, rules. Committed and shared with the team.
- **User `~/.claude/`** (home): your personal preferences across all projects.

## 7. Auto memory

- **[T]** (T06) While you work, Claude notices recurring patterns and preferences and saves them to a memory file under `~/.claude/projects/<project>/memory/`. At session start the top 200 lines load alongside CLAUDE.md. Manage it with `/memory` (project memory, user memory, open the auto-memory folder).
- **[T]** CLAUDE.md is written by the programmer; auto memory is written by Claude (or on your instruction). Both act as persistent memory.
- **[⚠ verified]** The index file is `MEMORY.md` (not `memory.md`); "the first 200 lines or 25KB" are loaded; topic files beside it are read on demand.

## 8. How this repo uses it

- **[R]** The repo's `CLAUDE.md` is one line, `@AGENTS.md`, and both are **bootcamp-owned** (editing them causes merge conflicts when you sync the fork). So we don't touch them.
- **[R]** Our project-level additions live in **`.claude/rules/agentic-engineering.md`**, a new file that loads at launch in the Code tab / CLI and points to this knowledge base. It holds only the working rules that AGENTS.md doesn't already state.
- **[R] Caveat:** the README notes that Claude *project threads* don't load a repo's skills. They may not load `.claude/rules/` either. If you work in a project thread, paste this into the project instructions: *"Also read agentic-engineering/KNOWLEDGE_INDEX.md and .claude/rules/agentic-engineering.md before each step."*
- **[R]** Each step's own write-up goes in `step-NN-*/NOTES.md`, per AGENTS.md. Don't create per-step CLAUDE.md files: the next step's copy prompt would copy them forward.
