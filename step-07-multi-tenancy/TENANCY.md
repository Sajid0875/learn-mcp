# Tenancy decision record: Step 7

Stockroom's sales server serves many companies (tenants). This record explains
how their data is kept apart, why, where the server touches company data, and
how that is proved.

## The three isolation models

| | **Pool**: shared tables + row-level security | **Bridge**: a schema per company | **Silo**: a database (or Neon project) per company |
| --- | --- | --- | --- |
| **Isolation** | Logical. Every row carries `org_id`, and Postgres RLS filters every query by the company set for the transaction. A bug in a policy, or a role that bypasses RLS, could expose other companies. | Stronger naming separation, but the same database, roles and compute. A wrong `search_path` reaches another company's schema. | Strongest. Another company's rows are not in the database at all. A separate Neon project also separates compute, roles and the connection string. |
| **Cost** | Lowest. One database and one compute for everyone, so a new company costs almost nothing. | Low, but the catalog grows with every company, and connection pooling gets harder. | Highest. Each project has its own compute, and on the free plan the number of projects and branches is limited. |
| **Migrations** | Run once for everyone. | Run once per schema; a half-finished run leaves companies on different versions. | Run once per database; needs a script that loops over every tenant database (`npm run db:migrate:all`). |
| **Noisy neighbours** | One heavy company slows everyone on the shared compute. Needs per-company limits (rate limits come in later steps). | Same as pool: shared compute. | A heavy company only slows itself (with a separate project). |
| **Backup and restore** | Point-in-time restore is for the whole database, so restoring one company means copying its rows out of a restored branch. | Restoring one schema is possible but manual. | Restore one company on its own, without touching the others. |
| **Compliance** | Hard to promise "your data is physically separate" or a data region per company. | Slightly easier to export or delete one company. | Easiest to give one company its own region, its own keys, and a clean delete. Enterprise buyers often ask for this. |

## Decision

- **Most companies: the pool model.** Shared tables in the shared database
  (`neondb`), with `FORCE ROW LEVEL SECURITY`, `USING` and `WITH CHECK` policies on
  `current_setting('app.tenant_id', true)`, set once per transaction. It is the
  cheapest to run and to migrate, and Step 6 already proved RLS works.
- **Enterprise companies: a dedicated database.** A separate Postgres database
  (`stockroom_enterprise`) with the same numbered migrations (001–008), reached
  through its own Hyperdrive config. Its rows never sit next to another
  company's rows, so a missing RLS policy cannot leak them to a shared company.
  RLS is still on there too, as a second layer.
- **The trade-off I accepted.** The dedicated database is on the same Neon
  branch (`step-07`) as the shared one. The data is separate, but the compute and
  the Postgres roles are shared, because Neon roles belong to the whole branch.
  So this is a "silo lite": it does not solve noisy neighbours, and both tiers
  use the same connector role. A real enterprise contract would put the company
  in its own Neon project, with its own compute and roles. Changing that later
  only means a new Hyperdrive config: tools would not change.
- Schema per company (bridge) was not chosen: it adds migration work without
  the cost benefit of pool or the separation of silo.

## Where the company comes from (the implementation contract)

- **Only from the verified token.** The user picks the company when they
  connect, and the token's `org_id` claim speaks for that company for its whole
  life. No tool, resource or prompt accepts a company or user ID; every input
  schema is strict, so an extra `orgId` argument is refused, not ignored.
  `list_my_companies` lists companies but never switches: to work in another
  company, the user reconnects.
- **Re-checked on every request.** `resolveIdentity` (`src/identity.ts`) reads
  membership and role from D1 on every call, so a removed member or a demoted
  admin loses access on the next request, not when the token expires. The tier
  is looked up only after membership is confirmed, so a token for a company the
  caller doesn't belong to never triggers a write to `tenant_registry`.
- **One tenant context.** The result is a `TenantContext` `{ orgId, userId, role,
  companyName, tier }` (`src/tenant.ts`), created only by `resolvedTenant` and
  passed to every tool. Membership decides which company's data a call may
  touch; the role decides what it may do there (admin-only tools return a
  403-style error to members).
- **One router, in code.** `databaseFor` in `src/database.ts` is the only place
  that picks a database: `enterprise` → `HYPERDRIVE_ENTERPRISE`, anything else →
  `HYPERDRIVE_SHARED`. The tier comes from the D1 control-plane table
  `tenant_registry` (`organizationId`, `tier`). The README suggests storing a
  binding name per company; I kept the bindings as a fixed list in code instead,
  so adding a database is a reviewed code change, never a value read from a
  table. Tools never know which tier they use.
- **One transaction helper.** `forTenant` opens every business transaction, sets
  `app.tenant_id` with `set_config(..., true)` (it lasts only for that
  transaction), and first checks that it is connected as the limited
  `stockroom_step07_connector` role (no superuser, no `BYPASSRLS`) and that no
  object can read past RLS.
- **Database roles.** The Worker connects only through Hyperdrive (query caching
  off, because a cache keyed on SQL text can't see the company set inside the
  transaction) as `stockroom_step07_connector`. That role has only the grants
  the tools need. It holds no connection string. The owner role (which bypasses
  RLS on Neon) is used only by migration and seed scripts, never by the Worker.

## Every place the server touches company data

| Where | How it gets the company |
| --- | --- |
| Sales tools (`describe_schema`, `answer_business_question`, `compare_designs`, `get_sales_summary`) | `forTenant(env, identity, …)`; queries also filter on `identity.orgId` |
| Order and catalog tools (`list_orders`, `create_order`, `list_customers`, `list_products`) | `forTenant`; composite keys `(org_id, …)` stop an order pointing at another company's customer or product; list cursors are signed and bound to company, user and filters |
| Settings (`get_company_settings`, `update_company_settings`) | Neon table `company_settings` under RLS; cached in Workers KV under `tenantKey(ctx, "settings")` = `org:<orgId>:settings`, cleared on update |
| Members (`list_company_members`, `invite_member`, `remove_member`, `list_my_companies`) | D1 queries scoped by `identity.orgId` (or `identity.userId` for "my companies"); admin role checked first |
| Resources and prompts | None in this step |
| KV keys, Durable Object names | Built only with `tenantKey` and `tenantObjectName`, which reject `:` and other unsafe characters |
| Background work (later steps) | `TenantEnvelope` `{ orgId, userId, requestId }` is ready for queue messages, Workflow runs, tasks and events |
| Logs | Tool failures log only the tool name and an error class (`sales_tool_failed`), never company data, SQL or connection details |

## Limits I am writing down

- **Invitations can be created but not accepted yet.** `invite_member` records
  an invitation for an email address. The server sends no email and email
  verification is off, so an email address proves nothing here. The
  organization plugin is set to `requireEmailVerificationOnInvitation: true`, so
  nobody can accept an invitation, and someone who signs up with an invited
  address does not join that company (there is a test for this). Accepting
  invitations needs a verified email, which a client-ready server would send.
- **Single sign-on per company** (the optional part of the step) was not built.
- **Enterprise is "silo lite"** (see the decision above): separate data, shared
  compute and roles.
- **Tier changes are manual.** A company becomes enterprise only by a reviewed
  change to `tenant_registry` (done here with a D1 upsert), and its data must be
  moved to the enterprise database at the same time. If the tier and the data
  disagree, the company sees an empty company, never another company's data
  (tested).

## Test results

The cross-tenant suite is `test/tenancy/cross-tenant.test.ts` and runs with
`npm test`. It uses three companies: A and B on the shared tier, and E on the
enterprise tier in its own database. Every test acts as one company and tries
to reach another; every attempt must fail.

| Attempt | Result |
| --- | --- |
| Look for a company, tenant or user field in any tool's input | None found; no resources or prompts are published, and a guessed resource URI is refused |
| Pass another company's `orgId`, or a KV key, as an extra argument | Refused by the strict schemas; nothing of the other company in the reply |
| Use a token for a company the user doesn't belong to (shared or enterprise), or a made-up company | 403 "no longer a member" |
| A member calls an admin tool | 403-style error |
| Company A's admin removes company B's member | "No member with that email"; B's member keeps working |
| A removed member calls again with the same unexpired token | 403 on the very next request; their own company still works |
| Guess customer and product IDs that exist only in company A (from B and from E) | Not listed, filters return nothing, `create_order` is refused, and the error names nothing of A |
| Each company creates an order the same day | Each sees exactly its own order, in both tiers |
| Replay company A's list cursor as B or E | "That cursor is invalid or expired" |
| Read settings after A changes its own; plant a fake value under B's KV key | B and E keep their own settings; the fake value changes only B's answer |
| Run a query with its `WHERE org_id` removed | RLS returns only the current company's rows; with no company set, 0 rows |
| Insert a row for company A while acting as company B | Refused by `WITH CHECK` (SQLSTATE 42501) |
| Route the enterprise company to the shared database by mistake | It sees an empty company, never A's or B's data |
| Count rows in each database | Shared and enterprise rows are only in their own tier's database |

- **With a disposable local PostgreSQL 16** (two databases, one per tier): 66
  of 66 tests passed (December 8, 2026).
- **Without a database:** 56 passed; the 10 database tests are skipped, with a
  warning in the output so a green run is not mistaken for full coverage.
- **Does the suite catch real leaks?** I planted two bugs and ran it again. A
  single settings cache key for every company failed 1 test. A router that
  ignores the tier failed 2 tests. Both bugs were reverted.
- **What it found:** the tier lookup, which can write to `tenant_registry`, ran
  before membership was confirmed. It now runs only after membership is
  confirmed. Fixed and deployed (version `46dc8366`).
- **Live check:** in ChatGPT, signed in as the enterprise user, I saw only that
  company and its own orders (`chatgpt-2.png`). Asking for the shared company's
  orders was refused (`chatgpt-3.png`). In Claude and ChatGPT, the shared user
  saw only their own orders (`claude.png`, `chatgpt.png`).
