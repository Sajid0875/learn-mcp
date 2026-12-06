import { env } from "cloudflare:workers";

// Notes live in Workers KV (the NOTES binding), which every copy of the Worker
// can read. Nothing is kept in this module between requests: `env` only holds
// the binding, never note data.

export type Note = {
  id: string;
  title: string;
  body: string;
  account?: string;
  createdAt: string;
};

// Small summary stored as KV metadata, so list_notes can show titles from a
// single list() call instead of reading every note.
export type NoteSummary = Pick<Note, "id" | "title" | "account" | "createdAt">;
type NoteMetadata = Omit<NoteSummary, "id">;

const PREFIX = "note:";

// Every KV key is built here. In step 4 the tenant module will add the company
// in front (org:<orgId>:note:<id>), and only this function will change.
function noteKey(id: string): string {
  return `${PREFIX}${id}`;
}

export async function createNote(input: { title: string; body: string; account?: string }): Promise<Note> {
  const note: Note = {
    id: crypto.randomUUID(),
    title: input.title,
    body: input.body,
    ...(input.account ? { account: input.account } : {}),
    createdAt: new Date().toISOString(),
  };
  const metadata: NoteMetadata = {
    title: note.title,
    createdAt: note.createdAt,
    ...(note.account ? { account: note.account } : {}),
  };
  await env.NOTES.put(noteKey(note.id), JSON.stringify(note), { metadata });
  return note;
}

export async function getNote(id: string): Promise<Note | null> {
  return env.NOTES.get<Note>(noteKey(id), "json");
}

// Returns false when there was nothing to delete, so the tool can say so.
export async function deleteNote(id: string): Promise<boolean> {
  const key = noteKey(id);
  const existing = await env.NOTES.get(key);
  if (existing === null) return false;
  await env.NOTES.delete(key);
  return true;
}

export async function listNotes(options: { limit: number; cursor?: string }): Promise<{
  notes: NoteSummary[];
  nextCursor?: string;
}> {
  const page = await env.NOTES.list<NoteMetadata>({
    prefix: PREFIX,
    limit: options.limit,
    ...(options.cursor ? { cursor: options.cursor } : {}),
  });
  const notes = page.keys
    .filter((key) => key.metadata !== undefined && key.metadata !== null)
    .map((key) => ({ id: key.name.slice(PREFIX.length), ...(key.metadata as NoteMetadata) }))
    // KV returns keys alphabetically and our ids are random, so sort the page by time.
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return page.list_complete ? { notes } : { notes, nextCursor: page.cursor };
}
