import { DatabaseSync } from "node:sqlite";
import { createAuth } from "./src/auth";

// Used only by Better Auth's CLI to generate the D1 schema from our plugin
// list (`npm run auth:generate`). It never runs in the Worker. The CLI
// compares an empty in-memory SQLite database (same SQL dialect as D1) with
// the plugins' tables and writes the SQL to create them. The URL and secret
// are placeholders, not real values.
export const auth = createAuth({
  baseURL: "http://localhost:8787",
  secret: "cli-schema-generation-only-not-a-real-secret",
  // Cast: createAuth expects D1, but schema generation only needs a SQLite
  // database to inspect, and Better Auth accepts node:sqlite for that.
  database: new DatabaseSync(":memory:") as unknown as D1Database,
});
