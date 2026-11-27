---
description: Write a spec for a bootcamp step (SDD) and stop for review. No code, no git writes.
argument-hint: [step-number, e.g. 01]
allowed-tools: Read, Grep, Glob, Write, Bash(git status:*), Bash(git log:*), Bash(ls:*)
---

Write a Spec-Driven Development spec for bootcamp step **$ARGUMENTS**. Do not write or change any code, and do not commit, branch or push.

1. Run `git status` and report whether the working tree is clean. If not, list the changed files and continue (don't stash or reset anything).
2. Find the step folder matching `step-$ARGUMENTS-*`. Read its `README.md` completely. Read the previous step's `NOTES.md` if it exists, and the AGENTS.md sections that apply (Tech stack, Multi-tenancy, Coding conventions, Working in a step).
3. Write `agentic-engineering/specs/step-$ARGUMENTS-<name>.md` (create the folder if needed) with these sections:
   - **Problem statement**: Stockroom's ask, in two or three sentences.
   - **Functional requirements**: numbered, from "What you will build" and the build prompts.
   - **Inputs and outputs**: each tool/resource/endpoint with its input schema and what it returns (structured content + text summary).
   - **Constraints**: stack versions, `compatibility_date`, Worker name `learn-mcp-step-$ARGUMENTS`, spec 2026-07-28 rules, standard MCP APIs only, no state in Worker memory, bindings and accounts needed.
   - **Tenant isolation and security** (from step 4): where the company comes from, keys/names prefixes, RLS, elicitation, secrets needed (names only).
   - **Edge cases and error handling**: what can go wrong and the recoverable error returned.
   - **Acceptance criteria**: every Submission checklist and Testing targets item, each with the exact command, test or screenshot that proves it.
   - **Files to create or change**, and files that must not be touched.
   - **Things that need the learner**: accounts, deploys, secrets, screenshots, defence video.
   - **Open questions**: anything the README leaves ambiguous.
   - **Decisions**: empty list, to be filled during the build with one line per important decision and why.
4. Stop. Summarise the spec in under 10 lines and ask the learner to review it before planning.
