# Spec: Step 07 — Multi-tenancy

**Status:** implementation in progress. This specification records the executable design; client testing and deployment evidence require the Step 7 Neon databases and Hyperdrive configurations.

## Goal

Extend Step 6 so one Stockroom Worker serves shared-tier and enterprise-tier companies without allowing a caller, a tool argument, a cache key or a database route to cross a company boundary.

## Design

- The verified MCP token supplies only the selected organization and user. `resolveIdentity()` rechecks the membership and role on every request and resolves the tier from D1 control-plane data.
- `tenant_registry` lives in the D1 auth/control plane. It does not grant access and never decides the organization for a request. Unknown verified organizations begin on the `shared` tier.
- The tenant router is in `src/database.ts`. Its only choices are the typed `HYPERDRIVE_SHARED` and `HYPERDRIVE_ENTERPRISE` bindings. No database value, request value or tool value names a binding.
- `forTenant()` opens one transaction, sets `app.tenant_id` with the verified organization, then executes the handler. Both databases receive the same migrations, including forced RLS.
- `company_settings` is a business table protected by RLS; its bounded KV cache is named with `tenantKey(ctx, "settings")` and is invalidated on update.
- Admin-only member actions accept email addresses, never user or organization IDs. Removing a member deletes their membership, so the next request fails identity resolution.

## Deliverables

1. Two Hyperdrive bindings, an auth D1 control plane and a settings KV namespace.
2. Tenant context and key/object/envelope helpers.
3. Tenant router, tier registry, synchronized migration runner and `company_settings` migration.
4. `list_my_companies`, settings read/update, invite and removal tools.
5. Cross-tenant unit tests plus a real Postgres matrix once disposable shared and enterprise databases exist.

## Acceptance evidence

- `npm run typecheck` and `npm test` pass.
- `npm run test:db` passes with disposable shared and enterprise Postgres URLs.
- D1 migration history includes `0003_tenant_registry.sql`.
- `npm run db:migrate:all` applies exactly the same numbered SQL migrations to both Neon databases.
- A deployed test demonstrates a shared company and an enterprise company can read only their own data in Claude and ChatGPT.

## Remaining external setup

Create a Neon `step-07` branch from Step 6 plus an enterprise Neon database/branch, run the owner migrations, create two cache-disabled Hyperdrive configurations with the Step 7 connector role, and replace the two Hyperdrive placeholder IDs in `wrangler.jsonc`. Set a fresh Step 7 `BETTER_AUTH_SECRET` before deployment.
