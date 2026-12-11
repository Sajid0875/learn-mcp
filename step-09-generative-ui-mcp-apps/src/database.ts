import { Client } from "pg";
import type { TenantContext } from "./tenant";

// One connection per operation; never keep a socket or a caller in module state.
export async function withDatabase<T>(url: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000, query_timeout: 10000 });
  // Do not log the error object: it can contain connection details or SQL data.
  client.on("error", () => console.error("Postgres connection interrupted"));
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function tenantTransaction<T>(url: string, orgId: string, run: (client: Client) => Promise<T>, readOnly = true): Promise<T> {
  return withDatabase(url, async (client) => {
    await client.query(readOnly ? "BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ" : "BEGIN");
    try {
      await client.query("SET LOCAL statement_timeout = '5s'");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
}

type Binding = { connectionString: string };

type TenantBindings = { HYPERDRIVE_SHARED: Binding; HYPERDRIVE_ENTERPRISE: Binding };

// This is deliberately code, not a value read from D1 or a request. Adding a
// paid tier is an audited config change rather than an input-validation bug.
function databaseFor(ctx: TenantContext, env: TenantBindings): Binding {
  return ctx.tier === "enterprise" ? env.HYPERDRIVE_ENTERPRISE : env.HYPERDRIVE_SHARED;
}

// Every runtime business query enters here with the identity verified by /mcp.
// Admin migration/seed programs use the lower-level transaction helper above.
export async function forTenant<T>(env: TenantBindings, ctx: TenantContext, run: (client: Client) => Promise<T>, readOnly = true): Promise<T> {
  if (!ctx.orgId || !ctx.userId) throw new Error("VERIFIED_IDENTITY_REQUIRED");
  return tenantTransaction(databaseFor(ctx, env).connectionString, ctx.orgId, async client => {
    // One round trip (it goes through Hyperdrive on every tool call) answers
    // both safety questions:
    //  safe_role: we are the limited connector, with no superuser, bypass,
    //    role/database creation or role memberships that could widen access.
    //  unsafe_object: no reachable SECURITY DEFINER function, non-invoker
    //    view or materialized view could read rows without our RLS.
    const { rows: [check] } = await client.query<{ safe_role: boolean; unsafe_object: boolean }>(`
      SELECT
        EXISTS (
          SELECT 1 FROM pg_roles
          WHERE rolname = current_user AND rolname = 'stockroom_step09_connector'
            AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)
        ) AND NOT EXISTS (
          SELECT 1 FROM pg_auth_members WHERE member = current_user::regrole
        ) AS safe_role,
        EXISTS (
          SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prosecdef
            AND has_function_privilege(current_user, p.oid, 'EXECUTE')
          UNION ALL
          SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname IN ('public', 'staging')
            AND has_table_privilege(current_user, c.oid, 'SELECT')
            AND (c.relkind = 'm' OR (c.relkind = 'v'
              AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)))
        ) AS unsafe_object`);
    if (!check?.safe_role) throw new Error("UNSAFE_CONNECTOR_ROLE");
    if (check.unsafe_object) throw new Error("UNSAFE_DATABASE_OBJECT");
    return run(client);
  },readOnly);
}
