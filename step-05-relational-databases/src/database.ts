import { Client } from "pg";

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

export async function readCompany<T>(url: string, orgId: string, run: (client: Client) => Promise<T>): Promise<T> {
  return withDatabase(url, async (client) => {
    await client.query("BEGIN READ ONLY ISOLATION LEVEL REPEATABLE READ");
    try {
      await client.query("SET LOCAL statement_timeout = '5s'");
      // Transaction-local; step 6 adds database-enforced RLS to the explicit filters.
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
