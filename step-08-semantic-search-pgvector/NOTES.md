Live /mcp URL: https://learn-mcp-step-08.sajid0875-mcp.workers.dev/mcp

# Step 8 notes

## What was built (December 10, 2026)

- Copied from step 7 as `learn-mcp-step-08`, with its own D1 `learn-mcp-step-08-auth`
  (`f042375b…3114`, auth migrations 0001–0003 applied remotely) and KV
  `learn-mcp-step-08-settings` (`713754c6…11cd5`). The Neon branch `step-08`,
  the two Hyperdrive configs and the deploy are still to do (see "Still to do").
- New connector role `stockroom_step08_connector` (migration 009). Migrations
  001–008 are byte-for-byte step 7's, so a branch copied from `step-07` keeps
  its checksums.
- Migration 010: pgvector, `policy_documents` and `policy_passages` (the company
  in every key, `embedding vector(1024)`), and `description`,
  `description_embedding` and `description_embedding_model` on `products`.
  Forced RLS with `USING` and `WITH CHECK`, as in step 6, and HNSW indexes.
  Three sample products were added (Vaccine cooler box, Freezer gel packs,
  Stretch wrap roll), so a search by meaning has something to find. Like
  migrations 001–004, it writes only the two demo companies, each under its own
  tenant setting (RLS is never lifted). Real companies get the rows through
  `npm run db:seed`. The new products have no orders, so the reports are
  unchanged.
- Tools:
  - `search_sales_policy` (read-only): up to three passages with document,
    line and similarity, or `abstained: true`.
  - `find_products` (read-only): products by meaning, from their descriptions.
  - `add_policy_document` (admin only): one passage per numbered rule,
    replacing the old version in one transaction.
- Every vector records the model that made it, and a search compares only
  vectors from the model it embedded the question with. A test proves that a
  perfect match stored under another model's name is never returned.
- Sales policies for two companies in `policies/`: Harbor allows a 10%
  new-customer discount, Peak allows 15%. `npm run embed -- <company-id> <harbor|peak>`
  loads them, and embeds that company's product descriptions too.

## Retrieval measurement

The question set is `evals/retrieval.json`: 12 questions, 6 per company, one
of which each company's policies don't answer. `npm run eval:retrieval` scores
it with the same splitter, embedder, top three and threshold as the server,
and fails if a number drops below `evals/baseline.json`. CI
(`.github/workflows/step-08.yml`) runs it with the test embedder, together with
the typecheck and all tests against a throwaway Postgres with pgvector.

| Model | Threshold | Found in top 3 | Correct abstentions | False abstentions |
| --- | --- | --- | --- | --- |
| test embedder (`test-hash-v1`, CI) | 0.15 | 8/10 | 2/2 | 2 |
| bge-m3 (`@cf/baai/bge-m3`, production) | 0.47 | 9/10 | 2/2 | 0 |

The test embedder is a bag of words, so it misses the two questions asked in
words the policy doesn't use ("opened the box and wants to send it back",
"who pays the postage"). It guards our code, not the model.

### Choosing the bge-m3 threshold (December 11, 2026)

`npm run eval:retrieval -- --embedder bge-m3 --sweep`, through the Workers AI
REST API with a token limited to Workers AI on this account:

- The two off-topic questions scored at most **0.429** (printer 0.429, weather
  0.344). The weakest answerable question scored **0.512** (harbor-4, the
  vaccine-cooler discount). Every other answerable question scored 0.63 or more.
- Every threshold from 0.45 to 0.50 gives the same result: 9/10 found in the
  top three, 2/2 correct abstentions, 0 false abstentions. At 0.55 (the old
  placeholder) harbor-4 starts to abstain; at 0.40 or below the printer
  question gets an answer.
- **Chosen: 0.47**, the middle of the 0.429–0.512 gap, so there is about 0.04
  of room on each side. The gap is narrow, so re-run the sweep whenever the
  policies, the splitter or the question set change.
- The one miss is a model miss, not a wrong label. For harbor-2 ("opened the
  box and wants to send it back"), bge-m3 ranked the return-shipping, food-seal
  and unopened-items rules above "Opened items can be returned within 14 days
  only if they are faulty". Its scores still pass the threshold, so the model
  gets three related passages and must say they don't settle the question.
- `evals/baseline.json` now records bge-m3 at 9 found and 2 abstentions, so a
  later change that drops either number fails
  `npm run eval:retrieval -- --embedder bge-m3`. CI runs only the test
  embedder, because it has no Workers AI token (by choice: no secret in CI).

## Tests (December 10, 2026)

- `npm run typecheck`: passed.
- `npm test` with no database: 68 passed, 18 skipped (the Postgres suites,
  with a warning).
- `npm test` with `TEST_DATABASE_ADMIN_URL` pointing at a throwaway Docker
  `pgvector/pgvector:pg16` (pgvector 1.0.0): 87/87 passed (after the review
  fixes below). New pgvector suite
  (`test/tenancy/policy-search.test.ts`):
  - the same question gets Harbor's 10% rule for company A and Peak's 15%
    rule for company B, each cited `discounts, line 3`;
  - company A searching every one of B's rules word for word never gets one of
    B's passages, and the reverse;
  - the enterprise company (own database, no documents) abstains;
  - an off-topic question abstains;
  - the connector with no WHERE sees only its own company's 15 passages, and 0
    with no company set; a cross-company insert fails with 42501;
  - the SQL search ranks exactly as the eval's in-memory ranking (ties may swap);
  - `find_products` finds the vaccine cooler in both tiers, and abstains for a laptop;
  - a product only B sells is never returned to A or E, even described in its
    own words, and the connector sees only A's product embeddings;
  - the connector may run pgvector's `cosine_distance` (the grant loop works);
  - an admin's replacement removes the old version and leaves B's document alone.

## Indexes, EXPLAIN and cost

Measured on the local pgvector container (scratch script, not committed):

- With 15 passages, the search reads the company's rows through the primary
  key (`Bitmap Index Scan on policy_passages_pkey`, `org_id = …`) and sorts
  them exactly: 0.17 ms.
- With 20,015 passages (20 companies × 1,000, plus 15), the plan is the same:
  the company filter leaves 15 rows, so a scan plus sort is fastest and exact
  (0.25 ms). The HNSW index is only used for a search with no company filter
  (`Index Scan using policy_passages_embedding_hnsw`).
- So HNSW starts to matter when one company has many thousands of passages
  (roughly 10,000 or more), not when the whole table does. The index stays in
  the migration for that day. Re-check with `EXPLAIN` then, and look at
  pgvector's iterative index scans for filtered searches.
- Storage: about 4.1 KB per vector (1,024 × 4 bytes) plus about 3.7 KB of HNSW
  index per passage, so about 8 MB per 1,000 passages.
- Workers AI: bge-m3 costs 1,075 neurons per million input tokens. A rule is
  about 25 tokens, so 1,000 passages are about 25,000 tokens, or 27 neurons. The
  free allowance is 10,000 neurons a day; beyond it, $0.011 per 1,000 neurons
  (about $0.0003 per 1,000 passages). A question is about 15 tokens.

## Search by words (hybrid)

`evals/product-codes.json` has three product-code questions (the demo
catalog's codes are product IDs). `npm run compare:products -- <company-id>`
runs them with Postgres full-text search (words) and with pgvector (meaning).
Locally, with the test embedder: words 1/3, meaning 0/3. Words got only
"cold-chain" right, and only because the word "cold" appears in a description.
Neither search can rank its way to an ID, because an ID is an exact lookup.
Decision: no hybrid search in `find_products`. Questions about a code go to
`list_products`, which returns exact IDs, and `find_products`' description says
so. bge-m3 run on Neon: not yet.

## Neon and Hyperdrive (December 10, 2026)

- Neon branch `step-08` from `step-07` (auto-delete never). Shared tier:
  `neondb`; enterprise tier: `stockroom_enterprise`, on the same branch (the
  same "silo lite" trade-off as step 7).
- The owner URL was written from the clipboard into the git-ignored
  `.env.neon-owner` by a script that never printed it; the clipboard was then
  cleared. `npm run db:migrate:all`: 001–010 on both databases (009 and 010 new).
- Neon's pgvector is 0.8.7, so `hnsw.iterative_scan` works. Each database has
  6 demo products with descriptions.
- `stockroom_step08_connector` password generated and set once (roles are
  branch-wide), never shown. With no company set, the connector sees 0 orders
  and 0 passages in both databases.
- Hyperdrive, both `--caching-disabled`, connector user, direct host:
  - `learn-mcp-step-08-shared` → `neondb`: `c7c67214b97246e3b63e1ba75e8b0e4c`
  - `learn-mcp-step-08-enterprise` → `stockroom_enterprise`: `645bb6b54d204f3483a787a786954abf`
  `npm run hyperdrive:check` passes for both.

## Deployment (December 11, 2026)

- Deployed `learn-mcp-step-08`, version `54abbaab-f64d-428c-b99f-17fcf9b79b0f`, with
  bindings for its own D1, KV, both Hyperdrive configs and Workers AI (`AI`).
  A fresh `BETTER_AUTH_SECRET` was passed once with `--secrets-file` from a
  temporary file that was deleted straight away; `wrangler secret list` shows
  it as `secret_text`.
- Live checks: `POST /mcp` with no token returns 401 with `resource_metadata`.
  The protected-resource metadata names `/mcp` and the `/api/auth` issuer, the
  authorization-server metadata is served at the issuer's path (with CIMD
  support), and `/sign-in` returns 200. Step 7 is still live (401).
- First company (shared tier): "Sajjid-traders's company"
  (`rWvmjFYXP1W5qXqwiQa7UrTma5fbMUCf`), signed up through Claude's connector.
  The tier registry says `shared`. Seeded with `npm run db:seed`, then
  `npm run embed -- <id> harbor` loaded 3 documents (15 passages) and 6
  product descriptions with bge-m3. Counted with an explicit company filter:
  3 customers, 6 products (all 6 with a bge-m3 embedding), 36 orders and 3
  policy documents.
- Claude (connector `step8-stockroom`, signed in as Sajjid-traders): "can I give
  a 15% discount to a new customer?" called `search_sales_policy` and answered
  no, 10% at most, citing discounts line 3 (and credit-terms line 3 for
  prepayment). Saved as `claude.png`.
- Claude abstention: "how do I reset the office printer?" called
  `search_sales_policy`, and Claude said the company's policies don't cover it
  and gave no made-up steps. Saved as `claude-2.png` (the tool call is
  collapsed in the screenshot).
- ChatGPT (connector `stockroom-step8`, OAuth, same Sajjid-traders account):
  ChatGPT accepted the connector. The same discount question answered no, 10%
  at most, quoting the rule and citing "Harbor discount policy, document
  `discounts`, line 3". Saved as `chatgpt.png`. (A "Reset Office Printer"
  notification covers part of the prompt; the citation is fully visible.)
- ChatGPT abstention: "how do I reset the office printer?" returned 0 passages,
  best similarity **0.438** against the 0.470 threshold, `abstained: true`, and
  ChatGPT gave no made-up steps. Saved as `chatgpt-2.png`.
  The live score (0.438) is a little above the eval's 0.429 for the same idea,
  probably because the model reworded the query. The margin under the
  threshold is only 0.032, which backs the note above: re-run the sweep when
  anything changes.
- Not yet done: the second company (Peak).

## Review fixes (December 10, 2026)

Two read-only reviewers (tenant security, MCP quality) found no blockers. Fixed:

- Migration 010 no longer lifts forced RLS. It writes the demo rows only for
  the demo companies, under their own tenant setting, and revokes TRUNCATE from
  the owner too.
- The searches set `hnsw.iterative_scan = strict_order`, so if the planner ever
  uses the shared HNSW index, other companies' rows can't leave a company with
  fewer than three results.
- `npm run embed` picks the database by `--tier` only (a leftover `DATABASE_URL`
  can't redirect it), stops if the company has no products in that tier, embeds
  before opening a transaction, and writes everything in one transaction.
- The search tools' error tells the model not to answer from memory.
  `find_products` asks the model to cite the productId and name. The text limits
  are in the schema description. The bge-m3 threshold was marked provisional
  (since set to 0.47 from the sweep above).
- The test compares against `evals/baseline.json` instead of hard-coded numbers.
- The words-versus-meaning comparison above was added.
- Not done, by choice: pinning the CI actions by commit SHA. Elicitation
  confirmation for `add_policy_document` comes in step 16.

## Still to do

- Sign up two companies in a client, seed them, and run `npm run embed`
  (harbor for one, peak for the other).
- Claude and ChatGPT tests and screenshots (`claude.png`, `chatgpt.png`): a
  cited answer and an abstention.
- Practice questions, reflection and defence video (yours).

## Reflection (complete in your own words)

What I learned:
What was hard and how I got past it:
What I will learn next on my own:
