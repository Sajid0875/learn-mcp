# Implementation Roadmap (preliminary – awaiting your approval)

**Status:** draft, 2026-11-27. **Nothing in the bootcamp has been started**, including Step 00. I start only when you approve this plan (and answer the open decisions in §7).

## 1. The project in one paragraph

You are the Forward Deployed Engineer for **Stockroom**, a fictional startup selling AI-native back-office software to small distributors and retailers. Its customers are companies (tenants), each with its own staff and data. Over steps 1–20 you build Stockroom's **sales assistant** as one remote MCP server on Cloudflare Workers that staff use from Claude and ChatGPT: a hello-world server → account notes in Workers KV → sign-in with companies and roles (Better Auth + D1) → sales data on Neon Postgres with forced row-level security → multi-tenant architecture → search by meaning (pgvector) → React MCP Apps widgets → skills over MCP → Durable Objects, Queues, Workflows, Tasks, Events → security hardening, tests, evals → production deploy → an intent-driven sales dashboard → Stripe billing. Step 21 is a capstone (Stockroom Inventory, or your own client). Each step is its own folder, its own Worker (`learn-mcp-step-NN`) and, from step 5, its own Neon branch.

## 2. Hackathon facts that shape the plan

| Fact | Source |
| --- | --- |
| Started Fri 27 Nov 2026; **submissions close Sun 13 Dec 2026, 11:59 PM PKT** – 16 days | docs/fde-hackathon.md |
| Full bootcamp ≈ **125–164 hours**; Foundation (1–4) 18–22 h; Professional (1–10) 56–70 h | README milestones |
| "An outstanding partial submission beats a rushed complete one" | docs/fde-hackathon.md |
| Each step graded /10, pass at 7; automatic fail for any cross-tenant leak, an unrotated committed secret, an unreachable server URL, or copied code | SUBMITTING.md §9 |
| **Project defence video** (≤5 min, your own voice, your own words) at steps 4, 8, 10, 15, 18, 21 – pass/fail gate | SUBMITTING.md §10 |
| Evidence comes from the fork: code at `step-NN-done` tags, `claude.png`, `chatgpt.png`, `NOTES.md` with live `/mcp` URL | SUBMITTING.md §8 |
| Submit once via the form (fork URL, last step, its live URL, latest defence link) – **you** submit | SUBMITTING.md §8 |
| Selection is on working features, security, ability to defend your code, and business value | docs/fde-hackathon.md |

## 3. Recommended target

**Must:** Milestone 1 (steps 1–4) polished, with defence. **Should:** Milestone 2 (steps 5–8), with defence. **Stretch:** Milestone 3 (steps 9–10) = the *Professional* level, with defence. Anything beyond step 10 only if we are ahead of schedule.

Why: 16 days × ~5–6 focused hours ≈ the Professional estimate (56–70 h) with room for learning, screenshots, three defence videos and fixes. Attempting all 21 steps would mean ~8–10 h every day with no slack, against the announcement's own advice.

## 4. Draft schedule

| Dates | Work | Gate |
| --- | --- | --- |
| Thu 27 Nov | ✅ Knowledge base + Claude Code config. **Step 00** after your approval | You: Claude project (or Code tab), NOTES.md, tag `step-00-done` |
| Fri 28 – Sat 29 Nov | Step 01 hello world · Step 02 tool design | Cloudflare account; first deploy |
| Sun 30 Nov | Step 03 resources and prompts | |
| Mon 1 – Tue 2 Dec | Step 04 auth (Better Auth, D1, organizations, roles) | **Defence video #1** |
| Wed 3 – Thu 4 Dec | Step 05 Neon + 3NF schema · Step 06 Hyperdrive, RLS, transactions | Neon account; branches `step-05`, `step-06` |
| Fri 5 – Sat 6 Dec | Step 07 multi-tenancy + cross-tenant suite | Hardest step; extra review |
| Sun 7 Dec | Step 08 pgvector search, cite or abstain, question set in CI | **Defence video #2** |
| Mon 8 – Tue 9 Dec | Step 09 MCP Apps widgets · Step 10 skills over MCP | **Defence video #3** |
| Wed 10 – Fri 11 Dec | Buffer: fixes, re-verification, ChatGPT checks; stretch step 11 | |
| Sat 12 – Sun 13 Dec | Final `/step-verify` on every finished step, NOTES.md, screenshots, live URLs still up | **You submit the form before 11:59 PM PKT, 13 Dec** |

## 5. How each step will run (agentic workflow)

1. New session `step-NN-<topic>`; you sync the fork first.
2. `/step-spec NN` → **you review the spec**.
3. Plan Mode (or the README's "propose a plan" prompt) → **you approve the plan**.
4. README prompts in order; I explain decisions in plain language; typecheck and tests after each change.
5. `/step-verify NN` → `/step-review NN` → fix → re-verify.
6. **You** approve the deploy; connect in claude.ai/Claude Desktop and ChatGPT; save `claude.png`, `chatgpt.png` (crop private data).
7. **You** read the diff, commit, tag `step-NN-done`, push in GitHub Desktop.
8. I update `DEVELOPMENT_LOG.md`; the spec's "Decisions" list feeds your `NOTES.md` and defence video.

## 6. Step-by-step notes (steps in scope)

| Step | Build | Agentic focus | Needs from you | Main risks |
| --- | --- | --- | --- | --- |
| 00 | Readiness self-check, `NOTES.md` | Orientation questions; tool versions | Claude project setup or Code tab; answer the 7 checks honestly; commit/tag | `npx wrangler --version` downloads wrangler → asks first |
| 01 | `createMcpHandler` server, `greet` + `get_time`, concurrency test | Spec + plan; `build-mcp-server` skill (ignore its `McpAgent` example) | Cloudflare login (`wrangler login`), approve deploy, connector setup in both clients | Module-level state; ChatGPT plan permits custom MCP? |
| 02 | Well-designed note tools on Workers KV | Tool descriptions/schemas as prompts; `mcp-quality-reviewer` | Approve KV namespace creation | Over-broad tools, missing annotations |
| 03 | Resources and prompts | When resource vs tool vs prompt | — | Client support differences |
| 04 | Better Auth + D1, organization plugin, roles; per-user notes | Heavy planning (Opus-level effort); `tenant-security-reviewer` | D1 creation, secrets (`wrangler secret put` – you type values), OAuth testing in clients, **defence #1** | OAuth discovery quirks in each client; secrets handling |
| 05 | Neon, 3NF sales schema, read-only schema tools | SQL review; migrations committed | Neon account; branch `step-05`; connection string in `.dev.vars` (I never read it) | Free plan branch limit (10) |
| 06 | Hyperdrive, pagination, transactions, forced RLS | RLS checklist in reviewer | Hyperdrive config; branch `step-06` | Tenant not set per transaction; `BYPASSRLS` role; cache on |
| 07 | Tenant module, shared + dedicated DB routing, cross-tenant suite | Two reviewers + extra cross-tenant tests | Second Neon DB/branch for "enterprise" tenant | Any leak = automatic fail |
| 08 | pgvector passages, bge-m3 on Workers AI, cite-or-abstain, question set in CI | Retrieval eval as tests | Workers AI binding; **defence #2** | Threshold tuning; CI setup in your fork |
| 09 | React MCP Apps widgets (`ui://`), `build:widgets` | `build-mcp-app` skill; images as context for layout | Visual check in both clients | Payload size; ChatGPT rendering differences |
| 10 | Shared + per-company skills over MCP | `cacheScope: "private"` | **Defence #3**; record client support status | Extension still in beta in clients |

Steps 11–21 stay as listed in the root README; I'll extend this table if we get there.

## 7. Open decisions for you

1. **Target level:** Professional (1–10) as recommended, or Foundation (1–4) only, or attempt more?
2. **Where we work:** this Code tab session (current), or a Claude project thread as the README prefers? (Threads may not load `.claude/` commands, agents and rules; the Code tab does.)
3. **Cloudflare documentation MCP server** (public, read-only docs, no account): add at step 01? I won't add any MCP server without your yes.
4. **Transcripts folder:** it is untracked. Committing ~240 KB of third-party CampusX transcripts to a public fork may raise copyright questions. Options: keep it local and add `transcripts/` to `.git/info/exclude` (local only, not a bootcamp file), or commit it knowingly. I have not changed anything.
5. **Commit this setup?** `agentic-engineering/` and `.claude/{settings.json,rules,commands,agents,hooks}` are new files that don't conflict with bootcamp files. Review them in GitHub Desktop, then commit if you're happy, e.g. `chore: add agentic engineering knowledge base and Claude Code config`.

## 8. Environment check (2026-11-27)

| Item | Status |
| --- | --- |
| Working directory | `~/Documents/learn-mcp` (your brief said `~/Documents/GitHub/learn-mcp`; that folder does not exist – this is the real clone) |
| `origin` | `https://github.com/Sajid0875/learn-mcp.git` ✅ (no `upstream` remote; GitHub's *Sync fork* button covers it) |
| Branch | `main`, clean apart from untracked `transcripts/` (and now the new setup files) |
| Node.js | v24.12.0 ✅ (README needs 24+) |
| npm | 11.6.2 ✅ |
| git | 2.50.1 ✅ · `gh` CLI present · `jq` present (used by the hook) |
| Wrangler | not installed globally – normal; each step installs it as a dev dependency (asks first) |
| Accounts still to confirm | Cloudflare, Neon (step 5), ChatGPT plan that allows custom MCP servers, Claude Pro+ ✅ (in use) |
