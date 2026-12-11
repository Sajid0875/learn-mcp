import { tenantTransaction } from '../src/database.ts';
import { documentsFromFiles, embedDocuments, productTexts, storeDocuments, storeProductEmbeddings } from '../src/policies.ts';
import { embedderFromArgs } from './embedder-cli.ts';
import { readPolicySet } from './policy-files.ts';

// npm run embed -- <your-company-id> <harbor|peak> [--tier shared|enterprise] [--embedder test]
//
// Splits policies/<set>/*.md into one passage per rule, embeds them with
// bge-m3 and stores them for that company, replacing same-named documents.
// Also embeds the company's product descriptions (for find_products).
// Runs on your machine with the migration owner's URL for the company's tier
// (DATABASE_URL_SHARED or DATABASE_URL_ENTERPRISE, from the git-ignored
// .env.neon-owner file). Company IDs come from the command line, never from an
// MCP tool.
const args = process.argv.slice(2);
const [orgId, set] = args;
const tierAt = args.indexOf('--tier');
const tier = tierAt >= 0 ? args[tierAt + 1] : 'shared';
if (!orgId || !set || orgId.startsWith('--') || (tier !== 'shared' && tier !== 'enterprise')) {
  throw new Error('Usage: npm run embed -- <your-company-id> <harbor|peak> [--tier shared|enterprise]');
}
// The URL is chosen by tier only, so a company's documents can't land in the
// other tier's database by accident.
const url = tier === 'enterprise' ? process.env.DATABASE_URL_ENTERPRISE : process.env.DATABASE_URL_SHARED;
if (!url) throw new Error(`Set DATABASE_URL_${tier.toUpperCase()} (the owner URL for the ${tier} database) in this step's git-ignored .env.neon-owner file.`);

const embedder = embedderFromArgs(args, 'bge-m3');
const documents = documentsFromFiles(await readPolicySet(set));
try {
  // 1. Read the company's products. A company that was seeded into this tier
  //    has them; none means the wrong --tier or no seed yet, so stop here.
  const products = await tenantTransaction(url, orgId, client => productTexts(client, orgId));
  if (products.length === 0) {
    console.error(`No products for this company in the ${tier} database. Seed it first (npm run db:seed), or pass the right --tier. Nothing was written.`);
    process.exit(1);
  }
  // 2. Embed outside any transaction: a network call should never hold one open.
  const embedded = await embedDocuments(embedder, documents);
  const vectors = await embedder.embed(products.map(p => p.text));
  // 3. Write everything in one transaction, with the company set, so forced
  //    RLS checks every row and a failure leaves nothing half-written.
  const loaded = await tenantTransaction(url, orgId, async client => {
    const result = await storeDocuments(client, orgId, embedder.model, embedded);
    await storeProductEmbeddings(client, orgId, embedder.model, products, vectors);
    return result;
  }, false);
  console.log(`Loaded ${loaded.documents} documents (${loaded.passages} passages) and ${products.length} product descriptions into the ${tier} database with ${embedder.model}.`);
} catch (error) {
  // Never print the error itself: it can contain the connection string or SQL data.
  const code = (error as { code?: unknown })?.code;
  console.error(`Embedding failed (${typeof code === 'string' ? code : error instanceof Error ? error.name : 'unknown'}). Check the company ID, the tier and the token; details withheld.`);
  process.exitCode = 1;
}
