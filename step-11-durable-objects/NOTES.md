Live /mcp URL: https://learn-mcp-step-11.sajid0875-mcp.workers.dev/mcp

# Step 11 notes: Per-User State with Durable Objects

## What was built

Step 10's server, copied forward and renamed to step 11
(`learn-mcp-step-11`, package and server version `11.0.0`), plus per-user
state that must be exact, in a Durable Object bound in the same Worker
that serves `/mcp`:

- **`UserState` Durable Object** (`src/user-state.ts`, exported from
  `src/index.ts`, bound as `USER_STATE` in `wrangler.jsonc` with migration
  tag `v1`, `new_sqlite_classes: ["UserState"]`). One object per signed-in
  user. The `/mcp` handler stays stateless (`createMcpHandler`, created
  once, no session): the object holds application state behind the
  verified identity, never an MCP session, and nothing is kept in Worker
  memory between requests. This differs from the old `McpAgent` pattern
  (one Durable Object per MCP session, holding protocol/session state):
  here the object is keyed by the person, survives across connections and
  clients, and the protocol layer holds nothing.
- **Draft order tools**: `add_to_draft` (set customer and/or sale date
  and/or add product lines; adding a product already in the draft merges
  quantities; at most 20 distinct products, 10,000 per line — the same
  limits as `create_order`; a refused add leaves the stored draft
  untouched), `view_draft` (read-only; shows what is still missing and
  when the draft expires; viewing does not extend the expiry),
  `clear_draft` (destructive, idempotent), and `submit_draft`. All inputs
  are strict Zod 4 `z.object(...)` schemas with correct annotations.
  Prices are not stored in the draft: submit copies current catalog
  prices, exactly like `create_order`. Customer/product existence is
  checked at submit time by the existing `create_order` logic under RLS,
  so a draft can never write another company's order.
- **`submit_draft` is idempotent and clears only after saving.**
  `prepareSubmit` validates completeness and freezes the draft
  (`submitting: true`); the draft's UUID is the `create_order`
  `requestId`, so if the order is saved but the reply (or the clear) is
  lost, calling `submit_draft` again replays the saved order instead of
  creating a second one. A definite validation error (unknown customer
  or product) unfreezes the draft for fixing; an ambiguous failure keeps
  it frozen and tells the model exactly how to finish. The draft is
  cleared only after the Neon write succeeds, and only that draft
  (matched by `draftId`).
- **Per-user write rate limit**: at most 20 write-tool calls per user per
  minute, counted exactly in the user's object (sliding window of
  timestamps; only allowed calls are recorded, so retrying while limited
  neither succeeds nor pushes the retry time away). It is checked first
  in every write tool: `update_company_settings`,
  `update_company_playbook`, `invite_member`, `remove_member`,
  `create_order`, `add_to_draft`, `clear_draft`, `submit_draft` and
  `add_policy_document`. Read-only tools are not limited. When exceeded,
  the error says what happened, the limit, the exact time to try again
  (`retryAt`, about N seconds), that retrying sooner will not work, and
  that nothing was written. If the limit cannot be checked, the write
  fails closed. Cloudflare's built-in rate-limit binding was not used:
  its counts are approximate and per location, so it cannot give an exact
  per-user limit (see the step README).
- **Alarm clean-up**: every draft touch sets the object's alarm for 24
  hours later; the alarm clears a draft untouched for a day (and prunes
  stale rate-limit timestamps). A lazy expiry check on read/add/submit
  backs the alarm up, so a stale draft is never resurrected even if an
  alarm delivery is delayed. When no requests arrive the object simply
  sleeps — it costs nothing and holds its storage until the alarm wakes
  it once to clean up.
- Everything earlier is preserved: step 8's policy search
  (`search_sales_policy`, `add_policy_document`, `policies/`,
  `src/embedding.ts`, `src/policies.ts`), `find_products`,
  `compare:products`, `evals/*.json`, the `--env-file-if-exists` scripts,
  step 9's widgets (`build:widgets`, `ui://` resources,
  `show_order_form`, text + `structuredContent` fallback) and step 10's
  skills (shared `monthly-sales-review`, per-company `company-playbook`,
  `update_company_playbook`). Neon migrations 001–012 are byte-for-byte
  as in step 10 (diffed); the only new migration is
  `013_step11_connector.sql` (below). `compatibility_date` is
  `2026-12-11`, with no `nodejs_compat` flag.

Decisions worth defending: Durable Objects hold only small, short-lived,
per-key state (draft, counter); orders remain business records in Neon
under RLS, queried across users — putting them in per-user objects would
lose that. KV was rejected for the counter because it is eventually
consistent: two parallel calls could both read a stale count and both
pass. The rate limit counts calls, not successes, and is checked before
the admin-role check, so hammering a write tool you cannot use still
counts; identity and membership are already re-checked against D1 on
every request before any tool runs, so a removed or demoted user is
refused before the limit or the write.

## Tenant isolation

- Every Durable Object is named `org:<orgId>:user:<userId>` by the step 7
  `tenantObjectName` helper, from the verified token and the per-request
  D1 membership check only (`userStateFor` in `src/user-state.ts` is the
  one place a tool reaches the caller's object). No tool takes a company
  or user ID — the draft tools' strict schemas refuse extra fields — so
  the model can never name, and therefore reach, another user's object.
  The same user ID in two companies is two different objects; the same
  person connected to a second company gets a separate draft and a
  separate rate-limit allowance there.
- The company still comes only from the verified token; there is no
  switch-company tool. Role is re-checked on the verified identity
  before consequential actions (admin-only writes), and membership
  removal/demotion takes effect on the next call.
- `submit_draft` writes through `forTenant` + `createOrder`, so forced
  RLS, the connector-role check and the composite foreign keys all apply
  exactly as for `create_order`. Migration 013 gives this step its own
  connector role, `stockroom_step11_connector` (least privilege,
  `NOBYPASSRLS`, step 10's narrow grants including the policy tables and
  pgvector's functions, plus `company_playbooks`), and revokes step 10's
  connector in this database. Hyperdrive query caching must stay off
  (see TODO list).
- Tests: `test/user-state.test.ts` (offline, in the Workers runtime)
  builds/merges/clears a draft over several calls, proves drafts are
  never shared between users or between companies for the same user
  (including object-name assertions and refused `orgId`/`userId` tool
  arguments), proves a frozen draft after an unknown submit outcome
  cannot be edited or duplicated, proves the alarm clears only a draft
  untouched for 24 hours, proves exactly 20 of 25 truly simultaneous
  write checks pass, and proves the 21st write-tool call in a minute is
  refused with the recoverable error while read-only tools still work.
  Each test uses its own fresh user, because tests sharing a user share
  one object. The cross-tenant suite additionally refuses caller-supplied
  company/user IDs on all four draft tools, and its database suite (CI)
  submits A's draft into A only, checks B's draft and order list are
  untouched, and checks a draft naming a non-B customer is refused,
  unfrozen, and writes nothing.

## Provisioned and deployed (2026-12-12)

Items 1–7 and 9 below are done; items 8 and 10–14 are still to do.

- Neon branch `step-11` from `step-10` (`br-broad-breeze-binb2smh`, host
  `ep-icy-waterfall-binbaod8`, auto-delete never). Migration 013 is applied
  to `neondb` and `stockroom_enterprise`. The connector password was set
  once and is not recorded anywhere but Hyperdrive. The role has no
  superuser, BYPASSRLS, CREATEROLE or CREATEDB, and it sees 0 orders with
  no tenant set.
- D1 `learn-mcp-step-11-auth` (remote migrations 0001–0003 applied), KV
  `learn-mcp-step-11-settings`, and a fresh `BETTER_AUTH_SECRET`.
- Hyperdrive `learn-mcp-step-11-shared` (caching disabled,
  `stockroom_step11_connector`); `npm run hyperdrive:check` passes for both
  bindings.
- **Known deviation: one Hyperdrive config serves both bindings.** The
  account reached the Workers Free limit of 10 Hyperdrive configs (steps
  6–10 use 9), so `HYPERDRIVE_ENTERPRISE` points at the step-11 shared
  config for now. Why this is acceptable for now: this step's auth database
  is fresh, every new company registers as shared tier, so no request is
  routed to the enterprise binding. Row-level security still filters every
  row by company. The fix: delete a graded step's Hyperdrive configs, or
  move to Workers Paid, then create `learn-mcp-step-11-enterprise` on the
  `stockroom_enterprise` database and point the binding at it.
- Deployed `learn-mcp-step-11`, version `27f4a872-31cf-4b45-ba97-f37466a4d240`.
  The `USER_STATE` Durable Object (`UserState`, migration `v1`) was created
  by that deploy. Smoke test: `/mcp` returns 401 with `resource_metadata`,
  `/sign-in` returns 200, protected-resource metadata returns 200, and step
  10's `/mcp` still returns 401.

## Setup steps (the original TODO list, kept for reference)

Run these from inside `step-11-durable-objects/`. The Durable Object
needs no provisioning command: its namespace belongs to this Worker and
migration tag `v1` creates the class on first deploy.

1. Neon: create branch `step-11` from your `step-10` branch (Neon
   console: Branches → New branch, parent `step-10`), for both the
   shared database and the dedicated enterprise database, the same way
   step 10 was set up.
2. Create a git-ignored `.env.neon-owner` in this folder with the owner
   connection strings for the new branch (never commit it):
   `DATABASE_URL_SHARED=<owner connection string for the shared database>`
   `DATABASE_URL_ENTERPRISE=<owner connection string for the enterprise database>`
3. Apply migrations (001–012 are already recorded on the copied branch;
   only 013 is new) to both databases:
   `npm run db:migrate:all`
4. Set the new connector's password once per database (roles belong to
   the whole branch), using the owner connection in the Neon SQL editor
   or psql, with a fresh generated password you keep in your secret
   manager:
   `ALTER ROLE stockroom_step11_connector PASSWORD '<generated>';`
5. Cloudflare resources for this step only:
   - `npx wrangler d1 create learn-mcp-step-11-auth` → paste the ID over
     `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc`.
   - `npx wrangler kv namespace create learn-mcp-step-11-settings` →
     paste the ID over `REPLACE_WITH_KV_NAMESPACE_ID`.
   - `npx wrangler hyperdrive create learn-mcp-step-11-shared --connection-string="postgresql://stockroom_step11_connector:<password>@<step-11-branch-host>/neondb?sslmode=require" --caching-disabled`
     → paste the ID over `REPLACE_WITH_HYPERDRIVE_SHARED_ID`.
   - Same again for the enterprise database
     (`learn-mcp-step-11-enterprise`, `--caching-disabled`) → paste over
     `REPLACE_WITH_HYPERDRIVE_ENTERPRISE_ID`.
   - Replace `REPLACE_WITH_YOUR_SUBDOMAIN` in `BETTER_AUTH_URL` with your
     workers.dev subdomain, then run `npm run typecheck` to regenerate
     `worker-configuration.d.ts`.
   - Verify both Hyperdrive configs: `npm run hyperdrive:check`
     (connector role + caching disabled).
6. Auth database: `npm run db:migrate:remote` (D1 migrations in
   `migrations/`). If your account already has the free plan's 10 D1
   databases, see `docs/costs-and-cleanup.md` before creating another.
7. Secrets: generate a fresh secret (`openssl rand -base64 32`) and set
   it with `npx wrangler secret put BETTER_AUTH_SECRET`. For local dev,
   copy `.dev.vars.example` to `.dev.vars` with that fresh value. No
   other Worker secret is needed (the Worker holds no database
   connection string). For the embed script, copy
   `.env.workers-ai.example` to `.env.workers-ai` and fill in your
   Workers AI token and account ID.
8. Sign in once after deploying (step 9 below) to create your company,
   note its company ID, then seed and embed, per company and tier, e.g.:
   `DATABASE_URL=<owner connection string> npm run db:seed -- <your-company-id>`
   `npm run embed -- <your-company-id> harbor` (add
   `--tier enterprise` for an enterprise company; use `peak` for the
   second demo company). Repeat for a second company so you can test
   isolation, and set each company's playbook as its admin.
9. Deploy: `npm run deploy` (builds the widgets first; the Durable
   Object migration `v1` is applied by this deploy). Put the live URL at
   the top of this file, replacing `TODO(user)`, as
   `Live /mcp URL: https://learn-mcp-step-11.<your-subdomain>.workers.dev/mcp`.
   To see the object afterwards: Cloudflare dashboard → Workers &
   Pages → `learn-mcp-step-11` → Durable Objects (the `USER_STATE`
   namespace / `UserState` class); objects appear there once a signed-in
   user has called a draft or write tool.
10. Test in Claude (claude.ai or Claude Desktop) as company A: connect
    the `/mcp` URL, sign in, then build a draft over several messages,
    e.g. "Start a draft order for customer 2 with 2 of product 1",
    then in a later message "Add 3 more of product 1 and 1 of product 2
    to my draft, dated 2026-12-08", then "Show me my draft", then
    "Submit my draft". Confirm the order appears in `list_orders`, the
    draft is cleared, and submitting again does not duplicate it. Then
    trigger the rate limit: some clients run "parallel" calls one after
    another while the minute window refills, so ask for enough write
    calls to pass it at that pace — e.g. "Call clear_draft 30 times in a
    row, one after another, and tell me exactly what the refusals say" —
    and confirm the refusals name the limit and the retry time, and that
    read-only tools still work meanwhile. (The exactness under truly
    simultaneous calls is proved by the unit test, not by chat.) Also
    check earlier steps still work, e.g. "Show me my latest orders",
    "What is our discount policy?" and the monthly sales review skill.
11. Repeat in ChatGPT (custom MCP server in ChatGPT Plugins / developer
    mode) as company A, then reconnect as company B in both clients and
    confirm B's draft is empty and B cannot see A's draft or the order
    A submitted from it.
12. Screenshots: save a draft order built over several messages and
    submitted, plus the rate-limit error, in Claude as `claude.png` and
    in ChatGPT as `chatgpt.png` in this folder (crop out anything
    private).
13. Practice questions: write your answers on one line here before
    opening the answers in the step README, e.g.
    `Practice: 1 ?, 2 ?, …` TODO(user).
14. Reflection (below), then review, commit, tag `step-11-done` and push
    in GitHub Desktop, and update your submission form response. (This
    is not a milestone step, so no project-defence video is due.)

## Verification status (what was actually run)

Run offline in this folder on 2026-12-11:

- `npm install` — passed (350 packages; exact versions pinned in
  `package.json`, `package-lock.json` updated to `learn-mcp-step-11`
  `11.0.0`).
- `npm run build:widgets` — passed: 645,134 bytes, 183,636 gzipped
  (budget 700,000).
- `npm run typecheck` — passed (`wrangler types` + TypeScript 7,
  strict; `worker-configuration.d.ts` regenerated with the step-11 URL
  and `USER_STATE: DurableObjectNamespace<...UserState>`).
- `npm test` — passed: 88 tests passed, 22 skipped, 0 failed
  (10 test files passed, 2 skipped). The 6 new offline Durable Object
  tests pass, including 25 simultaneous write checks allowing exactly
  20. The skipped tests are the Postgres-backed suites (cross-tenant
  data suite including the new draft-submit isolation test,
  policy-search data suite, production-postgres), skipped because
  `TEST_DATABASE_ADMIN_URL` is not set and no local Postgres/pgvector is
  available here; they run in CI (`.github/workflows/step-11.yml`
  provides a pgvector service), which is where migration 013 executes.
- `npm run eval:retrieval` — passed with the offline test embedder:
  found in top 3 8/10, correct abstentions 2/2, at or above
  `evals/baseline.json`.
- `npx wrangler deploy --dry-run` — passed offline: bundle 4,696.24 KiB
  (911.20 KiB gzip), bindings list shows
  `env.USER_STATE (UserState) Durable Object` alongside the placeholder
  KV/D1/Hyperdrive IDs; nothing was deployed.
- Migrations 001–012, `evals/`, `policies/` and the D1 `migrations/`
  were diffed against step 10 and are byte-for-byte identical; the only
  files differing from step 10 are the renames, `src/user-state.ts`,
  `src/server.ts`/`src/index.ts` wiring, the new/extended tests,
  `013_step11_connector.sql` and regenerated types/widgets. No secrets
  or real IDs: every resource ID is a `REPLACE_WITH_...` placeholder
  with a TODO(user).

## Unverified

- Live draft/rate-limit behaviour in Claude and ChatGPT, the Durable
  Object in the Cloudflare dashboard, and the alarm firing on the
  deployed Worker after 24 hours — needs your deployed server and
  accounts: TODO(user) above.
- Migration 013 against a real Neon `step-11` branch, a successful
  `submit_draft` against real Neon, and the database test suites locally
  (no Postgres here); CI is expected to cover the suites, but that run
  has not happened yet.
- Hyperdrive/D1/KV provisioning, `hyperdrive:check`, seeding, embedding
  with real bge-m3, and deploy — all TODO(user) above.

## Reflection

TODO(user): what you learned, what was hard and how you got past it, and
what you will learn next on your own (three lines, in your own words).
