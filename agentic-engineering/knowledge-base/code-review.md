# Code Review

Independent review before anything is committed. Sources: **T11, T12, T13, T14**.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. What the transcripts teach

- **[T] The author shouldn't review its own code** (T11): an agent reviewing what it just wrote is biased. Use a separate subagent with a fresh context.
- **[T] Two parallel reviewers** (T12), run by `/code-review-feature [spec_path]`:
  - **Security reviewer:** SQL injection, exposed keys, auth bypass, dangerous operations.
  - **Quality reviewer:** style, architecture, conventions, error handling.
- **[T] It works:** the security reviewer flagged an f-string SQL query, which was refactored to parameterised SQL (T12). Reviews ran on every later feature (T13, T14).
- **[T] Ship only after review + tests** (T13, T14): the series then automated commit → PR → squash-merge. **[R]** Here, the final gate is *you* reading the diff in GitHub Desktop.

## 2. Review in this repo

**[R]** `/step-review NN` runs two read-only subagents in parallel on the step folder and merges their findings, ranked by severity, each with file:line and a concrete fix:

### `tenant-security-reviewer` checks
- Company/user come **only** from the verified token via the tenant module; no tool, resource or prompt takes an `orgId`/`userId` as input.
- Membership and role re-checked against the database on every request.
- Every business row has `org_id`; RLS forced with `USING` + `WITH CHECK` on `current_setting('app.tenant_id', true)`; tenant set per transaction via one helper; connector role without `BYPASSRLS`; Hyperdrive query caching off.
- KV keys, DO names, cache keys and log fields start with `org:<orgId>:` and are built by the tenant helpers.
- Queue messages / Workflow runs / tasks / events carry the tenant envelope and re-check authority before each consequential action.
- Caller-dependent list/read results use `cacheScope: "private"`.
- Destructive or money-spending tools confirm through elicitation with a sealed, bound `requestState`, plus a two-call fallback.
- Zod (or equivalent) validation with tight schemas on every input; parameterised SQL only.
- No secrets in code or committed files; `.dev.vars.example` has placeholders only.

### `mcp-quality-reviewer` checks
- Stateless `createMcpHandler` created once at module level with a per-request factory; **no `McpAgent`**; no data kept in Worker memory.
- 2026-07-28 spec: no sessions, no `initialize` handshake reliance, no Sampling/Roots/Logging feature/HTTP+SSE; OpenTelemetry for logs.
- Tool names, descriptions and schemas written for the model; correct `readOnlyHint` / `destructiveHint` / `idempotentHint`.
- Structured content plus a short text summary; small, paginated responses.
- Clear, recoverable errors instead of opaque throws.
- Only standard MCP / MCP Apps APIs (no `window.openai`-only code without a fallback).
- TypeScript strict, no unexplained `any`, pinned dependencies, `compatibility_date` set, no `nodejs_compat`.
- Teaching-code readability: short "why" comments, no cleverness.
- Step self-containment: no imports across step folders; Worker named `learn-mcp-step-NN`.

## 3. Other review options available

- **[R]** The built-in `/code-review` command and `/security-review` are available in this environment for a second opinion on a diff.
- **[R]** The `coderabbit` plugin is enabled at your user level but needs sign-in (`/mcp`) before use.

## 4. Your part of the review

**[R]** Before committing a step, read the diff in GitHub Desktop and be able to answer, for your defence video (SUBMITTING.md §10): *what does one tool do end to end*, *where does the company come from*, *what test proves isolation*, and *one change you made to what Claude proposed*. I'll keep a running "Decisions" list in each step's spec (`agentic-engineering/specs/step-NN-*.md`) so you have material. The rubric grades `NOTES.md` on being *in your own words*, so treat anything I draft there as a starting point to rewrite, not the final text.
