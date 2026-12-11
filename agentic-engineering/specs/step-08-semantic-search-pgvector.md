# Spec: Step 08: Search by meaning with pgvector

**Status:** being built on 2026-12-10. The learner said "go and implement step 8 now", so the build goes ahead without waiting for a separate review of this spec. Review it with the code.

## Problem statement

Stockroom's customers ask questions that their tables can't answer: discount rules, return policies, whether the catalog has anything for cold storage. The server must answer from each company's own documents, cite the document and line, and say plainly when nothing in the documents fits.

## Functional requirements

1. Copy step 7 into `step-08-semantic-search-pgvector/` as `learn-mcp-step-08`, with its own D1, KV, Neon branch `step-08`, two Hyperdrive configs and connector role `stockroom_step08_connector` (AGENTS.md "Copying a step").
2. Migration `010_policy_search.sql`: enable `vector`, create `policy_documents` and `policy_passages` (`org_id` in every key, `embedding vector(1024)`), and add `description`, `description_embedding vector(1024)` and `description_embedding_model` to `products`. Forced RLS with `USING` and `WITH CHECK`, as in step 6. HNSW indexes with cosine ops.
3. `embed()` helper: `@cf/baai/bge-m3` through the `AI` binding. It fails loudly unless every vector has 1,024 finite numbers. A deterministic test embedder (`EMBEDDER=test`) for unit tests and CI.
4. Sales policies for two companies (discounts, returns, credit terms, as numbered rules; Harbor allows 10% discount, Peak allows 15%). `npm run embed` splits them into one passage per rule, embeds them and loads them, plus the product descriptions, for a company ID given on the command line.
5. Tools: `search_sales_policy` (read-only, cites or abstains), `find_products` (read-only, by meaning, abstains), `add_policy_document` (admin only; replaces the previous version in one transaction).
6. `evals/retrieval.json`: 12 questions, 6 per company (5 answerable, 1 off-topic). `npm run eval:retrieval` reports found-in-top-three and correct abstentions, and fails if either drops below `evals/baseline.json`. CI runs it with the test embedder.

## Inputs and outputs

| Tool | Input | Output (structuredContent) |
| --- | --- | --- |
| `search_sales_policy` | `{ question: string 3..500 }` | `{ abstained, threshold, model, passages: [{ documentId, title, line, content, similarity }], message }` |
| `find_products` | `{ description: string 3..300 }` | `{ abstained, threshold, model, products: [{ productId, name, category, description, catalogPrice, currency, similarity }], message }` |
| `add_policy_document` | `{ documentId: slug, title: 1..200, text: 1..20000 }` | `{ documentId, title, passages, replaced }` |

Each tool also returns a short text block that names the citations.

## Constraints

TypeScript strict, Zod 4 with `z.object`, MCP SDK v2 through `createMcpHandler`, `compatibility_date` set to the UTC day of the copy, no `nodejs_compat`. Nothing is kept in Worker memory between requests. Bindings: `AUTH_DB`, `SETTINGS`, `HYPERDRIVE_SHARED`, `HYPERDRIVE_ENTERPRISE`, `AI`. Vitest uses `remoteBindings: false`.

## Tenant isolation and security

- The company comes only from the verified token, through `forTenant`. No tool takes a company or user.
- Passages, documents and product embeddings are under forced RLS. Every query also filters on `org_id`.
- A search also filters on the embedding model, so vectors from different models are never compared.
- The connector gets SELECT on the new tables, and only the inserts and deletes it needs. Embeddings for products are written by the owner (the embed script), not the Worker.
- Secrets: `WORKERS_AI_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` for the local embed and eval scripts, kept in a git-ignored file. The Worker uses the `AI` binding and holds no token.

## Edge cases

- The AI call fails or returns the wrong length: a recoverable "search unavailable" error, logged by code only.
- No passages, or all below the threshold: `abstained: true`.
- A document with no numbered rules, more than 100 rules, a rule over 1,000 characters, or text over 20,000 characters: a clear error before anything is embedded.
- A member calls `add_policy_document`: 403-style error.

## Acceptance criteria

- `npm run typecheck`, `npm test` (plus the Postgres suite with `TEST_DATABASE_ADMIN_URL` and pgvector), and `npm run eval:retrieval` all pass.
- A cross-tenant test: company A searching B's exact rule text never gets B's passage, and an enterprise company with no documents abstains.
- CI workflow `.github/workflows/step-08.yml` runs the typecheck, the tests with a pgvector service, and the eval.
- Deployed `/mcp` works in Claude and ChatGPT, with screenshots of a cited answer and an abstention. NOTES.md records the metrics and the threshold.

## Files

Create `step-08-semantic-search-pgvector/**` (but never edit its README.md) and `.github/workflows/step-08.yml`. Don't touch bootcamp-owned files.

## Things that need the learner

Approval for: `npm install`, local `brew install pgvector`, D1 and KV creation, the Neon branch, Hyperdrive, a Workers AI API token (created in the dashboard by the learner), migrations on Neon, deploying, the client tests and screenshots, the reflection and the defence video.

## Decisions

- Thresholds belong to a model: the test embedder and bge-m3 each have their own threshold.
- The eval ranks in memory with the same splitter, embedder and threshold as the server. A DB test checks that the SQL search returns the same top three, so the eval measures the real search's ranking without needing Postgres on the learner's machine.
- Three sample products are added (two cold-chain items and stretch wrap), so that a search by meaning has something to find. They have no orders, so the reports don't change.
