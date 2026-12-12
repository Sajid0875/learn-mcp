import { restEmbedder, testEmbedder, type Embedder } from '../src/embedding.ts';

// --embedder test: offline and deterministic (CI). --embedder bge-m3 (the
// default for npm run embed): the real model through the Workers AI REST API,
// with WORKERS_AI_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from this step's
// git-ignored .env.workers-ai file. Never CLOUDFLARE_API_TOKEN: Wrangler would
// use that for deploys too.
export function embedderFromArgs(args: string[], fallback: 'test' | 'bge-m3'): Embedder {
  const i = args.indexOf('--embedder');
  const choice = i >= 0 ? args[i + 1] : fallback;
  if (choice === 'test') return testEmbedder();
  if (choice !== 'bge-m3') throw new Error('--embedder must be "test" or "bge-m3".');
  const token = process.env.WORKERS_AI_API_TOKEN, account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error("Put WORKERS_AI_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in this step's git-ignored .env.workers-ai file (see .env.workers-ai.example).");
  return restEmbedder(account, token);
}
