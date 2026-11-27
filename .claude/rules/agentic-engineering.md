# Agentic engineering working rules (learner's fork)

These rules add to AGENTS.md; where they conflict, AGENTS.md and the maintainer win. Knowledge base: `agentic-engineering/KNOWLEDGE_INDEX.md` (read the relevant file before choosing a workflow, a subagent, an MCP server or a hook).

## Workflow per step
- One session per step, named `step-NN-<topic>`. Work inside the step folder.
- Before code: run `/step-spec NN` (spec in `agentic-engineering/specs/`), get the learner's review, then plan (Plan Mode or "propose a plan first") and get approval.
- Implement the step README's prompts in order. Explain each important decision in plain language, because the learner must defend the code on video.
- After meaningful changes run `npm run typecheck` and `npm test` in the step folder. Before calling a step done, run `/step-verify NN` and `/step-review NN`, and fix findings.
- Append a dated entry to `agentic-engineering/DEVELOPMENT_LOG.md` at the end of each session: what changed, decisions, what is unverified.

## Hard boundaries
- Never run `git commit`, `git tag`, `git push`, `git reset --hard`, `git rebase` or open PRs. The learner commits, tags and pushes in GitHub Desktop. Read-only git (`status`, `diff`, `log`) is fine. AGENTS.md would allow a push to the learner's own fork on explicit request, but this fork denies it in `.claude/settings.json`; if asked, explain that and let the learner push in GitHub Desktop.
- Never edit bootcamp-owned files: root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, any `step-*/README.md`, `.claude/skills/**`. Never delete or move anything in `transcripts/`.
- Never read `.dev.vars` or `.env` files, and never put a secret in code, chat, logs or a URL. Ask the learner to confirm key names only.
- Ask before: installing packages, deploying (`wrangler deploy`, `npm run deploy`), `wrangler secret put`, remote database commands, creating cloud resources (KV, D1, Neon branches, queues), or connecting any account or MCP server.
- Specs and notes never go in a step folder except `NOTES.md` (the next step's copy prompt would copy them forward).
- Report honestly: say what was run and what passed; say what was not verified. Never claim a reference implementation exists.

## Context hygiene
- Keep test and server output short (failures first). Use the `step-test-runner` subagent for noisy runs.
- Use read-only reviewer subagents for review; the author does not review its own code.
- Suggest `/compact` around 70% context, and a fresh session for a new step.
