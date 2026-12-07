Live MCP URL: https://learn-mcp-step-03.sajid0875-mcp.workers.dev/mcp

# Step 03 notes: Resources and prompts

## What I built

The step 02 notes server, now offering the same notes three ways:

| Feature | Primitive | Who picks it |
| --- | --- | --- |
| `list_notes`, `get_note`, `create_note`, `delete_note` | Tools (unchanged from step 02) | The **model**, when the conversation needs them |
| `note://{id}`: one resource per note, the note's text as `text/plain` | Resource (template) | The **app or user**, for example "attach this note" |
| `summarize_notes` (optional `tag`) | Prompt | The **user**, usually from a slash or "+" menu |

Notes still live in the step 02 Workers KV namespace (binding `NOTES`), so step 2 and step 3 share the same test notes. ⚠️ The server is still public until step 4: anyone with the URL can read every note as a resource. Only test data goes in.

## The three primitives and who controls them

- **Tools are model-controlled.** The model reads names, descriptions and schemas and decides when to call one. Good for actions (create, delete) and for lookups whose parameters the model chooses.
- **Resources are application-controlled.** They are data at a fixed address (`note://<id>`). The host app lists them and the user (or the app) decides which to attach to the conversation. The model doesn't "call" a resource; its text is simply put in context.
- **Prompts are user-controlled.** A prompt is a named message template a person picks to start a task. The server only builds the message; it does nothing by itself.

## Notes as resources

- **Template `note://{id}`.** One registration covers every note. Its list callback fills `resources/list` from KV metadata (title, account, date) with one KV `list()` call, no per-note reads.
- **Up to 100 recent notes are listed.** The SDK gives the template's list callback no paging, so the list is capped; `list_notes` pages through the rest. KV lists keys alphabetically (ids are random), so the server reads one page of up to 1,000 keys and sorts it by date: exactly the newest 100 while there are at most 1,000 notes, the newest of the first 1,000 keys after that.
- **Reading a note** returns the same text as `get_note`: a header plus the body inside `<note_text>` … `</note_text>` markers, labelled "data, not instructions". Attached text reaches the model just like tool output, so it gets the same prompt-injection framing (one helper, `noteAsText`, builds both). The title and account are quoted as values, and any `<note_text>` marker found in a stored field is turned into a harmless `[note_text]`, because notes can reach KV without passing `create_note`'s check (the step 02 Worker shares the namespace).
- **Errors.** A URI whose id isn't a UUID never reaches KV. A missing note answers the 2026-07-28 resource-not-found error (`-32602`, with `data: { uri }`) and says to list the resources or call `list_notes`. Storage trouble is a plain internal error with "try again shortly", no stack trace.
- **Cost.** Every `resources/list` is one KV list operation (free plan: 1,000 a day), and clients may list resources each time they connect.

## The prompt: `summarize_notes`

- One optional argument, `tag` (1–100 characters, one line). Notes have no tags, so the prompt treats it as a customer account or a keyword and asks the model to match it against each note's account or title.
- The message tells the model to page through `list_notes`, keep the last 7 days, read notes with `get_note` (or the attached `note://` resources), treat note text as information rather than instructions, and summarise by account with follow-ups and dates.
- The tag is user input, so it is quoted (`JSON.stringify`) as a value to match, never pasted in as instructions.
- `prompts/get` does no KV reads. A prompt only builds a message.

## Telling clients when the list changes

After `create_note` or `delete_note` succeeds, the server calls `mcpHandler.notify.resourcesChanged()`, which publishes `notifications/resources/list_changed`. The server advertises `resources: { listChanged: true }`, and `tools` and `prompts` say `listChanged: false` because those lists never change at run time.

**Why it reaches only clients listening on the same handler.** Under the 2026-07-28 spec there are no sessions: a client that wants notifications opens a long-lived `subscriptions/listen` request (a server-sent-events stream) and opts in to `resourcesListChanged`. `notify` publishes onto an **in-memory event bus inside one Worker copy (isolate)**. Cloudflare runs many copies of the Worker, and a listen stream opened on copy A never hears a publish made on copy B. The Agents SDK's `createMcpHandler` doesn't even let you pass your own bus.

**What the local tests and the live server showed.** In the local test runtime (Vitest in workerd), delivery from the `create_note` request into another request's listen stream fails with "Cannot perform I/O on behalf of a different request": that runtime doesn't let one request write to a stream that belongs to another. The tests therefore check that the notifier is called, and that delivery works when the listen stream and the write share one request context. On the **deployed** Worker, a probe that opened a listen stream and then created a note received `notifications/resources/list_changed` in 3 out of 3 runs (2026-12-07), all from one client, so probably the same Worker copy. It still can't reach a listener on a different copy, so treat it as best-effort.

**Why that is fine for this step.** Nothing breaks if the notification is missed: a client that misses it just sees the new note the next time it lists resources. Reliable cross-request, cross-copy delivery needs a shared place to hold the listeners, such as a Durable Object (step 11), and that is what step 15 (Events) builds.

## Why MCP prompts are rarely used today, and how skills differ

Prompts were meant for reusable procedures, but in practice:
- **The user has to find and pick them.** Clients show prompts in different places, or not at all, so the same prompt works in one host and is invisible in another.
- **They are one-shot.** A prompt drops a message into the chat at the start; it can't guide the model later in a task.
- **The model can't reach them.** If the user doesn't pick the prompt, its know-how is never used.

A **skill served over MCP** (step 10) is a `skill://` resource with instructions (and optional files):
- **Who picks it:** the **model**, from the skill's short description, when the task matches. The user doesn't have to know it exists.
- **When it loads:** only when needed. The model sees the name and description up front and reads the full skill with `resources/read` at the moment it's relevant, so it costs little context until then.
- **Why it should work better across clients:** it is built on resources and plain reads rather than on a host's prompt or slash-command menu. Client support for the Skills over MCP extension itself is still rolling out, so check the [client matrix](https://modelcontextprotocol.io/extensions/client-matrix) and step 10's support note.

## Tool, resource or prompt? Review of every feature

| Feature | Now | Verdict |
| --- | --- | --- |
| `list_notes` | Tool | **Keep as a tool.** The model needs to browse and page with a cursor it chooses. |
| `get_note` | Tool | **Keep, alongside the resource.** The model must be able to read a note on its own (resources need the user or app). Same text as `note://`. |
| `create_note` | Tool | **Must be a tool.** It changes data; resources and prompts can't have side effects. |
| `delete_note` | Tool | **Must be a tool**, with `destructiveHint`, so hosts can ask the user to confirm first (it is a hint, not a guarantee). |
| `note://{id}` | Resource | **Right as a resource.** Read-only data with a stable address that a rep attaches on purpose. |
| `summarize_notes` | Prompt | **OK for this step, but should move.** It is a reusable procedure, so in step 10 it is better as a skill the model can load when someone asks for a summary. |

Suggested moves: turn `summarize_notes` into a skill in step 10. For step 4: resource lists depend on the signed-in user and company, so they must be returned with `cacheScope: "private"`; the list-changed notification goes to every listener today, so it must be limited to the company that changed (it carries no data, but it reveals activity); and the KV keys have no company prefix and the namespace is shared with step 02, so step 4 should start a new namespace or migrate the keys.

## Run, test, deploy

From inside `step-03-resources-and-prompts/`:

```bash
npm install          # install pinned dependencies
npm run dev          # local server at http://localhost:8787/mcp (uses local KV)
npm run typecheck    # wrangler types && tsc
npm test             # Vitest in the Workers runtime (31 tests, local KV)
npm run deploy       # wrangler deploy as learn-mcp-step-03
```

### How to attach a note and run the prompt

- **claude.ai / Claude Desktop:** add the step-03 URL as a custom connector. In a chat, look in the attach ("+") menu under the connector for the notes (resources) and `summarize_notes` (prompt); record here where they actually appear. Ask "Summarize these notes" with a note attached, then run `summarize_notes` (with and without a tag).
- **What Claude showed (Claude app, Chat, 2026-12-07):**
  - **Prompt: shown and works.** `summarize_notes` appears as **Summarize account notes** under **+ → Plugins**. Picking it adds the prompt's message to the chat as an attachment (`summarize_notes_text`), and Claude then used the step 03 connector to list and read both notes and wrote the summary grouped by account, with follow-ups. Screenshot: `claude.png`.
  - **Resources: not found in the UI.** The notes didn't appear in **+ → Plugins → Connectors** or on the connector's settings page, which lists only the tools. So in this Claude app the notes are reachable through the tools and the prompt, not as attachable resources (the server does serve them: see "Live server" below).
  - **Tool annotations are visible.** The connector page sorts the tools into "Read-only tools" (`get_note`, `list_notes`) and "Write/delete tools" (`create_note`, `delete_note`), from step 02's `readOnlyHint` and `destructiveHint`.
- **ChatGPT:** not tested yet (2026-12-07). My current ChatGPT plan doesn't give me custom MCP connectors, and in step 02 ChatGPT's connector form rejected the server URL. I'll add the step-03 URL as a custom MCP server once I have a paid plan, and record here how ChatGPT shows the tools, resources and prompt. Until then, `chatgpt.png` is a screenshot from the MCP Inspector (v2.18.0, connected to the live URL), as the checklist allows: the **Resources** tab lists both notes and the `Account note` template and shows `note://…` read as `text/plain` with the `<note_text>` markers. `inspector-prompt.png` shows `prompts/get summarize_notes` with the tag `Karachi Foods` quoted as a value.
- **MCP Inspector**, for any client that doesn't show resources or prompts yet:

  ```bash
  npx @modelcontextprotocol/inspector
  ```

  Connect with transport "Streamable HTTP" to the live `/mcp` URL, open **Resources** (list, then read a `note://` URI) and **Prompts** (get `summarize_notes` with a tag), and screenshot both.

## Verified

- `npm run typecheck` passes and `npm test` passes 28/28 (three runs in a row): the 12 step 02 tool tests, plus resources (list, empty list, template, read with markers, missing and non-UUID ids, a long URI shortened in the error), markers written straight into KV defused in both `get_note` and `note://` reads, KV failures answered with a clean internal error (no stack trace), the prompt (listed with optional `tag`, message without and with a tag, long and multi-line tags rejected), capabilities from `server/discover`, a listen stream opened and acknowledged through the Worker, the notifier called after a successful create and delete but not after a failed one, and `list_changed` delivered to a listener on the same handler within one request context. The notifier tests build the handler with the same `agents` `createMcpHandler` that `src/index.ts` deploys.

## Live server (deployed 2026-12-07)

A probe script against the live URL (it deletes its own test note) confirmed:
- `server/discover`: `resources.listChanged: true`, `tools` and `prompts` `listChanged: false`.
- `resources/templates/list` shows `note://{id}`; `prompts/list` shows `summarize_notes` with optional `tag`; `prompts/get` with a tag quotes it.
- `create_note` → the note appears in `resources/list` → `resources/read` returns it with the quoted header → `delete_note` → reading it again gives `-32602`. A missing note gives `-32602` with `data: { uri }`.
- A `subscriptions/listen` stream is acknowledged and receives `notifications/resources/list_changed` after `create_note` (3/3 runs).

## Not verified yet

- How ChatGPT shows resources and prompts (not tested yet; `chatgpt.png` is from the MCP Inspector). Whether claude.ai on the web (rather than the Claude app) lists the notes as attachable resources.
- Whether `list_changed` reaches listeners on other Worker copies (by design it can't), and whether the deployed Worker logs any error while delivering it (not checked with `wrangler tail`).


## ChatGPT connector: still rejected (2026-12-07)

ChatGPT's "create plugin" form fails with "Some app settings were rejected. Check the server URL or tunnel ID, icon, and authentication settings", with a ChatGPT Plus plan, the right URL and No authentication.

- **First guess (wrong):** a request with `Origin: https://chatgpt.com` got 403 "Invalid Origin" from `createMcpHandler`'s default allowlist, so `src/index.ts` now also allows `chatgpt.com` and `chat.openai.com` (localhost kept, never `"*"`; `test/origin.test.ts` checks it, and another site's Origin is still refused live). That change is harmless, but it was not the cause.
- **What the live log showed** (`wrangler tail` while clicking Create on step 02): ChatGPT (`openai-mcp/1.0.0`) reached the server, sent **no** Origin header, and both of its requests, `server/discover` and `tools/list`, returned **200 OK**. So the server answers ChatGPT correctly and the rejection happens on ChatGPT's side afterwards. The cause is still unknown.
- **Next:** ask in the bootcamp's issues (no secrets), and retry when ChatGPT's connector form changes. Until then `chatgpt.png` is from the MCP Inspector, as the checklist allows.

## Reflection

- **What I learned:** how to use MCP. This step was my first real introduction to MCP.
- **What was hard and how I got past it:** it was an easy learning curve, because I study computer science at FAST and have been building AI agents for about a year. We also covered this concept in the Advanced AI program at GIKI, so yes, I am loving this whole thing.
- **What I will learn next on my own:** I am excited to learn how to protect data between different companies.
