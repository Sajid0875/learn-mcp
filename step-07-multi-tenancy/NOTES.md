Live /mcp URL: https://learn-mcp-step-07.sajid0875-mcp.workers.dev/mcp

# Step 7 notes

## Neon, Hyperdrive and deployment (December 8, 2026)

- **Migration chain fix.** The first Step 7 commit had edited migrations 005 and
  006 to rename the connector role. A Neon branch copied from `step-06` already
  records those migrations with Step 6's checksums, so `db:migrate` would have
  refused them. 005 and 006 are now byte-for-byte Step 6's. A new
  `007_step07_connector.sql` creates `stockroom_step07_connector` with the same
  least-privilege grants and revokes all of Step 6's connector access in this
  database. The settings migration moved to `008_tenant_settings.sql` because it
  grants to the Step 7 role. It had not been applied anywhere before the rename.
- Checked on a disposable local PostgreSQL 16 (deleted afterwards): upgrading
  from Step 6's 001–006 and a fresh install both end with 001–008, forced RLS on
  12/12 `org_id` tables, and identical grants. `npm test` with
  TEST_DATABASE_ADMIN_URL: 55/55 passed.
- Neon branch `step-07` (from `step-06`, auto-delete off). Shared tier: database
  `neondb` on that branch. Enterprise tier: a separate Postgres database,
  `stockroom_enterprise`, on the same branch. The data is separate, but the
  compute and the Postgres roles are shared, because roles belong to the whole
  branch. A stricter silo would put enterprise companies in their own Neon
  project. Record this trade-off in TENANCY.md.
- `npm run db:migrate:all`-equivalent: 001–008 applied to both databases. The
  connector password was generated and set once (roles are branch-wide), never
  shown. The connector sees 0 orders in each database with no company set.
- Hyperdrive, both created with `--caching-disabled`, connector user, direct
  (non-pooler) host:
  - `learn-mcp-step-07-shared` → `neondb`: `15fc318b9a654c248b5df7317b52a5a6`
  - `learn-mcp-step-07-enterprise` → `stockroom_enterprise`: `d853b48f982a4863acae58af3fdf9835`
  `npm run hyperdrive:check` now checks both bindings, and both pass.
- Typecheck passed; `npm test` 52 passed, 3 skipped (no local Postgres in that run).
- Deployed version `d9bf799a-b68c-4c0e-b16c-dabc548ee5bc` with a fresh
  `BETTER_AUTH_SECRET` uploaded in the same deploy (never printed). Live: `/mcp`
  401 with `resource_metadata`, `/sign-in` 200, Step 6 still live.
- Already in place from the first Step 7 commit (checked): remote D1
  `learn-mcp-step-07-auth` with all migrations including `0003_tenant_registry`,
  and the KV namespace `b1ff4b1dbb5b4a0d9dfdda89e252e48a`.

## Test companies (December 8, 2026)

- Two users signed up, each with their own company. "Sajid Traders's company"
  (`wydnpsQr…19Yw`) is `shared`. "fayaz's company" (`4PBucaDl…x6fI`) was set to
  `enterprise` with a D1 upsert on `tenant_registry`. That is a control-plane
  change, not something a tool can do.
- Seeded each company into its tier's database. Counted with explicit `org_id`
  filters (the owner role bypasses RLS on Neon): `neondb` has the shared company
  (3 customers, 36 orders) and 0 enterprise rows; `stockroom_enterprise` has the
  enterprise company (3 customers, 36 orders) and 0 shared rows.
- Both companies start from the same demo data, so for screenshots, make a
  difference visible first (for example, create an order in one company and
  show the other can't see it).

## Client checks

- `claude.png`: Claude (connector "step7-stockholm"), signed in as Sajid
  Traders (shared), lists its own newest orders #123 and #122.
- `chatgpt.png`: ChatGPT (connector "step-7 Stockholm") created order #124. The
  database shows it in `neondb` under Sajid Traders (shared), so ChatGPT was
  signed in as the same shared user, not as the enterprise user.
- `chatgpt-2.png`: ChatGPT, reconnected in a private window and signed in as
  fayaz (enterprise, admin). `list_my_companies` shows only "fayaz's company"
  (active), and its newest orders are #123 and #122. Sajid's #124 is not there,
  so the two users in different companies each see only their own data. This
  ran on the redeployed version 46dc8366.
- `chatgpt-3.png`: still signed in as fayaz, asked ChatGPT for "the orders of
  Sajid Traders's company". It checked `list_my_companies`, found only fayaz's
  company, and retrieved nothing. It said the connector works only on the
  signed-in company and told the user to reconnect. No tool accepts a company,
  so there was no way to ask for another one. This is a refusal by design, not
  a server error. The server-side refusals (a replayed cursor, a forged company
  token getting 403) are covered by the cross-tenant suite.

## Cross-tenant suite (December 8, 2026)

- `test/tenancy/cross-tenant.test.ts` runs with `npm test`. Companies A and B
  are shared-tier (same tables, kept apart by RLS); E is enterprise-tier (its
  own database). Acting as one company, every attempt to reach another fails.
  Attempts covered:
  - guessed customer and product IDs that exist only in A;
  - a replayed list cursor;
  - extra `orgId` or KV-key arguments;
  - a poisoned KV settings entry;
  - a query with its WHERE clause removed (RLS returns only the current company, and nothing with no company set);
  - a cross-company INSERT (42501);
  - a forged token for a company the user doesn't belong to (403);
  - a removed member's next call (403);
  - an admin removing another company's member;
  - a misrouted tier (an empty company, never another one).
  The suite also checks that no tool takes a company or user field, and that a
  guessed resource URI is refused.
- Results: `npm test` with a disposable local PostgreSQL 16: 66/66 passed.
  Without a database: 56 passed, and the 10 data tests are skipped with a
  warning. Planting a shared settings cache key failed 1 test, and a router
  that ignores the tier failed 2, so the suite catches real leaks.
- The suite found one bug: the tier lookup, which can write to
  `tenant_registry`, ran before membership was confirmed. It now runs only
  after membership and the app are confirmed. Deployed as version
  `46dc8366-b6b4-4902-bf17-e0dc3b65b5be`: live `/mcp` 401 with `resource_metadata`,
  `/sign-in` 200, `BETTER_AUTH_SECRET` still set.

## Still to do

- `TENANCY.md`: the isolation-model comparison, the decision, the boundaries
  from the README's implementation contract, and the test results.
- Reset the step-07 `neondb_owner` password in the Neon console (the owner
  file was deleted on December 8, 2026, but the password in it still works).

## Reflection (complete in your own words)

What I learned:
What was hard and how I got past it:
What I will learn next on my own:
