import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { tenantTransaction } from '../src/database.ts';
import { toPgVector } from '../src/embedding.ts';
import { embedderFromArgs } from './embedder-cli.ts';

// npm run compare:products -- <company-id> [--tier shared|enterprise] [--embedder test|bge-m3]
//
// Runs evals/product-codes.json both ways against the company's real products:
// search by words (Postgres full-text search over ID, name and description)
// and search by meaning (pgvector over the description embeddings). Read-only.
// The result decides whether find_products needs hybrid search (NOTES.md).
const args = process.argv.slice(2);
const orgId = args[0];
const tierAt = args.indexOf('--tier');
const tier = tierAt >= 0 ? args[tierAt + 1] : 'shared';
if (!orgId || orgId.startsWith('--')) throw new Error('Usage: npm run compare:products -- <company-id> [--tier shared|enterprise] [--embedder test|bge-m3]');
const url = tier === 'enterprise' ? process.env.DATABASE_URL_ENTERPRISE : process.env.DATABASE_URL_SHARED;
if (!url) throw new Error(`Set DATABASE_URL_${tier.toUpperCase()} in this step's git-ignored .env.neon-owner file.`);

const embedder = embedderFromArgs(args, 'test');
const file = JSON.parse(await readFile(new URL('../evals/product-codes.json', import.meta.url), 'utf8')) as { questions: { question: string; expect: number }[] };
const vectors = await embedder.embed(file.questions.map(q => q.question));

let words = 0, meaning = 0;
await tenantTransaction(url, orgId, async client => {
  for (const [i, q] of file.questions.entries()) {
    // 'simple' keeps numbers and words as they are (no English stemming), and
    // websearch_to_tsquery ORs nothing: every word must match, so we OR them.
    const byWords = await client.query<{ id: number }>(
      `SELECT product_id AS id FROM products
        WHERE org_id = $1 AND to_tsvector('simple', product_id || ' ' || name || ' ' || coalesce(description, ''))
              @@ to_tsquery('simple', $2)
        ORDER BY ts_rank(to_tsvector('simple', product_id || ' ' || name || ' ' || coalesce(description, '')), to_tsquery('simple', $2)) DESC
        LIMIT 1`,
      [orgId, (q.question.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(' | ')]);
    const byMeaning = await client.query<{ id: number }>(
      `SELECT product_id AS id FROM products
        WHERE org_id = $1 AND description_embedding_model = $3
        ORDER BY description_embedding <=> $2::vector LIMIT 1`,
      [orgId, toPgVector(vectors[i]!), embedder.model]);
    const w = byWords.rows[0]?.id, m = byMeaning.rows[0]?.id;
    if (w === q.expect) words++;
    if (m === q.expect) meaning++;
    console.log(`${q.question.padEnd(36)} expect #${q.expect}  words #${w ?? '-'}  meaning #${m ?? '-'}`);
  }
});
console.log(`Top-1 correct: words ${words}/${file.questions.length}, meaning ${meaning}/${file.questions.length} (${embedder.model}).`);
