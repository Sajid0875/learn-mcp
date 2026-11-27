# Subagents

Isolated workers that do heavy lifting in their own context and hand back a summary. Primary sources: **T11** (SubAgents – context and token cost), **T12** (Custom Subagents), plus T05.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / corrected against official docs on 2026-11-27.

---

## 1. Why they exist

1. **[T] Stateless LLMs accumulate context** (T11): every turn resends the whole history. Load a 30k-token codebase in turn 1 and it is resent every turn; by turn 10 one turn can exceed 75k tokens and cost real money.
2. **[T] Overflow and "lost in the middle"** (T11): big contexts degrade reasoning and make the model forget early instructions.

## 2. What they are

**[T]** (T11) Specialised assistants that run in **their own isolated context window**, do the heavy work there, and return only a concise summary or deliverable to the main agent. The subagent's context is discarded when it finishes, keeping the main context clean.

**Advantages** (T11): context isolation · specialisation (own system prompt, tools, model) · modularity (explorer, planner, implementer, reviewer, tester) · parallelism.

**Top use cases** (T11): codebase exploration and research · **code review (the author shouldn't review its own code – inherent bias)** · test generation and running · multi-stage pipelines (spec → plan → code → review → test) · parallel multi-module work · security audits.

## 3. Built-in subagents

**[T]** (T11) An explorer that searches files, a planner used in Plan Mode, and a general-purpose worker for delegated read/write tasks. Triggered **implicitly** (Claude decides) or **explicitly** (you ask Claude to delegate).

**[⚠ verified]** Current names: **`Explore`** (read-only), **`Plan`** (read-only), **`general-purpose`**; others exist (e.g. `claude-code-guide`, `statusline-setup`). The transcript's "Claude Explore / Claude Plan" naming is not literal.

**[T] Demo** (T11): an observability dashboard built on hooks showed Explore agents reading files while the main window stayed mostly free (~147k tokens left); three general-purpose subagents built three sections of a dashboard in parallel.

## 4. Custom subagents

**[T]** (T12) Built-ins are generic. Production work needs company checklists and tight tool permissions, so you define your own.

### File format

```markdown
---
name: tenant-security-reviewer
description: When and why Claude should use this agent (this is what triggers it)
tools: Read, Grep, Glob          # whitelist; omit to inherit all tools
model: sonnet                     # sonnet | opus | haiku | fable | inherit | full ID
color: red
---
System prompt: role, strict rules, method, report format.
```

Saved as `.claude/agents/<name>.md` (project) or `~/.claude/agents/<name>.md` (user).

**[T] Create** with `/agents` → *Create new agent* → project level → generate with Claude or configure manually, or write the file directly (T12).

**[⚠ verified]** Tool names are `Read`, `Edit`, `Write`, `Bash`, `Grep`, `Glob`, `WebFetch`… (not `FileRead`/`FileEdit`). Only `name` and `description` are required. More fields now exist: `disallowedTools`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `effort`, `isolation: worktree`. Unknown fields are silently ignored (typos fail quietly).

### The series' QA pipeline (T12)

| Pipeline | Agents | Orchestrated by |
| --- | --- | --- |
| Testing (sequential) | *Spendly Test Writer* (read-only on the code; reads the feature spec, writes pytest cases in `tests/test_<feature>.py`) → *Spendly Test Runner* (runs the suite via bash, structured pass/fail report) | `/test-feature [spec_path]` |
| Review (parallel) | *Spendly Security Reviewer* (SQL injection, exposed keys, auth bypass, dangerous ops) + *Spendly Quality Reviewer* (style, architecture, conventions, error handling) | `/code-review-feature [spec_path]` |

Feature used to exercise them: a date filter on the profile page (this month, last 3 months, last 6 months, custom range). Result: 73/76 tests passed; the security reviewer caught an f-string SQL query, which was refactored to parameterised SQL. **Pattern worth copying:** testing runs *sequentially* (write, then run), review runs *in parallel* (independent reviewers), and a custom command orchestrates each pipeline.

## 5. Subagents in this repo

**[R]** Defined in `.claude/agents/`. All reviewers are **read-only** (they report; the main agent fixes, so you see every change in one place).

| Agent | Tools | Purpose |
| --- | --- | --- |
| `tenant-security-reviewer` | Read, Grep, Glob | AGENTS.md multi-tenancy rules, secrets, input validation, auth/token handling, RLS, elicitation for destructive tools. Cross-tenant leaks are an automatic fail in the rubric, so this gets its own reviewer. |
| `mcp-quality-reviewer` | Read, Grep, Glob | Tool names/descriptions/schemas, annotations, recoverable errors, no module-level state, `createMcpHandler` not `McpAgent`, spec 2026-07-28 compliance, pinned deps, readable teaching code. |
| `step-test-runner` | Read, Grep, Glob, Bash | Runs `npm run typecheck` and `npm test` in a step folder and returns a short failures-first report, keeping noisy output out of the main window. |

Orchestrated by `/step-review NN` (two reviewers in parallel) and `/step-verify NN` (test runner + checklist evidence).

**[R] Why no test-writer agent:** in this bootcamp the tests are part of the step's own build prompts (e.g. step 1's concurrency test, step 7's cross-tenant suite), written in the main session where you can follow them for your defence video.

## 6. Costs and limits

- **[R]** Each subagent call starts cold and re-reads what it needs, so it costs tokens. Use them where isolation or an unbiased second look is worth it (review, noisy test runs, wide searches), not for small edits.
- **[R]** A subagent's report is a claim; the main agent should check the cited file:line before acting on it.
