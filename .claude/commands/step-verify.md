---
description: Verify a bootcamp step against its submission checklist. Reports only; deploys nothing.
argument-hint: [step-number, e.g. 01]
---

Verify bootcamp step **$ARGUMENTS**. Report only: do not deploy, commit, push, install packages or edit code in this command.

1. Find the step folder `step-$ARGUMENTS-*` and its spec in `agentic-engineering/specs/` (if any).
2. Use the `step-test-runner` subagent to run `npm run typecheck` and `npm test` in the step folder and return a failures-first report. If `node_modules` is missing, stop and ask the learner before running `npm install`.
3. Secret scan (without reading `.dev.vars` or `.env`): search the step folder, excluding `node_modules` and `.wrangler`, for likely secrets (connection strings such as `postgres://` with a password, `sk_live_`, `sk_test_`, private keys, `Bearer ` tokens, API keys assigned in code). Check that `.dev.vars.example` exists when the step uses secrets and holds placeholders only. Run `git status --ignored` scoped to the folder to confirm `.dev.vars`, `node_modules/` and `.wrangler/` are ignored.
4. Static checks from AGENTS.md: Worker name is `learn-mcp-step-$ARGUMENTS`; `compatibility_date` is set and there is no `nodejs_compat` flag; `createMcpHandler` is used and `McpAgent` is not; no imports from other step folders; scripts `dev`, `test`, `deploy` (and `build:widgets` from step 9) exist; dependencies are pinned.
5. Build a table with one row per item in the step README's **Submission checklist** and **Testing targets**: item, status (✅ evidence found / ❌ missing / 👤 needs the learner, e.g. deploy, screenshot, defence video), and the evidence (command output, file:line or file name).
6. From step 7: confirm the cross-tenant test suite exists and passed in step 2. From step 8: check the `Tenant isolation:` checklist item explicitly.
7. Finish with: what passed, what failed, what only the learner can do, and the next action. Do not claim anything you did not run or read.
