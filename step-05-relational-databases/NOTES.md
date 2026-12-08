Live MCP URL: https://learn-mcp-step-05.sajid0875-mcp.workers.dev/mcp

# Step 5 implementation notes

The Worker retains Step 4's Better Auth sign-in, company consent, token and
membership checks. Business data moves from KV to Postgres. The three sales
tools use fixed SQL and the verified company; the admin membership tool remains.
No notes binding, notes resources or notes prompts are carried into this step.

## Database walkthrough

`001_flat_sales.sql` imports 2025 sales for two fictional companies. Each has
36 orders and 108 order lines. Pipe-separated product IDs, names, categories,
quantities and prices illustrate repeating groups. Customer 1 appears with
Karachi and Lahore, illustrating inconsistent copies of one customer fact.

`002_first_normal_form.sql` splits each product group into one order line.
Each cell now has one value, and `(org_id, order_id, line_no)` identifies a line.
Order and product facts still repeat across lines.

`003_second_normal_form.sql` moves order facts into `orders_2nf` and product
facts into `products_2nf`; items retain quantity and the price paid. Order date
depends on the order key; product name depends on the product key. Customer
details still depend on customer ID through the order, so another step is needed.

`004_third_normal_form.sql` puts customer details in `customers` and category
names in `categories`. Products reference categories; orders reference customers;
items reference orders and products. Every primary and foreign key contains
`org_id`, so a reference cannot cross companies. The demo resolves conflicting
customer cities using the latest observation. Confirm this rule with a real
client before importing their data. These reports group historical sales by
the customer's current city; historical shipping addresses would need their
own explicit snapshot.

`order_items.unit_price` is the agreed sale price, a separate fact from the
current catalog price. Changing the catalog must never change old revenue.
Preserving that separate fact is consistent with 3NF; it is not automatically
a violation of normalization.

```mermaid
erDiagram
  customers ||--o{ orders : "org_id + customer_id"
  categories ||--o{ products : "org_id + category_id"
  orders ||--o{ order_items : "org_id + order_id"
  products ||--o{ order_items : "org_id + product_id"
```

The flat design has an update anomaly (cities disagree), an insert anomaly
(a new product needs a sale row), and a delete anomaly (deleting its final sale
loses the only product record). `compare_designs` reads both designs without
mutating data, reports actual conflicting cities and explains these effects.
Money is returned as decimal text in USD; dates use inclusive start and exclusive
end. Limits are capped at 50 and truncation is explicit.

## Local setup and verification

Run commands inside this folder. Use Node 24 or later for the TypeScript scripts.

1. Run `npm install`, `npm run typecheck` and `npm test` for Workers-runtime
   auth and MCP contract tests.
2. Set `TEST_DATABASE_ADMIN_URL` to a disposable local Postgres instance with
   permission to create databases, then run `npm run test:db`. The suite creates
   a random database, applies real migrations, checks reports and constraints,
   and drops only that database. It never uses a mock SQL implementation.
   With the same environment set, run `npm test` again to also exercise actual
   authenticated MCP reports through the Workers runtime to another owned test
   database. Without this environment those two integration tests are skipped.
3. Run `npm run db:migrate:local` to create local D1 auth tables.

The migration runner applies numbered files in order, takes an advisory lock,
records SHA-256 checksums and refuses edits to applied files. Each migration is
transactional. Use a new numbered file for the next change.

Verified on December 7, 2026: `npm run typecheck` passed; `npm test` with the
test database environment passed all 50 Workers-runtime tests (including real
Postgres MCP calls); `npm run test:db` passed all seven SQL integration tests
against a temporary local PostgreSQL 16 instance. January's independent revenue
check is `(2+3+4)*38 + 6*28 + 9*10 = 600 USD`, with average order value 200 USD.
These results do not establish deployment or Claude/ChatGPT client readiness.

## Account setup still required

The all-zero D1 ID in `wrangler.jsonc` is a placeholder. The public auth URL
currently uses localhost. Earlier steps' database IDs and secrets are not reused.

1. Create Neon branch `step-05` and a dev branch from it in your bootcamp account.
   Keep branch credentials in ignored files or environment variables.
2. Point `DATABASE_URL` at the dev branch's owner URL and run `npm run db:migrate`.
   Repeat on `step-05` before publishing. The runner reads the process environment,
   not `.dev.vars`; use your secret manager or terminal environment for CLI runs.
3. Set `.dev.vars`'s `DATABASE_URL` to the dev connection string. Its auth secret
   was generated locally for this step. Sign in locally, get your company ID
   from the organization record in local auth D1, and run
   `npm run db:seed -- <company-id>` with the owner connection environment.
   Seeding refuses companies that already have sales data. Company IDs belong
   only in this admin script, never in MCP tool inputs.
4. Before creating remote D1, run `npx wrangler d1 list`. If the free account
   already has 10 databases, follow `../docs/costs-and-cleanup.md` first.
   Create `learn-mcp-step-05-auth`, replace the placeholder ID with its ID,
   and run `npm run db:migrate:remote`. Sign-in data remains separate from Neon.
5. Before an authorized deployment, set `BETTER_AUTH_URL` to this Worker's real
   public URL. Store fresh `BETTER_AUTH_SECRET` and this branch's runtime
   `DATABASE_URL` with `wrangler secret put`. Prefer a dedicated read-only
   Postgres role with SELECT on these public tables and staging.flat_sales;
   migration/seed scripts use the separate owner connection. Step 6 adds RLS.

No deployment or client verification has been performed. After deployment,
sign in to this step, seed the matching company in Neon, then test with Inspector,
Claude and ChatGPT. Try: "Explain our sales schema", "Revenue by month in 2025",
"Our top products", "Our best customers", and "Compare sales by city against
the spreadsheet; why does one customer have two cities?" Save actual screenshots
and replace the pending live URL after verification.

## Learner reflection (complete in your own words)

What I learned:
What was hard and how I got past it:
What I will learn next on my own:
