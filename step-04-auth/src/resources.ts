import {
  type McpServer,
  ProtocolError,
  ProtocolErrorCode,
  ResourceNotFoundError,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { getNote, newestNotes, type NoteOwner, noteAsText, noteIdSchema } from "./notes";

// resources/list has no paging in the SDK, so the list shows up to 100 recent
// notes only; list_notes pages through all of them.
const MAX_LISTED_NOTES = 100;

// Error messages repeat the requested URI so the caller can see what failed,
// but never more than this much of it.
const shortUri = (href: string) => (href.length > 200 ? `${href.slice(0, 200)}…` : href);

// Storage trouble is not the caller's fault: a plain internal error with a
// next step, and no stack trace.
const storageError = () =>
  new ProtocolError(ProtocolErrorCode.InternalError, "Notes storage is unavailable right now. Try again shortly.");

// Each note is a resource at note://<id>. Resources are chosen by the app or
// the user (for example "attach this note"), not by the model, which is why
// the same notes are also reachable through the list_notes and get_note tools.
// `owner` is the signed-in user and their company: the list and every read
// only see that user's notes. The same note:// URI from another user resolves
// to "not found". Results depend on the caller, so server.ts marks them
// cacheScope "private": only the caller's own client may cache them.
export function registerNoteResources(server: McpServer, owner: NoteOwner): void {
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      // Fills resources/list with one entry per note, from KV metadata only
      // (one KV list call, no per-note reads).
      list: async () => {
        let notes;
        try {
          notes = await newestNotes(owner, MAX_LISTED_NOTES);
        } catch {
          throw storageError();
        }
        return {
          resources: notes.map((note) => ({
            uri: `note://${note.id}`,
            name: note.title,
            title: note.title,
            description: `${note.account ? `${note.account} · ` : ""}${note.createdAt}`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      title: "Account note",
      description:
        `A sales rep's note about a customer account. Attach it to give the model the note's full text. ` +
        `Lists up to ${MAX_LISTED_NOTES} recent notes; use the list_notes tool to page through all of them.`,
      mimeType: "text/plain",
    },
    async (uri, { id }) => {
      // Only a single UUID reaches KV, so a URI can't name an arbitrary key.
      const noteId = typeof id === "string" ? id : undefined;
      if (!noteId || !noteIdSchema.safeParse(noteId).success) {
        throw new ResourceNotFoundError(
          uri.href,
          `No note at '${shortUri(uri.href)}'. Note URIs look like note://<id>, with the id from list_notes.`,
        );
      }
      let note;
      try {
        note = await getNote(owner, noteId);
      } catch {
        throw storageError();
      }
      if (!note) {
        throw new ResourceNotFoundError(
          uri.href,
          `No note with id '${noteId}'. List the resources again or call list_notes to see the notes that exist.`,
        );
      }
      return { contents: [{ uri: uri.href, mimeType: "text/plain", text: noteAsText(note) }] };
    },
  );
}
