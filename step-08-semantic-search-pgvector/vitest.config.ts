import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { readdir, readFile } from "node:fs/promises";

// Reads a policy set (policies/<name>/*.md) into { "discounts.md": "..." }.
async function policySet(name: string) {
  const folder = `./policies/${name}`;
  const files = (await readdir(folder)).filter(f => f.endsWith(".md")).sort();
  return Object.fromEntries(await Promise.all(files.map(async f => [f, await readFile(`${folder}/${f}`, "utf8")])));
}

// Wrangler parses Hyperdrive before Miniflare overrides. Never borrow the
// developer's live connection while starting tests that need no database.
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SHARED =
  "postgresql://stockroom_step08_connector:test@127.0.0.1:1/unavailable";
process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_ENTERPRISE =
  "postgresql://stockroom_step08_connector:test@127.0.0.1:1/unavailable";

// Runs the tests inside the real Workers runtime (workerd via Miniflare),
// using the same wrangler.jsonc that `wrangler dev` and `wrangler deploy` use,
// with local D1 (never the deployed database).
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Never call Cloudflare from tests: the AI binding stays unused because
      // EMBEDDER=test selects the offline embedder. No network, no login.
      remoteBindings: false,
      miniflare: {
        hyperdrives: {
          HYPERDRIVE_SHARED: "postgresql://stockroom_step08_connector:test@127.0.0.1:1/unavailable",
          HYPERDRIVE_ENTERPRISE: "postgresql://stockroom_step08_connector:test@127.0.0.1:1/unavailable",
        },
        bindings: {
          // Test-only values, not secrets: the tests talk to a local URL and
          // sign tokens with keys that exist only in the local test database.
          BETTER_AUTH_URL: "http://localhost:8787",
          BETTER_AUTH_SECRET: "test-only-secret-not-used-anywhere-else-0123456789",
          EMBEDDER: "test",
          TEST_POLICIES: { harbor: await policySet("harbor"), peak: await policySet("peak") },
          TEST_EVAL: JSON.parse(await readFile("./evals/retrieval.json", "utf8")),
          TEST_BASELINE: JSON.parse(await readFile("./evals/baseline.json", "utf8")),
          TEST_DATABASE_ADMIN_URL: process.env.TEST_DATABASE_ADMIN_URL ?? "",
          TEST_SALES_SQL: await Promise.all((await readdir("./db/migrations")).sort()
            .map(name => readFile(`./db/migrations/${name}`, "utf8"))),
          // Handed to test/setup.ts, which applies them to the local D1.
          TEST_MIGRATIONS: await readD1Migrations("./migrations"),
        },
      },
    })),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
  },
});
