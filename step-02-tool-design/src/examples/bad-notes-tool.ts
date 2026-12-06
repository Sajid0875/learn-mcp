import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// ⚠️ A DELIBERATELY BAD tool, kept only for comparison (see "Bad vs good tool
// design" in NOTES.md). It is never registered on the server. Compare it with
// create_note, get_note, list_notes and delete_note in src/server.ts.
//
// What's wrong with it:
// - Vague name: "notes" says nothing about what happens. The model has to guess.
// - No description: the model doesn't know when to use it, or what comes back.
// - One tool does four jobs: reading and deleting share the same annotations, so
//   the host can't tell a safe call from a destructive one, and no confirmation is asked.
// - Loose schema: `action` is any string (typos like "remove" slip through), `data`
//   is anything, no limits, no required fields.
// - Errors: it throws, so the model gets an opaque failure with no next step.
// - Output: only a JSON dump as text, no structuredContent or outputSchema.
// - State: it keeps notes in a module-level Map, which disappears when Cloudflare
//   starts a new copy of the Worker and differs between copies.

const memory = new Map<string, unknown>(); // ❌ lost between Worker copies

export function registerBadNotesTool(server: McpServer): void {
  server.registerTool(
    "notes",
    {
      inputSchema: z.object({
        action: z.string(),
        data: z.any(),
      }),
    },
    async ({ action, data }) => {
      if (action === "add") memory.set(String(memory.size + 1), data);
      else if (action === "del") memory.delete(String(data));
      else if (action === "get") return { content: [{ type: "text", text: JSON.stringify(memory.get(String(data))) }] };
      else if (action !== "list") throw new Error("bad action");
      return { content: [{ type: "text", text: JSON.stringify([...memory]) }] };
    },
  );
}
