import { z } from "zod";
import type { Embedder } from "./embedding.ts";
import { decide, documentsFromFiles, embedPassages, rankInMemory } from "./policies.ts";

// The retrieval question set, scored the way the server searches: one
// company's passages only (as RLS does), the same splitter, embedder, top
// three and threshold. Used by `npm run eval:retrieval` and by the tests.

const expectation = z.union([z.literal("abstain"), z.array(z.object({ document: z.string(), line: z.number().int().positive() })).min(1)]);
export const evalFile = z.object({
  questions: z.array(z.object({ id: z.string(), policySet: z.string(), question: z.string(), expect: expectation })).min(1),
});
export type EvalFile = z.infer<typeof evalFile>;

export type Ranked = { id: string; expect: z.infer<typeof expectation>; top: { document: string; line: number; similarity: number }[] };

/** Embeds every policy set and question once, and keeps the top three before any threshold. */
export async function rankQuestions(file: EvalFile, sets: Record<string, Record<string, string>>, embedder: Embedder): Promise<Ranked[]> {
  const passages: Record<string, { document: string; line: number; embedding: number[] }[]> = {};
  for (const [name, files] of Object.entries(sets)) {
    passages[name] = [];
    for (const doc of documentsFromFiles(files)) {
      for (const p of await embedPassages(embedder, doc.passages)) passages[name].push({ document: doc.documentId, line: p.line, embedding: p.embedding });
    }
  }
  const vectors = await embedder.embed(file.questions.map(q => q.question));
  return file.questions.map((q, i) => {
    const pool = passages[q.policySet];
    if (!pool) throw new Error(`Unknown policy set ${q.policySet} in ${q.id}`);
    const { kept } = rankInMemory(pool, vectors[i]!, -1); // -1: keep the top three, apply thresholds later
    return { id: q.id, expect: q.expect, top: kept.map(k => ({ document: k.item.document, line: k.item.line, similarity: k.similarity })) };
  });
}

export type Score = { threshold: number; answerable: number; foundInTop3: number; abstainQuestions: number; correctAbstentions: number; falseAbstentions: number; misses: string[] };

/** Scores the ranked questions at one threshold. */
export function score(ranked: Ranked[], threshold: number): Score {
  const s: Score = { threshold, answerable: 0, foundInTop3: 0, abstainQuestions: 0, correctAbstentions: 0, falseAbstentions: 0, misses: [] };
  for (const r of ranked) {
    const { kept, abstained } = decide(r.top, threshold);
    if (r.expect === "abstain") {
      s.abstainQuestions++;
      if (abstained) s.correctAbstentions++; else s.misses.push(`${r.id}: should abstain, best ${r.top[0]?.similarity.toFixed(3)}`);
      continue;
    }
    s.answerable++;
    const expected = r.expect;
    if (abstained) { s.falseAbstentions++; s.misses.push(`${r.id}: abstained, best ${r.top[0]?.similarity.toFixed(3)}`); continue; }
    if (kept.some(k => expected.some(e => e.document === k.document && e.line === k.line))) s.foundInTop3++;
    else s.misses.push(`${r.id}: got ${kept.map(k => `${k.document}:${k.line}`).join(", ")}`);
  }
  return s;
}
