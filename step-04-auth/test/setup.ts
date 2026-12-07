import { env } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";

// Creates Better Auth's tables in the LOCAL test D1, from the same migration
// files that `npm run db:migrate:remote` applies to the real database.
// Already-applied migrations are skipped, so this is safe to run per file.
const testEnv = env as unknown as Env & { TEST_MIGRATIONS: D1Migration[] };
await applyD1Migrations(testEnv.AUTH_DB, testEnv.TEST_MIGRATIONS);
