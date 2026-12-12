import { URL } from 'node:url';
import { readdir, readFile } from 'node:fs/promises';

/** Reads policies/<name>/*.md into { "discounts.md": "..." }. */
export async function readPolicySet(name: string): Promise<Record<string, string>> {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Policy set names are lowercase words, got "${name}".`);
  const folder = new URL(`../policies/${name}/`, import.meta.url);
  const files = (await readdir(folder)).filter(f => f.endsWith('.md')).sort();
  return Object.fromEntries(await Promise.all(files.map(async f => [f, await readFile(new URL(f, folder), 'utf8')])));
}
