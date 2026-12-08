import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL, URL } from "node:url";
import type { Client } from "pg";
import { withDatabase } from "../src/database.ts";

export async function migrate(client: Client) {
  await client.query("SELECT pg_advisory_lock(5052025)");
  try {
    await client.query("CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    const folder = new URL("../db/migrations/", import.meta.url);
    for (const name of (await readdir(folder)).filter(n => /^\d+_.+\.sql$/.test(n)).sort()) {
      const sql = await readFile(new URL(name, folder), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const previous = await client.query("SELECT checksum FROM public.schema_migrations WHERE name=$1", [name]);
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO public.schema_migrations(name,checksum) VALUES ($1,$2)", [name,checksum]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally { await client.query("SELECT pg_advisory_unlock(5052025)"); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to this step's migration-owner connection string.");
  try { await withDatabase(url,migrate); console.log("Sales migrations applied."); }
  catch { console.error("Migration failed. Check the branch, credentials and migration files; connection details withheld."); process.exitCode=1; }
}
