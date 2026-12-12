import { URL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { embedderFromArgs } from './embedder-cli.ts';
import { readPolicySet } from './policy-files.ts';
import { evalFile, rankQuestions, score, type Score } from '../src/retrieval-eval.ts';

// npm run eval:retrieval                       test embedder (offline; what CI runs)
// npm run eval:retrieval -- --embedder bge-m3  the real model (needs the Workers AI token file)
// add --sweep to see the scores across thresholds, for tuning
//
// Fails (exit 1) if found-in-top-three or correct abstentions drop below
// evals/baseline.json for this model.

const args = process.argv.slice(2);
const embedder = embedderFromArgs(args, 'test');
const file = evalFile.parse(JSON.parse(await readFile(new URL('../evals/retrieval.json', import.meta.url), 'utf8')));
const baselines = JSON.parse(await readFile(new URL('../evals/baseline.json', import.meta.url), 'utf8')) as Record<string, { foundInTop3: number; correctAbstentions: number } | undefined>;

const sets = Object.fromEntries(await Promise.all([...new Set(file.questions.map(q => q.policySet))].map(async name => [name, await readPolicySet(name)])));
const ranked = await rankQuestions(file, sets, embedder);

const line = (s: Score) => `threshold ${s.threshold.toFixed(2)}: found in top 3 ${s.foundInTop3}/${s.answerable}, correct abstentions ${s.correctAbstentions}/${s.abstainQuestions}, false abstentions ${s.falseAbstentions}`;

if (args.includes('--sweep')) {
  console.log(`Model ${embedder.model}. Best similarity per question:`);
  for (const r of ranked) console.log(`  ${r.id.padEnd(9)} ${r.expect === 'abstain' ? 'abstain ' : 'answer  '} best ${r.top[0]?.similarity.toFixed(3)}  top: ${r.top.map(t => `${t.document}:${t.line}`).join(', ')}`);
  for (let t = 0.1; t <= 0.851; t += 0.05) console.log('  ' + line(score(ranked, Math.round(t * 100) / 100)));
}

const result = score(ranked, embedder.threshold);
console.log(`Model ${embedder.model}, ${line(result)}`);
for (const miss of result.misses) console.log(`  miss: ${miss}`);

const baseline = baselines[embedder.model];
if (!baseline) {
  console.log(`No baseline for ${embedder.model} in evals/baseline.json yet: record these numbers there.`);
} else if (result.foundInTop3 < baseline.foundInTop3 || result.correctAbstentions < baseline.correctAbstentions) {
  console.error(`FAIL: below the baseline (found ${baseline.foundInTop3}, abstentions ${baseline.correctAbstentions}).`);
  process.exitCode = 1;
} else {
  console.log(`OK: at or above the baseline (found ${baseline.foundInTop3}, abstentions ${baseline.correctAbstentions}).`);
}
