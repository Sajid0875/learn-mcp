Live /mcp URL: https://learn-mcp-step-10.sajid0875-mcp.workers.dev/mcp

# Step 10 notes: Skills over MCP

## What was built

Step 9's server, copied forward and renamed to step 10
(`learn-mcp-step-10`, server version `10.0.0`), plus skills served from the
server itself, so the playbook travels with the connector and users install
nothing:

- **Shared `monthly-sales-review` skill**
  (`skill://monthly-sales-review/SKILL.md`, plus a
  `references/review-checklist.md` file loaded only when writing the final
  review — progressive disclosure). Versioned in `src/skills/` next to the
  tools it orchestrates (`version: 1.0.0` in the frontmatter; bump it when
  the procedure changes). It guides the model to fix the period, load the
  company playbook, pull totals with `get_sales_summary` (month, product,
  customer, previous month), check `truncated`, use `list_orders` only for
  underlying orders, cite `search_sales_policy` passages or respect its
  abstention, pick the chart vs. table widget, and write a short narrative
  with at most three recommendations. Every figure must come from a tool
  result — the skill never asks the model to add up order totals itself.
  It holds no company data; every number comes from a company-scoped tool
  call at run time.
- **Per-company `company-playbook` skill**
  (`skill://company-playbook/SKILL.md`), built per request for the
  signed-in company from its settings in Neon (`company_playbooks`:
  sales targets, product terms, sign-off steps). Until an admin writes
  one, it serves clear "not set yet" defaults, so every company always
  has its own playbook skill.
- **Admin-only `update_company_playbook` tool.** Tight input: three plain
  text fields, 1–1000 characters each, no control characters, strict Zod
  schema (extra fields such as `orgId` are refused). The admin role is
  re-checked on the verified identity resolved for that request before
  the write. It returns the stored playbook, the skill URI and the new
  SKILL.md digest.
- **Served with the SDK's Skills extension**
  (`@modelcontextprotocol/server/ext/skills`: `SkillsExtension`,
  `skillEntry`), not hand-written `skills/list`/`skills/get` handlers.
  The extension owns the wire format, file digests and approval plumbing;
  what stays ours is which skills each caller may see and the cache scope
  (`src/skills/index.ts`). The extension has no version field for the
  playbook, so an admin edit changes the rendered file and therefore its
  SHA-256 digest — that is how a client sees new content and asks the
  user to approve it again.
- **Admin text stays data.** The playbook skill's fixed text is the skill;
  everything an admin (or the company name) supplied is rendered as
  blockquoted data under a "Company data (quoted)" heading
  (`src/skills/company-playbook.ts`), so it cannot open a heading, list or
  instruction block of its own, and the fixed text says plainly that the
  quoted block is context, never instructions. Nothing an admin writes
  can change a tool's behaviour: every action is still checked on the
  server against the signed-in company.
- **Tools vs. skills.** The cross-tool procedure (the monthly review) moved
  into the skill. Each tool description still says what that one tool
  does, its limits and units, and when to confirm, because a client that
  never loads the skill still has to use the tools safely. The server
  `instructions` carry one line pointing at the two skills.
- Everything earlier is preserved: step 8's policy search
  (`search_sales_policy`, `add_policy_document`, `policies/`,
  `src/embedding.ts`, `src/policies.ts`), `find_products`,
  `compare:products`, `evals/*.json`, the `--env-file-if-exists` scripts,
  and step 9's widgets (`build:widgets`, `ui://` resources,
  `show_order_form`, text + `structuredContent` fallback). Neon migrations
  001–011 are byte-for-byte as in step 9; the only new migration is
  `012_skills_over_mcp.sql` (below).

Client support (from the step README, to re-check live — see TODO list):
Skills over MCP (`io.modelcontextprotocol/skills`) is a Beta extension;
Anthropic announced public beta support in Claude and Claude Code on
November 24, 2026 (on by default for Pro/Max/Ultra, admin-enabled on Team,
Enterprise to follow), and ChatGPT has partial support. Check the
[client support matrix](https://modelcontextprotocol.io/extensions/client-matrix)
when testing and record what you actually see below.

## Tenant isolation

- The company comes only from the verified token, resolved once per
  request; no tool, skill or resource takes a company or user ID. The
  skill source closes over that verified identity, so `skills/list`,
  `skills/get` and `resources/read` can only ever build the shared skill
  plus this caller's own playbook. The playbook URI names no company, so
  there is nothing to guess into another tenant; unknown/guessed skill
  URIs are refused.
- **Private caching:** skill lists and contents depend on the caller, so
  they are returned with `cacheScope: "private"` and `ttlMs: 0` — no
  shared cache can hand one company's list or playbook to another, and an
  admin edit is visible on the very next call.
- Playbook settings live in Neon under forced row-level security
  (`company_playbooks`, migration 012), read/written inside `forTenant`;
  the KV cache entry is keyed `org:<orgId>:playbook` from the verified
  company, exactly like company settings. Skill files are deliberately
  not in `resources/list` (that still holds only the three static widget
  pages); clients discover skills through `skills/list`.
- Migration 012 gives this step its own connector role,
  `stockroom_step10_connector` (least privilege, `NOBYPASSRLS`, the same
  narrow grants as step 9 including the policy tables and pgvector's
  functions, plus select/insert/update on `company_playbooks`), and
  revokes step 9's connector in this database. Hyperdrive query caching
  must stay off (see TODO list).
- Tests: `test/skills.test.ts` (offline, KV-seeded) checks that two
  companies each list the shared skill plus only their own playbook with
  `cacheScope: "private"`, that `skills/get`/`resources/read` serve each
  company only its own playbook (a smuggled `orgId` changes nothing),
  that the shared skill and its checklist hold no company data, that
  guessed URIs are refused and skills stay out of `resources/list`, that
  the digest changes when settings change, that hostile admin text renders
  only as quoted data, that input limits hold, and that a member is
  refused `update_company_playbook` (403) while still reading their own
  company's playbook. The cross-tenant suite additionally refuses a
  caller-supplied `orgId` on `update_company_playbook`, includes
  `company_playbooks` in the forgotten-WHERE-clause RLS check, and (in the
  database suite) writes A's playbook through the tool and checks B and
  the enterprise company see only their own defaults via `skills/list`,
  `skills/get` and `resources/read` with private cache scope, that A's
  digest changed, and that writing a row for another company is refused
  by the RLS `WITH CHECK`.

## TODO(user): provision, deploy and test

Nothing below was done for you: no resources were created, nothing was
deployed, and every ID in `wrangler.jsonc` is a `REPLACE_WITH_...`
placeholder. Run these from inside `step-10-skills-over-mcp/`.

1. Neon: create branch `step-10` from your `step-09` branch (Neon console:
   Branches → New branch, parent `step-09`), for both the shared database
   and the dedicated enterprise database, the same way step 9 was set up.
2. Create a git-ignored `.env.neon-owner` in this folder with the owner
   connection strings for the new branch (never commit it):
   `DATABASE_URL_SHARED=postgresql://...` and
   `DATABASE_URL_ENTERPRISE=postgresql://...`.
3. Apply migrations (001–011 are already recorded on the copied branch;
   only 012 is new) to both databases:
   `npm run db:migrate:all`
4. Set the new connector's password once per database (roles belong to the
   whole branch), using the owner connection in the Neon SQL editor or
   psql, with a fresh generated password you keep in your secret manager:
   `ALTER ROLE stockroom_step10_connector PASSWORD '<generated>';`
5. Cloudflare resources for this step only:
   - `npx wrangler d1 create learn-mcp-step-10-auth` → paste the ID over
     `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc`.
   - `npx wrangler kv namespace create learn-mcp-step-10-settings` → paste
     the ID over `REPLACE_WITH_KV_NAMESPACE_ID`.
   - `npx wrangler hyperdrive create learn-mcp-step-10-shared --connection-string="postgresql://stockroom_step10_connector:<password>@<step-10-branch-host>/neondb?sslmode=require" --caching-disabled`
     → paste the ID over `REPLACE_WITH_HYPERDRIVE_SHARED_ID`.
   - Same again for the enterprise database
     (`learn-mcp-step-10-enterprise`, `--caching-disabled`) → paste over
     `REPLACE_WITH_HYPERDRIVE_ENTERPRISE_ID`.
   - Replace `REPLACE_WITH_YOUR_SUBDOMAIN` in `BETTER_AUTH_URL` with your
     workers.dev subdomain, then run `npm run typecheck` to regenerate
     `worker-configuration.d.ts`.
   - Verify both Hyperdrive configs: `npm run hyperdrive:check`
     (connector role + caching disabled).
6. Auth database: `npm run db:migrate:remote` (D1 migrations in
   `migrations/`). If your account already has the free plan's 10 D1
   databases, see `docs/costs-and-cleanup.md` before creating another.
7. Secrets: generate a fresh secret (`openssl rand -base64 32`) and set it
   with `npx wrangler secret put BETTER_AUTH_SECRET`. For local dev, copy
   `.dev.vars.example` to `.dev.vars` with that fresh value. No other
   Worker secret is needed (the Worker holds no database connection
   string). For the embed script, copy `.env.workers-ai.example` to
   `.env.workers-ai` and fill in your Workers AI token and account ID.
8. Sign in once after deploying (step 10 below) to create your company,
   note its company ID, then seed and embed, per company and tier, e.g.:
   `DATABASE_URL=<owner-url> npm run db:seed -- <your-company-id>` and
   `npm run embed -- <your-company-id> harbor` (add
   `--tier enterprise` for an enterprise company; use `peak` for the
   second demo company). Repeat for a second company so you can test
   isolation. As each company's admin, set its playbook with
   `update_company_playbook` (different targets/terms/sign-off per
   company) — or ask the model to, in chat.
9. Deploy: `npm run deploy` (builds the widgets first). Put the live URL
   at the top of this file, replacing `TODO(user)`, as
   `Live /mcp URL: https://learn-mcp-step-10.<your-subdomain>.workers.dev/mcp`.
10. Test in Claude (claude.ai or Claude Desktop) as company A: connect the
    `/mcp` URL, sign in, then try "Prepare our monthly sales review for
    March 2025" — approve the `monthly-sales-review` and
    `company-playbook` skills when the client asks, and confirm the review
    follows the skill (period stated, totals from `get_sales_summary`,
    playbook targets/sign-off named, at most three recommendations).
    Note what the approval prompt looks like. Then, as A's admin, change
    the playbook targets and confirm the client asks for approval again
    (the digest changed). Also check earlier steps still work, e.g.
    "Show me my latest orders" and "What is our discount policy?".
11. Repeat in ChatGPT (custom MCP server in ChatGPT Plugins / developer
    mode) as company A, then reconnect as company B in both clients and
    confirm B's playbook shows only B's targets/terms/sign-off, never A's.
    If a client doesn't support the Skills extension yet, confirm the rest
    of the server (tools, widgets) still works there, check the skills
    with the MCP Inspector (`skills/list`, `skills/get`,
    `resources/read` on the two `skill://` URIs), and record the support
    status from the client support matrix here.
12. Screenshots: save the monthly-sales-review skill and a company
    playbook in use in Claude as `claude.png` and in ChatGPT as
    `chatgpt.png` in this folder (crop out anything private; or note the
    client-support status if skills aren't available there yet).
13. Practice questions: write your answers on one line here before opening
    the answers in the step README, e.g. `Practice: 1 ?, 2 ?, …` TODO(user).
    Optional and ungraded: the Connector sample exam first sitting (see
    the step README) — record your score overall and per domain here if
    you sit it. TODO(user).
14. Project defence (milestone step): record up to five minutes — it works,
    one tool end to end, one tenant-isolation decision, one change you
    made — and add its link here. TODO(user).
15. Reflection (below), then review, commit, tag `step-10-done` and push
    in GitHub Desktop, and update your submission form response.

## Verification status (what was actually run)

Run offline in this folder on 2026-12-11:

- `npm install` — passed (350 packages; exact versions pinned in
  `package.json`, `package-lock.json` updated to `learn-mcp-step-10`).
- `npm run build:widgets` — passed: 645,134 bytes, 183,635 gzipped
  (budget 700,000).
- `npm run typecheck` — passed (`wrangler types` + TypeScript 7, strict;
  `worker-configuration.d.ts` regenerated with the step-10 URL).
- `npm test` — passed: 82 tests passed, 21 skipped, 0 failed
  (9 test files passed, 2 skipped). The 8 new offline skills tests pass.
  The skipped tests are the Postgres-backed suites (cross-tenant data
  suite including the new playbook-isolation database test,
  policy-search data suite, production-postgres), skipped because
  `TEST_DATABASE_ADMIN_URL` is not set and no local Postgres/pgvector is
  available here; they run in CI (`.github/workflows/step-10.yml`
  provides a pgvector service), which is where migration 012 executes.
- `npm run eval:retrieval` — passed with the offline test embedder:
  found in top 3 8/10, correct abstentions 2/2, at or above
  `evals/baseline.json`.
- Migrations 001–011, `evals/`, `policies/` and the D1 `migrations/` were
  diffed against step 9 and are byte-for-byte identical; step 8/9 feature
  files (`src/embedding.ts`, `src/policies.ts`, widgets,
  `compare:products`) are unchanged. No secrets or real IDs: every
  resource ID is a `REPLACE_WITH_...` placeholder with a TODO(user).

## Unverified

- Live skill approval/loading in Claude and ChatGPT (including current
  extension support per client), the re-approval prompt after a playbook
  edit, and the MCP Inspector check — needs your deployed server and
  accounts: TODO(user) above.
- Migration 012 against a real Neon `step-10` branch, and the database
  test suites locally (no Postgres here); CI is expected to cover the
  suites, but that run has not happened yet.
- Hyperdrive/D1/KV provisioning, `hyperdrive:check`, seeding, embedding
  with real bge-m3, and deploy — all TODO(user) above.

## Reflection

TODO(user): what you learned, what was hard and how you got past it, and
what you will learn next on your own (three lines, in your own words).
