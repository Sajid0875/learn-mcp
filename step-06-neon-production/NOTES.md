Live /mcp URL: https://learn-mcp-step-06.sajid0875-mcp.workers.dev/mcp

# Step 6 implementation

Step 6 is a separate Worker, `learn-mcp-step-06`, with its own local auth
database and fresh local auth secret. It retains Step 5's schema/report tools
and company membership administration, and adds `list_orders`,
`get_sales_summary`, `create_order`, and the read-only lookups `list_customers`
and `list_products` (so the model can find the IDs create_order needs).
Earlier steps are unchanged.

## Data access

The Worker receives its Postgres connection only from `env.HYPERDRIVE`.
Every business tool enters `forTenant` with the identity verified by the OAuth
middleware. The helper opens a transaction, sets a five-second statement timeout,
uses parameterized `set_config('app.tenant_id', $1, true)`, checks the connector
role, executes the queries, and commits or rolls back. Company settings end with
the transaction, including on a pooled connection. D1 remains auth-only.

The connector must be `stockroom_step06_connector`, with no superuser, BYPASSRLS,
CREATEROLE, CREATEDB or role memberships. The SQL migration creates it; do not
create it through Neon's console/API, which can supply elevated memberships.
Since migration 006 it has least privilege: SELECT on the business tables and
`staging.flat_sales`, INSERT on orders, order_items and order_counters, and
UPDATE only on `order_counters.last_id`. It cannot update or delete business
rows, read the 1NF/2NF teaching tables, create schema objects or truncate.
Passwords are set separately by the account owner, never in migrations.

Migration 005 forces RLS on all eleven business tables, including the five
staging tables and the new order counter table. Every policy applies to PUBLIC
and uses the company setting in both USING and WITH CHECK. No company setting
means no rows. Keys and foreign keys still include the company. Keep explicit
company predicates as a second guard. Migration/seed scripts use the owner
connection; the seed reads the demo under its company setting, snapshots it in
memory, switches to the destination inside the same transaction, then inserts.

PostgreSQL owners retain implicit TRUNCATE rights even after REVOKE. A
SECURITY INVOKER trigger rejects truncation by the owner; the connector has no
TRUNCATE privilege in the first place. An owner can deliberately change DDL and
disable this trigger or RLS. Keep that credential out of the Worker. This guard
prevents accidental truncation, not an administrator changing their own schema.

Default PUBLIC function execution is revoked in the application schemas.
`forTenant` also refuses an accessible SECURITY DEFINER function outside system
schemas, an accessible view without security_invoker, or a materialized view in
the business schemas. New migrations must preserve these boundaries and apply
company context when moving existing rows. The owner can still manage DDL.

## Tools

`list_orders` filters by dates, customer or product. It orders by descending
date and order ID, returns at most 50 records, and signs its keyset cursor with
HMAC. A cursor is bound to company, user and filters and expires after an hour.
The response's revenue is for that page only; filtering by product selects whole
orders containing the product, so totals include all their lines.

`get_sales_summary` reuses reviewed report queries for month, product and
customer summaries. Truncation is explicit. Money is decimal USD text.

`create_order` validates 1–20 distinct product lines, checks company-owned
customer/products (no row locks: those would need UPDATE privilege; the
composite foreign keys enforce existence at insert), and copies current catalog prices into
sale-time unit_price. The header, lines and company order counter commit together.
A required requestId UUID serializes retries: identical arguments by the same
user return the saved order, while changed arguments are refused. It records a
sale without charging money or shipping anything. Missing and foreign IDs return
the same error, and database details/rows are kept out of errors and logs.

## Local checks

Run commands from this folder. Dependencies are pinned, with a separate lockfile.

- `npm install`
- `npm run typecheck` (generates Wrangler types and then runs TypeScript;
  the wrapper supplies an inert local Hyperdrive address for type generation)
- `npm run db:migrate:local` (applies this step's D1 auth migrations locally)
- `npm test` (Workers-runtime auth, validation and MCP contract tests)
- Set `TEST_DATABASE_ADMIN_URL` to a disposable local Postgres cluster with
  CREATEDB and CREATEROLE privileges, then run `npm run test:db` and `npm test`.
  Both suites create randomly named databases and non-superuser owner roles,
  apply real migrations, use the actual limited connector, and remove their
  databases/owner roles afterward. Do not use a shared or production cluster:
  the fixture also sets a test-only password on the fixed connector role.

Without TEST_DATABASE_ADMIN_URL, the three Workers/Postgres tests are skipped
and print a "SKIPPED" warning; the standalone database suite requires it. Local Hyperdrive emulation
connects directly to Postgres and does not prove Cloudflare pooling or caching.

Verified on December 8, 2026: TypeScript passed; all 52 Workers-runtime tests
passed with the Postgres fixture enabled; all 11 database tests passed on local
PostgreSQL 16. Both local D1 migrations applied successfully. The copied Step 5
migration files are byte-for-byte unchanged, so their recorded checksums survive
branch copying. The temporary Postgres server was stopped after these checks.

## Which check catches which fault

The data matrix discovers every business table from its org_id column, checks
RLS/FORCE, reads without WHERE as company A and with no company, attempts
cross-company writes, and exercises every business report and new tool. Own-row
checks matter: an empty result must not pass simply because it contains no leak.

| Injected fault on the owned test database | Expected evidence |
| --- | --- |
| customers policy WITH CHECK (true) | Cross-company write matrix fails; restoring the policy makes it pass. |
| Real report query outside the tenant transaction | Own-company January revenue check fails; the transaction restores it. |
| Real report SQL with its org_id predicate removed | RLS hides the defect and the result matrix still passes. Running the same mutated query with an explicit test-only bypass role makes the comparison fail. |

The separate bypass check compares actual report, comparison, summary and list
queries with their protected results and tests foreign customer/product writes.
It runs only on the disposable database. Fault injection changes the SQL actually
executed by Postgres, not fabricated results. Policy/object mutations are restored
in finally blocks; all seeded and fault-created data is discarded with the test DB.
Other checks cover concurrent writes, retry keys, rollback after lines were
inserted, price history, cursor isolation, schema privileges and unsafe objects.

## Production deployment (December 8, 2026)

- Neon: branch `step-06` created from `step-05` in the console (auto-delete
  off). Step 5's branch is untouched. No separate dev branch was created yet, so
  local `npm run dev` against Neon still needs one.
- `db:migrate` with the owner connection applied 005 on top of the copied
  001–004 (checksums matched). The first attempt failed only because the branch
  compute was waking up past the 5-second connect timeout; the retry succeeded.
- The connector got a random password set by the owner over psql, never shown.
  Logging in as `stockroom_step06_connector` with no company setting returned 0
  orders: RLS hides everything until the company is set.
- Hyperdrive `learn-mcp-step-06` (`777ac5fbbccb4ffaa695fc3e56b3ab33`) points at
  the direct (non-pooler) step-06 host as the connector, created with
  `--caching-disabled`. `npm run hyperdrive:check` passed.
- Typecheck passed; `npm test` 49 passed, 3 skipped (no local test Postgres in
  this run).
- Deployed version `f94e6707-8dfe-4e24-9ca9-89611378f8f3` with a freshly
  generated `BETTER_AUTH_SECRET` uploaded in the same deploy (never printed).
  The Worker has no DATABASE_URL secret. Live: `/mcp` 401 with
  `resource_metadata`, protected-resource metadata correct, `/sign-in` 200,
  Step 5 still live.
- Signed up in Claude; company `12zxXLFY9qng3k2kasJoAl4SgBoAmovd` seeded with
  `db:seed`: 3 customers, 3 products, 36 orders, 108 lines (counted with an
  explicit `org_id` filter). A first count of 12/12/144/432 was wrong: it ran as
  `neondb_owner`, which Neon created with BYPASSRLS, so it counted all four
  companies on the branch. Lesson: the owner role skips RLS on Neon, so owner-run
  checks need explicit company predicates, and only the connector
  (`rolbypassrls=false`, verified) may ever reach the Worker.
- Client passes (screenshots `claude.png`, `chatgpt.png`): the monthly summary
  returned $14,724.00 over 12 months (avg $1,227.00), matching the seeded
  series, in both apps. Paging worked in Claude. Two orders exist, each two units
  of product 1 for customer 1 at 40.00 and each with its own request UUID: #124
  and #125, one per client run. In Claude, repeating the order with the same
  UUID returned the original #125 instead of a second order. The database has one
  row for that UUID (unique on org_id, request_id), so retry protection works live.
  Note: the Claude connector is still labelled "stockroom-step5", but it is the
  Step 6 URL (list_orders and create_order exist only in Step 6).

Security housekeeping: the owner connection string sat in a git-ignored file
during setup, and a review agent's secret scan read it. I deleted the file and
reset the step-06 `neondb_owner` password, so that credential no longer works.

Screenshots: `claude.png` (summary and same-UUID replay of #125),
`claude-2.png` (list_products and order #126), `chatgpt.png` (revenue summary).
Still to do by me: fill in the reflection below. Optional: rename the Claude
connector from "stockroom-step5", a ChatGPT paging/order screenshot, and a
second-company isolation check against the deployment.

## Review fixes (December 8, 2026)

After `/step-verify 06` and `/step-review 06`, I fixed findings 2–6:

- New read-only tools `list_customers` and `list_products` (`src/catalog.ts`),
  keyset-paged by ID, company-scoped, with no customer emails.
- Every tool now returns a compact text rendering (one line per row) next to
  its structuredContent, instead of repeating the JSON. The data still reaches
  clients that show the model only text.
- Migration 006 narrows the connector to least privilege (see Data access).
  `create_order` lost its `FOR SHARE` locks, which needed UPDATE privilege.
  The DB tests changed with it: the planted WITH CHECK bug moved to `orders`,
  the price-history test changes the price as the owner, and new assertions
  prove no UPDATE/DELETE grants.
- `forTenant` runs its role and unsafe-object checks in one query (one round
  trip per call instead of three), with the same refusals.
- Skipped DB tests now warn loudly. Evidence from a disposable local
  PostgreSQL 16 cluster (stopped and deleted afterwards): `npm run test:db`
  12/12 passed, and `npm test` 52/52 passed with nothing skipped.
- Applied 006 to Neon `step-06` (grants checked afterwards in
  information_schema) and redeployed version
  `46b1ccc1-ce5c-44a3-9ce4-9c3be180dbe8`. Live: `/mcp` 401, `/sign-in` 200,
  `hyperdrive:check` passed.
- Live check after 006 (`claude-2.png`): in Claude, list_products returned the
  3 products, and create_order saved order #126 (customer 2, product 2, 1 unit
  at 30.00, the catalog price). The database shows it once, and my company now
  has 39 orders. `wrangler tail` showed Claude's /mcp calls returning 200 with
  no `sales_tool_failed` errors. The tail also showed "Postgres connection
  interrupted" (from the client's error handler) on calls that succeeded,
  probably as the connection closes after `end()`. Worth looking into; not a
  failure.

## Setup runbook (reference)

Deployment preparation on December 8, 2026 created the separate remote D1
database `learn-mcp-step-06-auth` in APAC (ID
`a16a0b39-6a63-4b3c-8de7-0b9c984da37d`) and configured this Worker's public auth
URL. (Superseded: the Neon branch, Hyperdrive and deployment were completed the
same day; see "Production deployment" below.)

Both remote D1 migrations are applied. The deployment bundle passes Wrangler's
dry run, and TypeScript plus the 49 non-database Workers tests pass again (the
three database-backed tests were explicitly skipped in this preparation run;
their earlier local verification is recorded above).

1. Create Neon `step-06` from `step-05`, and a development branch from `step-06`.
   Keep Step 5's database untouched. On each Step 6 branch, set DATABASE_URL in
   your terminal to the owner connection from a secret manager, then run
   `npm run db:migrate`. The first four migrations retain their checksums and
   are skipped on a copied Step 5 database. Set a new connector password on each
   branch with an interactive tool such as psql's `\password`; keep it out of git.
2. For local development export
   `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` from an ignored
   shell file or secret manager, using the dev branch's connector URL, then run
   `npm run dev`. The connection needs its password and Neon TLS settings.
   Never put localConnectionString or an owner URL in wrangler.jsonc.
3. Create `learn-mcp-step-06` Hyperdrive using the production branch's direct
   connector URL (Neon's pooling toggle off). Set `--caching-disabled=true`
   when creating it, or turn off query caching in Cloudflare's dashboard.
   Hyperdrive caches do not safely key results on our transaction-local company;
   an identical query must never reuse another company's answer. Replace the
   placeholder binding ID and run `npm run hyperdrive:check`; it checks the remote
   config's connector username and caching.disabled flag without printing origin
   details. Local tests cannot establish that the deployed config is safe.
4. Already completed: checked the account's D1 count, created
   `learn-mcp-step-06-auth`, configured its binding and applied both remote auth
   migrations. Do not create another copy of this database.
5. Set the public BETTER_AUTH_URL to this Worker's URL, and store a fresh
   BETTER_AUTH_SECRET with `wrangler secret put`. The Worker needs no DATABASE_URL
   secret after switching to Hyperdrive. If a temporary migration-era secret was
   set on this Step 6 Worker, delete that Step 6 secret after the switch.
6. After an authorized deployment, sign in and seed your new D1 company's ID
   with `npm run db:seed -- <company-id>` and the matching Neon owner environment.
   A copied company that already has sales is refused instead of overwritten.

Before publishing, run hyperdrive:check. After publishing, verify the binding ID
in the deployment and Hyperdrive metrics while making MCP calls; repeat the
cross-company checks against that deployment. Test Inspector before the client
passes. Try in Claude and ChatGPT: "Show two orders, then the next page",
"Summarize our revenue by month", and "Record two units of product 1 for
customer 1 today; use a new request UUID". Confirm the saved order appears only
for its company. Record the actual URL and screenshots after those passes.

## Reflection (complete in your own words)

What I learned:
What was hard and how I got past it:
What I will learn next on my own:
