# Agentic Engineering Knowledge Index

A project-level knowledge base extracted from the CampusX playlist **"Agentic Coding using Claude Code"** (15 transcripts in `transcripts/`), checked against the official Claude Code docs on 2026-11-27, and applied to this bootcamp.

> This is a reference and instruction system for this project. It does not change the underlying model; Claude reads these files when the rules file (`.claude/rules/agentic-engineering.md`) or you point it here.

**Legend used in every file:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated or was corrected (see [TRANSCRIPT_VERIFICATION.md](TRANSCRIPT_VERIFICATION.md)).

## Find it fast

| I need to… | Read |
| --- | --- |
| Start a step the right way | [practical-workflows.md §4](knowledge-base/practical-workflows.md) |
| Explore an unfamiliar codebase | [practical-workflows.md §6](knowledge-base/practical-workflows.md) |
| Know which doc to update, and when | [practical-workflows.md §7](knowledge-base/practical-workflows.md) |
| Find a worked example of a technique (which video built what) | [practical-workflows.md §8](knowledge-base/practical-workflows.md) |
| Decide: skill vs command vs subagent vs MCP vs hook | [practical-workflows.md §2](knowledge-base/practical-workflows.md) |
| Look up a command or prompt-box syntax | [commands-and-examples.md](knowledge-base/commands-and-examples.md) |
| Keep the context window healthy | [context-management.md](knowledge-base/context-management.md) |
| Understand CLAUDE.md, rules, auto memory | [claude-md-and-memory.md](knowledge-base/claude-md-and-memory.md) |
| Write a spec / use Plan Mode | [planning-and-spec-driven-development.md](knowledge-base/planning-and-spec-driven-development.md) |
| Write a command or skill | [skills-and-custom-commands.md](knowledge-base/skills-and-custom-commands.md) |
| Delegate to / define subagents | [subagents.md](knowledge-base/subagents.md) |
| Connect an MCP server to Claude Code | [mcp-integrations.md](knowledge-base/mcp-integrations.md) |
| Add a guardrail (hook / permission) | [hooks-and-automation.md](knowledge-base/hooks-and-automation.md) |
| Package config as a plugin | [plugins.md](knowledge-base/plugins.md) |
| Test, validate, debug | [testing-and-debugging.md](knowledge-base/testing-and-debugging.md) |
| Review code before you commit | [code-review.md](knowledge-base/code-review.md) |
| Basics: install, sessions, bash mode, @, images, models, permissions | [claude-code-fundamentals.md](knowledge-base/claude-code-fundamentals.md) |
| See the hackathon plan | [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) |
| See what has been done | [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) |

## Topic → transcript map

| Topic | Transcripts | KB file |
| --- | --- | --- |
| Vibe vs agentic coding | T01, T07 | fundamentals §1, planning §1 |
| Install, login, free alternatives | T02 | fundamentals §2 |
| Orientation questions, bash mode | T02 | fundamentals §3, §5 |
| Slash commands, sessions, models, usage, permissions | T03 | fundamentals §4, §9–12; commands |
| Code changes, `@` mentions, images, prompt writing | T04 | fundamentals §6–8 |
| Context window | T05 | context-management |
| CLAUDE.md, `.claude/`, rules, auto memory | T06 | claude-md-and-memory |
| Spec-Driven Development | T07 | planning §1–4 |
| Plan Mode, effort, thinking, Ultraplan | T08 | planning §5 |
| Custom slash commands | T09 | skills-and-custom-commands §1 |
| Skills, progressive disclosure | T10 | skills-and-custom-commands §2 |
| Subagents (why, built-ins) | T11 | subagents §1–3 |
| Custom subagents, QA pipelines | T12 | subagents §4; code-review; testing |
| MCP in Claude Code | T13 | mcp-integrations |
| Hooks | T14 | hooks-and-automation |
| Plugins, marketplaces, deployment | T15 | plugins |

## Transcript files

| ID | File | Words | Form |
| --- | --- | --- | --- |
| T01 | [01 - Learn AI Coding the Right Way (No Vibe Coding).txt](transcripts/01%20-%20Learn%20AI%20Coding%20the%20Right%20Way%20%28No%20Vibe%20Coding%29.txt) | 3,484 | raw |
| T02 | [02 - How to Setup Claude Code on your System - Run Claude for Free.txt](transcripts/02%20-%20How%20to%20Setup%20Claude%20Code%20on%20your%20System%20-%20Run%20Claude%20for%20Free.txt) | 4,934 | raw |
| T03 | [03 - Slash Commands in Claude Code.txt](transcripts/03%20-%20Slash%20Commands%20in%20Claude%20Code.txt) | 5,607 | raw |
| T04 | [04 - Making Code Changes using Claude Code - How to Add Image as Context.txt](transcripts/04%20-%20Making%20Code%20Changes%20using%20Claude%20Code%20-%20How%20to%20Add%20Image%20as%20Context.txt) | 3,543 | raw |
| T05 | [05 - Context Window Management in Claude Code.txt](transcripts/05%20-%20Context%20Window%20Management%20in%20Claude%20Code.txt) | 2,688 | raw + notes |
| T06 | [06 - Claude.md - The Most Important File in Claude Code.txt](transcripts/06%20-%20Claude.md%20-%20The%20Most%20Important%20File%20in%20Claude%20Code.txt) | 1,569 | condensed |
| T07 | [07 - Spec-Driven Development in Claude Code.txt](transcripts/07%20-%20Spec-Driven%20Development%20in%20Claude%20Code.txt) | 1,056 | condensed |
| T08 | [08 - Plan Mode in Claude Code - Ultraplan Mode.txt](transcripts/08%20-%20Plan%20Mode%20in%20Claude%20Code%20-%20Ultraplan%20Mode.txt) | 749 | condensed |
| T09 | [09 - Claude Code Custom Slash Commands - Stop Repeating Prompts.txt](transcripts/09%20-%20Claude%20Code%20Custom%20Slash%20Commands%20-%20Stop%20Repeating%20Prompts.txt) | 408 | condensed |
| T10 | [10 - Claude Code Skills Full Guide.txt](transcripts/10%20-%20Claude%20Code%20Skills%20Full%20Guide.txt) | 533 | condensed |
| T11 | [11 - Claude SubAgents - Solve Context and Token Cost Problems.txt](transcripts/11%20-%20Claude%20SubAgents%20-%20Solve%20Context%20and%20Token%20Cost%20Problems.txt) | 487 | condensed |
| T12 | [12 - Claude Custom Subagents (Build Your Own AI Workers).txt](transcripts/12%20-%20Claude%20Custom%20Subagents%20%28Build%20Your%20Own%20AI%20Workers%29.txt) | 375 | condensed |
| T13 | [13 - Claude and MCP Explained.txt](transcripts/13%20-%20Claude%20and%20MCP%20Explained.txt) | 402 | condensed |
| T14 | [14 - Hooks in Claude Code - Full Theory and Practical Use.txt](transcripts/14%20-%20Hooks%20in%20Claude%20Code%20-%20Full%20Theory%20and%20Practical%20Use.txt) | 451 | condensed |
| T15 | [15 - Plugins in Claude Code - Complete Guide and Deployment.txt](transcripts/15%20-%20Plugins%20in%20Claude%20Code%20-%20Complete%20Guide%20and%20Deployment.txt) | 453 | condensed |

"Condensed" = a raw intro followed by structured English notes, not a full transcript (see [TRANSCRIPT_VERIFICATION.md](TRANSCRIPT_VERIFICATION.md)).

> **Where the originals live:** `agentic-engineering/transcripts/` (the links above point there). This folder is the backup. It is excluded from Git locally via `.git/info/exclude` because it is third-party content and the fork is public, and `.claude/settings.json` denies Claude any edits to it. If you clone the fork elsewhere, the folder won't come with it.

## Project configuration built from this knowledge

See [practical-workflows.md §5](knowledge-base/practical-workflows.md) for the table of `.claude/` files and why each exists.

## Folder layout

```
agentic-engineering/
├── KNOWLEDGE_INDEX.md          # this file
├── IMPLEMENTATION_ROADMAP.md   # hackathon plan (awaiting approval)
├── DEVELOPMENT_LOG.md          # what was done, when, and why
├── TRANSCRIPT_VERIFICATION.md  # corrections and open questions
├── specs/                      # per-step specs written by /step-spec (empty until Step 01)
├── knowledge-base/             # 13 topic files
└── transcripts/                # original 15 transcripts – local backup, NOT committed (git-excluded)
```
