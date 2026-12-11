Live /mcp URL: https://learn-mcp-step-09.sajid0875-mcp.workers.dev/mcp

# Step 09 notes: Generative UI with MCP Apps

## What was built

Step 8's server, copied forward and renamed to step 09 (`learn-mcp-step-09`),
plus three fixed React screens the model picks by picking a tool:

- **OrdersTable** (`ui://stockroom/orders-table.html`), linked to
  `list_orders`. Shows the signed-in company's orders, newest first, with a
  Next page button that calls `list_orders` back through the host using the
  same filters and the identity-bound cursor.
- **SalesChart** (`ui://stockroom/sales-chart.html`), linked to
  `get_sales_summary`. Bar chart of revenue by month, product or customer;
  the group buttons call `get_sales_summary` back through the host.
- **OrderForm** (`ui://stockroom/order-form.html`), linked to the new
  read-only `show_order_form` tool, which returns the signed-in company's
  first 50 customers and products. Submitting calls the existing
  `create_order` tool through the host, with one `requestId` UUID per order
  attempt, so a retry after a lost response replays instead of duplicating.

Key decisions, simply:

- Standard MCP Apps only (`@modelcontextprotocol/ext-apps`:
  `registerAppTool`/`registerAppResource` on the server, `useApp` in the
  widget). No `window.openai` or other client-specific API, so the same
  server renders in Claude and ChatGPT.
- One esbuild bundle (`npm run build:widgets`, run automatically by `dev`
  and `deploy`) inlines React, the ext-apps client and all three widgets
  into `src/widgets/generated.ts`; each `ui://` page is self-contained and
  selects its screen from a global the server sets. The build fails over a
  700,000-byte budget (current bundle: 645,133 bytes, 183,635 gzipped).
- The widget resources declare a CSP with no outside origin
  (`connectDomains`/`resourceDomains`/`frameDomains` all empty): the
  sandboxed page can fetch nothing and can only call tools through the host.
- Every widget tool still returns a text summary and `structuredContent`,
  so a client that renders no widgets loses nothing.
- Tool descriptions say which screen each tool shows and when to pick it
  (table for individual orders, chart for totals/trends, form when the user
  wants to fill one in). Prompts that should each produce a different
  widget: "Show me my latest orders" (table), "How are sales doing by
  month?" (chart), "I want to record a new order myself" (form).
- Widgets treat tool results as untrusted: `src/widgets/shared.ts` checks
  the shape before rendering, and React renders strings as text, never as
  HTML, so a hostile customer name cannot inject markup.
- Host theming: `useHostStyles` follows the chat's light/dark theme and
  style variables; safe-area insets are applied as padding. Tables use
  proper headers/captions, controls are labelled, errors use `role="alert"`.
- Everything from step 8 is preserved unchanged: policy search
  (`search_sales_policy`, `add_policy_document`, `policies/`,
  `src/embedding.ts`, `src/policies.ts`), `find_products`,
  `compare:products`, `evals/baseline.json` + `evals/product-codes.json` +
  `evals/retrieval.json`, the `--env-file-if-exists` scripts, and Neon
  migrations 001–010 byte-for-byte. The only new migration is
  `011_step09_connector.sql` (below). No new tables: widgets are a view on
  the same data.

## Tenant isolation

- The company comes only from the verified token, resolved once per request
  by the tenant module; no tool (including `show_order_form`) takes a
  company or user ID, and strict Zod schemas refuse extra arguments.
- Widget pages hold no company data. Data arrives per tool call, inside
  `forTenant`, so forced row-level security limits it to the caller's
  company. Widget callbacks (paging, regrouping, `create_order`) are
  ordinary tool calls that re-check the caller's verified company and role.
- KV keys start with `org:<orgId>:...`; the orders cursor is HMAC-bound to
  company, user and filters.
- Migration 011 gives this step its own connector role,
  `stockroom_step09_connector` (least privilege, `NOBYPASSRLS`, same grants
  as step 8 including the policy tables and pgvector's functions), and
  revokes step 8's connector in this database. Hyperdrive query caching
  must stay off (see TODO list).
- Tests: the cross-tenant suite now also checks that the only resources are
  the three static widget pages, that `show_order_form`/`get_sales_summary`
  refuse a caller-supplied `orgId`, and (in the database suite) that
  `show_order_form` and the chart tool show only the signed-in company's
  rows in both tiers. `test/widgets.test.ts` pins the tool↔`ui://` linkage,
  the no-outside-origin CSP, self-contained HTML with no external
  references, and the widget-side shape checks.

## TODO(user): provision, deploy and test

Nothing below was done for you: no resources were created, nothing was
deployed, and every ID in `wrangler.jsonc` is a `REPLACE_WITH_...`
placeholder. Run these from inside `step-09-generative-ui-mcp-apps/`.

1. Neon: create branch `step-09` from your `step-08` branch (Neon console:
   Branches → New branch, parent `step-08`), for both the shared database
   and the dedicated enterprise database, the same way step 8 was set up.
2. Create a git-ignored `.env.neon-owner` in this folder with the owner
   connection strings for the new branch (never commit it):
   `DATABASE_URL_SHARED=postgresql://...` and
   `DATABASE_URL_ENTERPRISE=postgresql://...`.
3. Apply migrations (001–010 are already recorded on the copied branch;
   only 011 is new) to both databases:
   `npm run db:migrate:all`
4. Set the new connector's password once per database (roles belong to the
   whole branch), using the owner connection in the Neon SQL editor or
   psql, with a fresh generated password you keep in your secret manager:
   `ALTER ROLE stockroom_step09_connector PASSWORD '<generated>';`
5. Cloudflare resources for this step only:
   - `npx wrangler d1 create learn-mcp-step-09-auth` → paste the ID over
     `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.jsonc`.
   - `npx wrangler kv namespace create learn-mcp-step-09-settings` → paste
     the ID over `REPLACE_WITH_KV_NAMESPACE_ID`.
   - `npx wrangler hyperdrive create learn-mcp-step-09-shared --connection-string="postgresql://stockroom_step09_connector:<password>@<step-09-branch-host>/neondb?sslmode=require" --caching-disabled`
     → paste the ID over `REPLACE_WITH_HYPERDRIVE_SHARED_ID`.
   - Same again for the enterprise database
     (`learn-mcp-step-09-enterprise`, `--caching-disabled`) → paste over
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
8. Sign in once after deploying (step 9 below) to create your company, note
   its company ID, then seed and embed, per company and tier, e.g.:
   `DATABASE_URL=<owner-url> npm run db:seed -- <your-company-id>` and
   `npm run embed -- <your-company-id> harbor` (add
   `--tier enterprise` for an enterprise company; use `peak` for the second
   demo company). Repeat for a second company so you can test isolation.
9. Deploy: `npm run deploy` (builds the widgets first). Put the live URL
   at the top of this file, replacing `TODO(user)`, as
   `Live /mcp URL: https://learn-mcp-step-09.<your-subdomain>.workers.dev/mcp`.
10. Test in Claude (claude.ai or Claude Desktop) as company A: connect the
    `/mcp` URL, sign in, then try "Show me my latest orders" (table +
    Next page), "How are sales doing by month?" (chart + regroup buttons),
    "I want to record a new order myself" (form; submit and check the
    order appears in the table). Also check a step-8 prompt still works,
    e.g. "What is our discount policy?" and "Find something for keeping
    vaccines cold".
11. Repeat in ChatGPT (custom MCP server in ChatGPT Plugins / developer
    mode) as company A, then reconnect as company B in both clients and
    confirm B's table, chart and form show only B's data (different
    customers/products), and that an order recorded as B never appears for
    A. Note anything that renders or behaves differently between clients.
12. Screenshots: save a widget rendering in Claude as `claude.png` and in
    ChatGPT as `chatgpt.png` in this folder (crop out anything private).
13. Practice questions: write your answers on one line here before opening
    the answers in the step README, e.g. `Practice: 1 ?, 2 ?, …` TODO(user).
14. Reflection (below), then review, commit, tag `step-09-done` and push
    in GitHub Desktop, and update your submission form response. (Step 9 is
    not a milestone defence step, so no defence video is due.)

## Verification status (what was actually run)

Run offline in this folder on 2026-12-11:

- `npm install` — passed (350 packages; exact versions pinned in
  `package.json`, `package-lock.json` updated).
- `npm run build:widgets` — passed: 645,133 bytes, 183,635 gzipped
  (budget 700,000).
- `npm run typecheck` — passed (`wrangler types` + TypeScript 7, strict).
- `npm test` — passed: 74 tests passed, 20 skipped, 0 failed
  (8 test files passed, 2 skipped). The skipped tests are the
  Postgres-backed suites (cross-tenant data suite, policy-search data
  suite, production-postgres), skipped because `TEST_DATABASE_ADMIN_URL`
  is not set and no local Postgres/pgvector is available here; they run in
  CI (`.github/workflows/step-09.yml` provides a pgvector service), which
  is where migration 011 and the widget-isolation database test execute.
- `npm run eval:retrieval` — passed with the offline test embedder:
  found in top 3 8/10, correct abstentions 2/2, at or above
  `evals/baseline.json`.
- Migrations 001–010, `evals/`, `policies/` and the D1 `migrations/` were
  diffed against step 8 and are byte-for-byte identical.

## Unverified

- Live rendering in Claude and ChatGPT (table, chart, form, theming,
  callbacks) — needs your deployed server and accounts: TODO(user) above.
- Migration 011 against a real Neon `step-09` branch, and the database
  test suites locally (no Postgres here); CI is expected to cover the
  suites, but that run has not happened yet.
- Hyperdrive/D1/KV provisioning, `hyperdrive:check`, seeding, embedding
  with real bge-m3, and deploy — all TODO(user) above.
- Whether both clients' current MCP Apps support renders all three widgets
  identically; note differences when you test.

## Reflection

TODO(user): what you learned, what was hard and how you got past it, and
what you will learn next on your own (three lines, in your own words).
