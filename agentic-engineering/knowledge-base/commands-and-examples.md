# Commands and Examples – Cheat Sheet

Quick lookup. **[T]** = shown in the transcripts (source in brackets). **[⚠]** = not verified against current docs; type `/` in Claude Code to see the real list for your version. **[R]** = this project.

## Starting and sessions

| Command | What it does | Source |
| --- | --- | --- |
| `claude` | Start a session in the current folder | T02 [T] |
| `claude -r` | Pick a past session to resume | T03 [T] |
| `/resume` | Switch to another session from inside one | T03 [T] |
| `/rename <name>` | Name the session (do it first) | T03 [T] |
| `/exit` | End the session | T02, T03 [T] |
| `/export <file>.md` | Save the conversation to a file | T03 [T] |
| `/btw <question>` | Side question kept out of history (space to dismiss) | T03 [T][⚠] |
| `/rewind` | Roll back to an earlier point | T10 [T] |
| `/login`, `/logout` | Switch accounts | T03 [T] |

## Context, memory, planning

| Command / key | What it does | Source |
| --- | --- | --- |
| `/context` | Show what fills the context window | T05 [T] |
| `/compact` | Summarise history now (do it at ~70–75%) | T05 [T] |
| `/clear` | Reset the context | T05 [T] |
| `/init` | Generate a starter CLAUDE.md (~30% complete) | T06 [T] |
| `/memory` | Edit project/user memory, open auto-memory folder | T06 [T] |
| Shift+Tab ×2 / `/plan` | Plan Mode (read-only planning) | T08 [T][⚠ `/plan`] |
| `/model` | Opus / Sonnet / Haiku | T03 [T] |
| `/effort` | Reasoning effort level | T08 [T][⚠] |
| `/config` | Settings incl. thinking mode | T03, T08 [T] |
| `/ultraplan <prompt>` | Cloud planning, then teleport back | T08 [T][⚠] |

## Usage, config, extensions

| Command | What it does | Source |
| --- | --- | --- |
| `/usage` | Session + weekly usage and reset times | T03 [T] |
| `/extra-usage` | Buy a usage top-up | T03 [T][⚠] |
| `/stats` | Usage statistics | T03 [T][⚠] |
| `/insights` | HTML report on how you use Claude Code | T03 [T][⚠] |
| `/permissions` | allow / ask / deny / workspace rules | T03 [T] |
| `/theme`, `/voice` | Appearance; hold-space voice prompts | T03 [T] |
| `/agents` | Create/manage subagents | T12 [T] |
| `/plugin` | Browse/install plugins, add marketplaces | T15 [T] |
| `/mcp` | MCP server status and OAuth sign-in | [R] |
| `claude mcp remove <name>` | Remove an MCP server | T13 [T] |

## Prompt-box syntax

| Syntax | Meaning | Source |
| --- | --- | --- |
| `!<command>` | Bash mode: run in shell, output joins the conversation | T02 [T] |
| `@path/to/file` | Mention a file so Claude edits exactly that file | T04 [T] |
| Ctrl+V an image | Add an image as context | T04 [T] |
| `/name args` | Run a custom command / skill; body gets `$ARGUMENTS` | T09 [T] |

## Example prompts worth reusing

- **Orientation** (T02): "What does this project do?" · "What tech stack does this project use?" · "Explain the project structure to me."
- **Scoped edit** (T04): "Add two links to the footer in @templates/base.html … Point both to '#' … don't make any other changes in the page."
- **Design from an image** (T04): "Modify only the hero section in @templates/landing.html and @static/css/landing.css to match this image exactly. Do not touch any other part of the page."
- **Numbered requirements** (T04): the 7-point video-modal prompt (opens on click, embeds video, closes on button/outside click, video stops when closed, vanilla JS only, change nothing else).
- **Plan from a spec** (T08): "Read the spec document at .claude/specs/01_database_setup.md and existing files, and generate a detailed implementation plan."

## First-time setup shown in the series (T02)

| Command | Purpose |
| --- | --- |
| Install command from the Claude Code home page | Install Claude Code |
| `claude` (inside the project folder) | First run: trust the folder, authorise in the browser |
| `git init` → `git add .` → `git commit -m "initial commit"` → `git remote add origin <url>` → `git push origin main` | Put the project on GitHub |
| `ollama launch claude` | Run Claude Code on an Ollama model (cloud or local) [⚠ unverified] |
| `ollama pull <model>` | Download a local model for the above |

## Git flow used in the series (T07, T08) – NOT used here

`git pull origin main` → `git checkout -b feature/<name>` → … → `git add .` → `git commit -m "…"` → `git push origin feature/<name>` → PR → merge → `git checkout main` → `git pull origin main` → `git branch -d feature/<name>`.

**[R]** In this bootcamp Claude never runs the write half of that. You commit, tag (`step-NN-done`) and push in GitHub Desktop. Claude may run read-only `git status`, `git diff`, `git log`.

## This project's commands [R]

| Command | What it does |
| --- | --- |
| `/step-spec NN` | Read step NN's README + previous NOTES.md + AGENTS.md, write `agentic-engineering/specs/step-NN-<name>.md`, stop for review |
| `/step-verify NN` | Typecheck, tests, secret scan, evidence for every submission-checklist item; report only |
| `/step-review NN` | Run `tenant-security-reviewer` and `mcp-quality-reviewer` in parallel; merged, ranked findings |

## Bootcamp shell commands (from AGENTS.md; run inside a step folder)

```bash
npm install          # asks first (permission rule)
npm run dev          # wrangler dev
npm run typecheck    # wrangler types && tsc
npm test             # Vitest in the Workers runtime
npm run deploy       # wrangler deploy – asks first, only when you say so
```
