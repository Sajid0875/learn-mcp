import type { Client } from "pg";
import { z } from "zod";
// ".ts" on value imports: the Node scripts (npm run embed, eval:retrieval)
// import this file directly under Node's type stripping, which needs it.
import { cosineSimilarity, toPgVector, type Embedder } from "./embedding.ts";
import type { TenantContext } from "./tenant";

// ---- Splitting a document into passages --------------------------------------
// One passage per rule: a rule is a numbered line ("3. Discounts above..."),
// stored with its line number in the document so every answer can cite exactly
// where it came from. The first "# " line is the title. Other lines (blank
// lines, notes) are not passages; the count is returned so nothing is lost
// silently.

export const LIMITS = { textChars: 20_000, rules: 100, ruleChars: 1_000 } as const;

export type Passage = { line: number; content: string };
export type SplitDocument = { title?: string; passages: Passage[]; ignoredLines: number };

export class PolicyError extends Error {
  constructor(message: string) { super(message); this.name = "PolicyError"; }
}

export function splitRules(text: string): SplitDocument {
  const passages: Passage[] = [];
  let title: string | undefined;
  let ignoredLines = 0;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    const heading = /^#\s+(.+)$/.exec(line);
    const rule = /^\d{1,3}[.)]\s+(.+)$/.exec(line);
    if (heading && title === undefined) title = heading[1]!.trim();
    else if (rule) passages.push({ line: index + 1, content: rule[1]!.trim() });
    else if (line) ignoredLines++;
  });
  return { ...(title ? { title } : {}), passages, ignoredLines };
}

/** Checks a document before anything is embedded or stored. */
export function checkDocument(text: string): SplitDocument {
  if (text.length > LIMITS.textChars) throw new PolicyError(`The document is longer than ${LIMITS.textChars} characters. Split it into smaller documents (for example one per topic) and add each one.`);
  const split = splitRules(text);
  if (split.passages.length === 0) throw new PolicyError('No numbered rules found. Write each rule on its own line starting with a number, such as "1. New customers pay in advance."');
  if (split.passages.length > LIMITS.rules) throw new PolicyError(`The document has ${split.passages.length} rules; the limit is ${LIMITS.rules}. Split it into smaller documents.`);
  const long = split.passages.find(p => p.content.length > LIMITS.ruleChars);
  if (long) throw new PolicyError(`The rule on line ${long.line} is longer than ${LIMITS.ruleChars} characters. Shorten it or split it into two rules.`);
  return split;
}

// ---- Tool schemas -------------------------------------------------------------

export const searchInput = z.object({
  question: z.string().trim().min(3).max(500)
    .describe("The user's question in their own words, for example \"Can I give a new customer 15% off?\""),
}).strict();

const similarity = z.number().min(-1).max(1);
export const passageRow = z.object({
  documentId: z.string(), title: z.string(), line: z.number().int().positive(), content: z.string(), similarity,
});
export const searchOutput = z.object({
  abstained: z.boolean(),
  passages: z.array(passageRow),
  bestSimilarity: similarity.optional(),
  threshold: z.number(),
  model: z.string(),
  message: z.string(),
});
export type SearchResult = z.infer<typeof searchOutput>;

export const productSearchInput = z.object({
  description: z.string().trim().min(3).max(300)
    .describe("What the user needs, in their own words, for example \"something for keeping vaccines cold\"."),
}).strict();
const productRow = z.object({
  productId: z.number().int().positive(), name: z.string(), category: z.string(), description: z.string(),
  catalogPrice: z.string(), currency: z.literal("USD"), similarity,
});
export const productSearchOutput = z.object({
  abstained: z.boolean(),
  products: z.array(productRow),
  bestSimilarity: similarity.optional(),
  threshold: z.number(),
  model: z.string(),
  message: z.string(),
});

export const addDocumentInput = z.object({
  documentId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
    .describe('A short lowercase name such as "returns" or "credit-terms". Using an existing name replaces that document.'),
  title: z.string().trim().min(1).max(200).describe("The document's title, for example \"Returns policy\"."),
  text: z.string().min(1).max(LIMITS.textChars)
    .describe(`The document, one numbered rule per line ("1. ...", "2. ..."). Each numbered line becomes one searchable passage. Limits: ${LIMITS.textChars} characters, ${LIMITS.rules} rules, ${LIMITS.ruleChars} characters per rule.`),
}).strict();
export const addDocumentOutput = z.object({
  documentId: z.string(), title: z.string(), passages: z.number().int(), ignoredLines: z.number().int(),
  replaced: z.boolean(), model: z.string(),
});

// ---- Ranking: one rule for the database and the eval -----------------------------
// Keep up to three passages at or above the threshold, closest first. Below
// it, the search abstains rather than offer the closest wrong rule.

export const TOP_K = 3;

export function decide<T extends { similarity: number }>(ranked: T[], threshold: number) {
  const kept = ranked.filter(r => r.similarity >= threshold).slice(0, TOP_K);
  return { kept, abstained: kept.length === 0, bestSimilarity: ranked[0]?.similarity };
}

/** The same ranking in memory, used by the retrieval eval (no database needed). */
export function rankInMemory<T extends { embedding: number[] }>(items: T[], question: number[], threshold: number) {
  const ranked = items.map(item => ({ item, similarity: cosineSimilarity(item.embedding, question) }))
    .sort((a, b) => b.similarity - a.similarity).slice(0, TOP_K);
  return decide(ranked, threshold);
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const policyAbstain = "No passage in your company's policies is close enough to this question. Tell the user the company's policies don't cover it and suggest they ask their manager. Do not answer from general knowledge.";
const policyCite = "Answer only from these passages, and cite the document and line for every rule you use (for example \"discounts, line 3\"). If they don't settle the question, say so.";

// ---- Search (runs inside forTenant: the company is set, RLS applies) --------------

// An HNSW index holds every company's vectors. If the planner uses it, it
// finds the nearest vectors first and RLS and the org_id filter remove other
// companies' rows afterwards, so a busy neighbour could leave a company with
// fewer than three rows (a false abstention). Iterative scans (pgvector 0.8+)
// keep reading the index until enough of this company's rows are found.
// SET LOCAL ends with the transaction. At today's sizes the planner reads the
// company's rows by its key instead (NOTES.md, EXPLAIN), so this is for later.
async function iterativeIndexScan(client: Client) {
  await client.query("SET LOCAL hnsw.iterative_scan = strict_order");
}

export async function searchPolicies(client: Client, ctx: TenantContext, embedder: Embedder, question: number[]): Promise<SearchResult> {
  await iterativeIndexScan(client);
  // The explicit org_id is a second guard; forced RLS already limits every row
  // to the company set for this transaction. The model filter stops a search
  // from comparing vectors made by different models.
  const { rows } = await client.query<{ documentId: string; title: string; line: number; content: string; similarity: number }>(
    `SELECT p.document_id AS "documentId", d.title, p.line, p.content,
            1 - (p.embedding <=> $2::vector) AS similarity
       FROM policy_passages p
       JOIN policy_documents d ON (d.org_id, d.document_id) = (p.org_id, p.document_id)
      WHERE p.org_id = $1 AND d.embedding_model = $3
      ORDER BY p.embedding <=> $2::vector
      LIMIT ${TOP_K}`,
    [ctx.orgId, toPgVector(question), embedder.model],
  );
  // Decide on the exact similarity (as the eval does), then round for display.
  const ranked = rows.map(r => ({ ...r, similarity: Number(r.similarity) }));
  const { kept, abstained, bestSimilarity } = decide(ranked, embedder.threshold);
  return searchOutput.parse({
    abstained, passages: kept.map(k => ({ ...k, similarity: round(k.similarity) })), threshold: embedder.threshold, model: embedder.model,
    ...(bestSimilarity === undefined ? {} : { bestSimilarity: round(bestSimilarity) }),
    message: abstained ? policyAbstain : policyCite,
  });
}

export async function searchProducts(client: Client, ctx: TenantContext, embedder: Embedder, query: number[]) {
  await iterativeIndexScan(client);
  const { rows } = await client.query<{ productId: number; name: string; category: string; description: string; catalogPrice: string; similarity: number }>(
    `SELECT p.product_id AS "productId", p.name, c.name AS category, p.description,
            p.catalog_price::text AS "catalogPrice",
            1 - (p.description_embedding <=> $2::vector) AS similarity
       FROM products p
       JOIN categories c ON (c.org_id, c.category_id) = (p.org_id, p.category_id)
      WHERE p.org_id = $1 AND p.description_embedding_model = $3
      ORDER BY p.description_embedding <=> $2::vector
      LIMIT ${TOP_K}`,
    [ctx.orgId, toPgVector(query), embedder.model],
  );
  const ranked = rows.map(r => ({ ...r, currency: "USD" as const, similarity: Number(r.similarity) }));
  const { kept, abstained, bestSimilarity } = decide(ranked, embedder.threshold);
  return productSearchOutput.parse({
    abstained, products: kept.map(k => ({ ...k, similarity: round(k.similarity) })), threshold: embedder.threshold, model: embedder.model,
    ...(bestSimilarity === undefined ? {} : { bestSimilarity: round(bestSimilarity) }),
    message: abstained
      ? "No product in your company's catalog is close enough to this description. Tell the user the catalog has nothing that matches; don't suggest products from general knowledge."
      : "Cite the productId and name of each product you suggest, and say why it matches from its description. Use the productId values for create_order.",
  });
}

// ---- Replacing a document (inside forTenant, read-write) ----------------------------

export type EmbeddedPassage = Passage & { embedding: number[] };

/**
 * Stores a document and its passages for the company set on this transaction,
 * replacing the previous version: the passages are deleted and re-inserted in
 * the same transaction, so a search sees either the old document or the new
 * one, never a mix.
 */
export async function replaceDocument(client: Client, ctx: Pick<TenantContext, "orgId">, documentId: string, title: string, model: string, passages: EmbeddedPassage[]) {
  // xmax is 0 for a freshly inserted row and non-zero for an updated one, so
  // it tells us whether this replaced an earlier version.
  const { rows: [doc] } = await client.query<{ replaced: boolean }>(
    `INSERT INTO policy_documents (org_id, document_id, title, embedding_model)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id, document_id) DO UPDATE
       SET title = EXCLUDED.title, embedding_model = EXCLUDED.embedding_model, updated_at = now()
     RETURNING (xmax <> 0) AS replaced`,
    [ctx.orgId, documentId, title, model],
  );
  await client.query("DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2", [ctx.orgId, documentId]);
  await client.query(
    `INSERT INTO policy_passages (org_id, document_id, line, content, embedding)
     SELECT $1, $2, p.line, p.content, p.embedding::vector
       FROM unnest($3::integer[], $4::text[], $5::text[]) AS p(line, content, embedding)`,
    [ctx.orgId, documentId, passages.map(p => p.line), passages.map(p => p.content), passages.map(p => toPgVector(p.embedding))],
  );
  return { replaced: doc?.replaced === true };
}

export async function embedPassages(embedder: Embedder, passages: Passage[]): Promise<EmbeddedPassage[]> {
  const vectors = await embedder.embed(passages.map(p => p.content));
  return passages.map((p, i) => ({ ...p, embedding: vectors[i]! }));
}

// ---- Owner-side product embeddings (CLI and tests only) ------------------------
// The Worker's connector has no UPDATE on products, by design. Reading,
// embedding and writing are separate so the CLI can embed (a network call)
// outside any database transaction.

export type ProductText = { productId: number; text: string };

export async function productTexts(client: Client, orgId: string): Promise<ProductText[]> {
  const { rows } = await client.query<{ productId: number; name: string; description: string }>(
    `SELECT product_id AS "productId", name, description FROM products
      WHERE org_id = $1 AND description IS NOT NULL ORDER BY product_id`, [orgId]);
  // Embed the name with the description: users search by either.
  return rows.map(r => ({ productId: r.productId, text: `${r.name}. ${r.description}` }));
}

export async function storeProductEmbeddings(client: Client, orgId: string, model: string, products: ProductText[], vectors: number[][]) {
  await client.query(
    `UPDATE products SET description_embedding = v.embedding::vector, description_embedding_model = $2
       FROM unnest($3::integer[], $4::text[]) AS v(product_id, embedding)
      WHERE products.org_id = $1 AND products.product_id = v.product_id`,
    [orgId, model, products.map(p => p.productId), vectors.map(toPgVector)],
  );
}

/** Tests only: read, embed and store in one go (the test embedder is offline). */
export async function embedProductDescriptions(client: Client, orgId: string, embedder: Embedder): Promise<number> {
  const products = await productTexts(client, orgId);
  if (products.length === 0) return 0;
  await storeProductEmbeddings(client, orgId, embedder.model, products, await embedder.embed(products.map(p => p.text)));
  return products.length;
}

// ---- Policy sets from files (npm run embed, the eval and the tests) ---------------

export type PolicyDocument = { documentId: string; title: string; passages: Passage[] };

/** { "discounts.md": "# Harbor discount policy\n\n1. ..." } -> documents. */
export function documentsFromFiles(files: Record<string, string>): PolicyDocument[] {
  return Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([file, text]) => {
    const documentId = file.replace(/\.md$/, "");
    const split = checkDocument(text);
    return { documentId, title: split.title ?? documentId, passages: split.passages };
  });
}

export type EmbeddedDocument = { documentId: string; title: string; passages: EmbeddedPassage[] };

export async function embedDocuments(embedder: Embedder, documents: PolicyDocument[]): Promise<EmbeddedDocument[]> {
  const out: EmbeddedDocument[] = [];
  for (const doc of documents) out.push({ ...doc, passages: await embedPassages(embedder, doc.passages) });
  return out;
}

/** Owner-side: stores embedded documents for one company (replacing same-named documents). */
export async function storeDocuments(client: Client, orgId: string, model: string, documents: EmbeddedDocument[]) {
  for (const doc of documents) await replaceDocument(client, { orgId }, doc.documentId, doc.title, model, doc.passages);
  return { documents: documents.length, passages: documents.reduce((n, d) => n + d.passages.length, 0) };
}

/** Tests only: embed and store in one go (the test embedder is offline). */
export async function loadPolicySet(client: Client, orgId: string, embedder: Embedder, documents: PolicyDocument[]) {
  return storeDocuments(client, orgId, embedder.model, await embedDocuments(embedder, documents));
}
