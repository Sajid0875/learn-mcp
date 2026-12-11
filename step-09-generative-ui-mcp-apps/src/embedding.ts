// Embeddings: text in, a list of 1,024 numbers out, so texts with similar
// meaning get similar numbers. A question and the passages it is compared with
// must come from the SAME model: two models place meanings in different
// spaces, so their vectors can't be compared even when they have the same
// length. That is why every stored vector records its model's name, and every
// search filters on it.

export const DIMENSIONS = 1024;
export const BGE_M3 = "@cf/baai/bge-m3";
export const TEST_MODEL = "test-hash-v1";

export type Embedder = {
  /** Stored beside every vector, and matched by every search. */
  model: string;
  /**
   * The lowest cosine similarity a search accepts. A threshold belongs to a
   * model: similarities from different models sit in different ranges.
   * Chosen with `npm run eval:retrieval` (see NOTES.md).
   */
  threshold: number;
  embed(texts: string[]): Promise<number[][]>;
};

// A recoverable failure the tools turn into a clear message. `code` is safe to
// log; the underlying error is not (it can hold request details).
export class EmbeddingError extends Error {
  readonly code: "EMBEDDING_FAILED" | "EMBEDDING_DIMENSIONS";
  constructor(code: "EMBEDDING_FAILED" | "EMBEDDING_DIMENSIONS") {
    super(code);
    this.name = "EmbeddingError";
    this.code = code;
  }
}

/** Fails loudly unless there is one vector per text, each of 1,024 finite numbers. */
export function checkVectors(vectors: unknown, expected: number): number[][] {
  if (!Array.isArray(vectors) || vectors.length !== expected) throw new EmbeddingError("EMBEDDING_DIMENSIONS");
  for (const vector of vectors) {
    if (!Array.isArray(vector) || vector.length !== DIMENSIONS || !vector.every(n => typeof n === "number" && Number.isFinite(n))) {
      throw new EmbeddingError("EMBEDDING_DIMENSIONS");
    }
  }
  return vectors as number[][];
}

// Workers AI takes a list of texts per call. Small batches keep each request
// well inside the model's limits.
const BATCH = 32;
async function inBatches(texts: string[], run: (batch: string[]) => Promise<unknown>): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    out.push(...checkVectors(await run(batch), batch.length));
  }
  return out;
}

// bge-m3's similarities for unrelated text still sit well above zero, so its
// threshold is much higher than the test embedder's. Chosen from the sweep
// (`npm run eval:retrieval -- --embedder bge-m3 --sweep`, 2026-12-11): the
// off-topic questions scored at most 0.429 and the weakest answerable one
// 0.512, so 0.47 sits in the middle of that gap (NOTES.md). Re-run the sweep
// whenever the policies, the splitter or the question set change.
export const BGE_M3_THRESHOLD = 0.47;

/** bge-m3 through the Worker's AI binding (production). */
export function workersAiEmbedder(ai: Ai): Embedder {
  return {
    model: BGE_M3,
    threshold: BGE_M3_THRESHOLD,
    embed: texts => inBatches(texts, async batch => {
      let output: unknown;
      try { output = await ai.run(BGE_M3, { text: batch }); }
      catch { throw new EmbeddingError("EMBEDDING_FAILED"); }
      return (output as { data?: unknown } | null)?.data;
    }),
  };
}

/**
 * bge-m3 through the Workers AI REST API, for scripts that run on your own
 * machine (npm run embed, npm run eval:retrieval). The token comes from a
 * git-ignored file, named WORKERS_AI_API_TOKEN so Wrangler never mistakes it
 * for its own CLOUDFLARE_API_TOKEN.
 */
export function restEmbedder(accountId: string, token: string): Embedder {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${BGE_M3}`;
  return {
    model: BGE_M3,
    threshold: BGE_M3_THRESHOLD,
    embed: texts => inBatches(texts, async batch => {
      const response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ text: batch }),
      });
      if (!response.ok) throw new EmbeddingError("EMBEDDING_FAILED");
      const body = (await response.json()) as { result?: { data?: unknown } };
      return body.result?.data;
    }),
  };
}

// ---- The test embedder ------------------------------------------------------
// Deterministic and offline, so unit tests and CI need no network and no
// Cloudflare login. It is a "bag of words": each word (lower-cased, with a
// crude plural/-ing/-ed ending removed) is hashed into one of the 1,024 slots.
// Texts that share words point the same way. Unlike bge-m3 it knows nothing
// about meaning ("client" and "customer" don't match), so its scores are a
// floor for catching regressions in our code, not a measure of the model.

const STOP_WORDS = new Set(("a an and are as at be by can do does for from get has have how i if in is it its " +
  "may me my no not of on or our than that the their them they this to us was we what when where which who " +
  "will with you your").split(" "));

function stem(word: string): string {
  for (const ending of ["ing", "ed", "es", "s"]) {
    if (word.length > ending.length + 3 && word.endsWith(ending)) return word.slice(0, -ending.length);
  }
  return word;
}

// FNV-1a: a tiny, stable string hash.
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function testVector(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(w => !STOP_WORDS.has(w)).map(stem);
  for (const word of words) vector[hash(word) % DIMENSIONS] += 1;
  // A text with no words still needs a direction (a zero vector has none).
  if (words.length === 0) vector[0] = 1;
  const length = Math.hypot(...vector);
  return vector.map(n => n / length);
}

export const TEST_THRESHOLD = 0.15;

export function testEmbedder(): Embedder {
  return { model: TEST_MODEL, threshold: TEST_THRESHOLD, embed: async texts => checkVectors(texts.map(testVector), texts.length) };
}

/** The Worker's embedder: the test one only when EMBEDDER=test (tests, CI). */
export function embedderFor(env: { AI: Ai; EMBEDDER?: string }): Embedder {
  return env.EMBEDDER === "test" ? testEmbedder() : workersAiEmbedder(env.AI);
}

/** Cosine similarity, 1 minus pgvector's cosine distance (<=>). */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / Math.sqrt(na * nb);
}

/** pgvector's text form: [0.1,0.2,...]. Sent as a query parameter, cast with ::vector. */
export const toPgVector = (vector: number[]) => `[${vector.join(",")}]`;
