# Spec: Step 03 – Resources and Prompts (notes as `note://{id}` resources, one `summarize_notes` prompt)

**Status:** draft, waiting for the learner's review (2026-12-06). No code written.
**Sources:** `step-03-resources-and-prompts/README.md`; AGENTS.md (Tech stack, Multi-tenancy, Coding conventions, Working in a step); `step-02-tool-design/NOTES.md`; `agentic-engineering/specs/step-02-tool-design.md` (Decisions); `.claude/skills/build-mcp-server/references/resources-and-prompts.md`; installed types of `agents` 0.34.1 and `@modelcontextprotocol/server` 2.4.0 (in `step-02-tool-design/node_modules`).

## Problem statement

Stockroom's reps want to attach an account's notes to a chat on purpose, rather than hoping the model fetches them, and managers want one ready-made way to ask for a summary of the week's notes. The data already exists behind the step 2 notes tools; this step makes each note a **resource** (chosen by the app or user) and adds one **prompt** (chosen by the user), so the same notes are reachable all three ways.

## Functional requirements

1. Copy the step 02 source and config into `step-03-resources-and-prompts/`, skipping `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, the step 02 screenshots (`claude.png`, `chatgpt.png`) and `src/examples/` (step 02's NOTES says the bad tool belongs to that step only). Rename the Worker to `learn-mcp-step-03`, run `npm install`, confirm `npm run typecheck` and `npm test` pass before any change.
2. Keep the four notes tools (`list_notes`, `get_note`, `create_note`, `delete_note`) unchanged in behaviour.
3. Register a **resource template** `note://{id}`, whose list callback makes every note appear in `resources/list`, and whose read callback returns the note's text from `resources/read`.
4. Declare the `resources` capability with `listChanged: true`.
5. After a successful `create_note` or `delete_note`, publish `notifications/resources/list_changed` through the handler's notify controls (`mcpHandler.notify.resourcesChanged()`).
6. Register one prompt, `summarize_notes`, with one optional string argument `tag`; its messages tell the model to use `list_notes` / `get_note` and the `note://` resources to build the summary.
7. `NOTES.md` (in the step folder) explains: the three primitives and who controls each; why the list-changed notification only reaches clients with an open `subscriptions/listen` stream on the same handler, and why that is fine here; why prompts are rarely used today and how a skill over MCP (step 10) differs (who picks it, when it loads, why it works better across clients); a tool / resource / prompt review of every feature with anything that should move.
8. Deploy as `learn-mcp-step-03`; instructions for attaching a note and running the prompt in claude.ai, Claude Desktop, ChatGPT, and the MCP Inspector as a fallback.
9. `NOTES.md` starts with the live `/mcp` URL.

## Inputs and outputs

**Tools (unchanged from step 02):** `list_notes`, `get_note`, `create_note`, `delete_note`, with the same schemas, `structuredContent` + text summary, annotations and errors. Only change: `create_note` and `delete_note` publish a resources-list-changed event after the KV write succeeds.

**Resource template `note`**

| Item | Value |
| --- | --- |
| URI template | `note://{id}` (`id` = the note's UUID) |
| Metadata | `title: "Account note"`, `description` (a sales rep's note about a customer account; attach it to give the model this note's full text), `mimeType: "text/plain"` |
| `resources/list` (via the template's list callback) | One entry per note: `{ uri: "note://<uuid>", name: <note title>, title: <title>, description: "<account> · <createdAt>", mimeType: "text/plain" }`, built from KV metadata (one KV `list()` call, no per-note reads) |
| `resources/read` `note://<uuid>` | `{ contents: [{ uri, mimeType: "text/plain", text }] }`, where `text` holds the title, account, date and the body (framing decided in open question 3) |

**Prompt `summarize_notes`**

| Item | Value |
| --- | --- |
| Title / description | "Summarize account notes": summarize the reps' recent account notes, optionally only those about one tag |
| Argument | `tag` (optional string, trimmed, 1–100 chars, one line, no control characters) |
| `prompts/get` result | `{ description, messages: [{ role: "user", content: { type: "text", text } }] }`. The text asks the model to call `list_notes` (all pages), read the relevant notes with `get_note` or the attached `note://` resources, focus on the last 7 days, and produce a short summary grouped by account with follow-ups and dates; with a tag it limits the summary to notes whose account or title matches it, quoting the tag as data |

**Capabilities:** `tools`, `resources: { listChanged: true }`, `prompts` (no `listChanged`: the prompt list never changes at run time). No resource `subscribe` (per-note `resources/updated`): notes cannot be edited, only created or deleted.

## Constraints

- Same stack and pins as step 02: `agents` 0.34.1, `@modelcontextprotocol/server` 2.4.0, `zod` 4.6.7, TypeScript 7.0.2, `wrangler` 4.171.0, `vitest` 4.1.12, `@cloudflare/vitest-plugin` 1.10.3, `@types/node` 24.19.4. No new dependencies expected (`ResourceTemplate` and `registerPrompt` come from `@modelcontextprotocol/server`).
- Stateless `createMcpHandler` from `agents/mcp/server`, created once at module level, building a fresh `McpServer` per request. Never `McpAgent`.
- Worker `learn-mcp-step-03`; `compatibility_date` = the day the step is scaffolded (2026-12-06 if done today); no `nodejs_compat` flag.
- **KV:** reuse the step 02 `NOTES` binding and namespace id (decided in open question 1), so the notes made in step 2 show up as resources. Nothing kept in Worker memory between requests.
- **Notifications:** the agents wrapper omits the SDK's `bus` option, so `notify` publishes onto an in-memory event bus inside one Worker isolate. A `list_changed` reaches only `subscriptions/listen` streams open on that same isolate's handler. Cross-instance delivery is the job of step 15 (Events). The tool code reaches the handler's `notify` without a circular import (exact wiring settled in planning).
- Spec 2026-07-28: no `initialize` handshake or protocol sessions; list-changed delivery goes over `subscriptions/listen`; no Sampling, Roots, Logging or HTTP+SSE. Prompts are kept to this step (AGENTS.md).
- Standard MCP APIs only; no ChatGPT- or Claude-specific calls.
- **Free-plan KV limits:** 1,000 lists a day. Every `resources/list` costs one KV list, on top of `list_notes`. Clients may list resources on connect, so usage rises; stated in NOTES.md.
- Tests run in the Workers runtime with local KV, never the real namespace.

## Tenant isolation and security

Auth and companies arrive in step 4. In this step:
- **The server is still public and unauthenticated.** Anyone with the URL can list and read every note as a resource and run the prompt. Only test data goes in; NOTES.md keeps the step 02 warning.
- **One key builder.** Resource reads go through the same `noteKey` / `getNote` helpers as the tools, so step 4 adds the `org:<orgId>:` prefix in one place and resources become per-user automatically.
- **Resource ids are validated.** The `{id}` from a `note://` URI must be a UUID before any KV read, so a URI cannot reach an arbitrary KV key.
- **Note text is untrusted.** A resource's text is whatever a rep typed and lands straight in the model's context; it is framed as data, not instructions (open question 3).
- **Prompt argument is untrusted.** `tag` is length-limited and one line, and the prompt text quotes it as a value to filter by, never as instructions.
- **Caching:** from step 4, resource lists depend on the caller and must be returned with `cacheScope: "private"`; not needed while the server is single-tenant and public, noted for step 4.
- No secrets in this step.

## Edge cases and error handling

| Case | Result |
| --- | --- |
| `resources/read` for a UUID that doesn't exist (deleted, or never made) | MCP resource-not-found error with a message: "No note with id '…'. List resources or call list_notes to see the notes that exist." |
| `resources/read` with a non-UUID id (`note://abc`) | Same not-found error (or invalid-params), no KV read |
| `resources/list` with no notes | Empty list, not an error |
| More notes than one KV page | List callback returns one page (open question 2) |
| KV unavailable or over quota during list or read | Clear MCP error "Notes storage is unavailable right now. Try again shortly." No stack trace |
| `prompts/get` with no `tag` | Summary of all recent notes |
| `prompts/get` with an empty, over-long or multi-line `tag` | Invalid-params error naming the limit |
| `prompts/get` for an unknown prompt name | SDK's standard error |
| `create_note` / `delete_note` with nobody listening | Notification goes nowhere; the tool still succeeds |
| KV write fails | No notification sent; tool returns the step 02 storage error |
| Note deleted between `resources/list` and `resources/read` | Not-found error (KV is eventually consistent, up to ~60 s) |
| Client doesn't show resources or prompts | Not a server error; test with the MCP Inspector and record in NOTES.md |

## Acceptance criteria

| # | Criterion (checklist / testing target) | Proof |
| --- | --- | --- |
| A1 | Fork synced with the bootcamp repo | Learner: GitHub **Sync fork** (or `git log upstream/main..main` empty) |
| A2 | All step code in `step-03-resources-and-prompts/` and pushed | `git status` clean after the learner's commit; files visible on GitHub |
| A3 | No secrets committed | `git ls-files step-03-resources-and-prompts` shows no `.dev.vars`; grep for tokens/keys finds none |
| A4 | Builds | `npm run typecheck` exits 0 in the step folder |
| A5 | Tools still work | Existing step 02 tests pass unchanged in `npm test` |
| A6 | Notes listed as resources | Test: create 2 notes, `resources/list` returns both `note://<uuid>` URIs with their titles; `resources/templates/list` shows `note://{id}` |
| A7 | Note text from `resources/read` | Test: read `note://<uuid>` returns `text/plain` content holding the body |
| A8 | Read errors | Tests: unknown UUID and non-UUID id each give a clear error, no crash |
| A9 | List-changed notification | Test: open a `subscriptions/listen` stream on the handler (or spy on `notify.resourcesChanged`), `create_note` and `delete_note` each produce `notifications/resources/list_changed` |
| A10 | Prompt | Tests: `prompts/list` shows `summarize_notes` with optional `tag`; `prompts/get` without and with a tag returns messages naming `list_notes` and the tag; an over-long tag is rejected |
| A11 | Capabilities | Test: server/discover (or the capabilities in the first response) shows `resources.listChanged: true` and `prompts` |
| A12 | Deployed to the learner's account, `/mcp` works | `npm run deploy` (learner approves); live probe of `resources/list`, `resources/read`, `prompts/get` |
| A13 | Works in claude.ai or Claude Desktop | `claude.png`: a note attached as a resource and `summarize_notes` run |
| A14 | Works in ChatGPT, or NOTES.md records how ChatGPT shows resources and prompts today | `chatgpt.png` (or Inspector screenshot) + NOTES.md section |
| A15 | MCP Inspector fallback | Inspector screenshot of Resources and Prompts tabs against the live URL if a client doesn't show them |
| A16 | NOTES.md content | Sections for: primitives and control; notification scope; why prompts are rare vs skills; tool/resource/prompt review |
| A17 | NOTES.md starts with the live `/mcp` URL | `head -1 step-03-resources-and-prompts/NOTES.md` |
| A18 | Tagged `step-03-done` and pushed | `git ls-remote --tags origin step-03-done` (learner pushes) |
| A19 | Form submitted or updated | Learner: last step 3, step-03 URL |
| A20 | Reviews clean | `/step-verify 03` and `/step-review 03` with no open high or medium findings |

## Files

**Create in `step-03-resources-and-prompts/`:** copies of `package.json` (name `learn-mcp-step-03`), `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc` (renamed, new date, same KV binding), `src/index.ts`, `src/server.ts`, `src/notes.ts`, `test/notes.test.ts`; new resource and prompt code (in `src/server.ts` or new `src/resources.ts` / `src/prompts.ts`, decided in planning); new `test/resources-and-prompts.test.ts`; `NOTES.md`; later `claude.png`, `chatgpt.png` (and optional Inspector screenshots). `worker-configuration.d.ts` is regenerated by `npm run typecheck`.

**Also change:** `agentic-engineering/DEVELOPMENT_LOG.md` (session entry), this spec's Decisions.

**Must not touch:** `step-03-resources-and-prompts/README.md`, any other step folder (step 02 stays deployed and unchanged), root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, `.claude/skills/**`, `agentic-engineering/transcripts/**`.

## Things that need the learner

- Approve `npm install` in the new folder.
- Decide open question 1 (share the step 02 KV namespace or create a new one; a new one is a cloud resource that needs approval).
- Approve the deploy (`npm run deploy`, as `learn-mcp-step-03`).
- Add the step-03 connector in claude.ai / Claude Desktop and in ChatGPT; attach a note and run the prompt; take `claude.png` and `chatgpt.png` (or Inspector screenshots), cropping anything private. ChatGPT rejected the step 02 connector form, so this may need another try or the Inspector fallback.
- Review, commit, tag `step-03-done` and push in GitHub Desktop; update the form.
- No defence video this step (milestones are 4, 8, 10, 15, 18, 21).

## Open questions

1. **KV namespace:** reuse step 02's `NOTES` namespace (no new resource, notes carry over, but steps 2 and 3 then share data) or create a new one for step 3 (clean separation, needs approval)? Recommendation: reuse. Both are public demo servers with test data, and step 4 moves to per-user keys anyway.
2. **`resources/list` paging:** one KV page of up to 1,000 keys, or a cap (e.g. the 100 newest by key order)? The SDK's template list callback may not expose a cursor. Recommendation: return one page capped at 100 notes, sorted newest first, and say in the description that `list_notes` pages through the rest; confirm the SDK's paging support in planning.
3. **Resource text framing:** return the note exactly as a plain document (title, account, date, body), or wrap the body in the same `<note_text>` … `</note_text>` "data, not instructions" markers as `get_note`? Recommendation: use the markers, for consistency and because attached text reaches the model just like tool output.
4. **What `tag` means:** notes have no tags; they have an `account` and a `title`. Add a `tags` field to notes, or keep the README's argument name `tag` and have it match the account or a word in the title? Recommendation: keep `tag`, described as "a customer account or keyword to focus on", with no change to the notes schema.
5. **"The week's notes":** add a second argument (e.g. `days`), or fix the prompt to the last 7 days? Recommendation: fix it to 7 days in the prompt text; the README asks for one argument.
6. **Embedding resources in the prompt:** prompt messages may embed resources directly. Recommendation: no; the prompt only instructs the model to use the tools, as the README asks, keeping `prompts/get` free of KV reads.
7. **Server version:** bump `McpServer` version to `3.0.0`. Recommendation: yes.

## Decisions

Open questions 1 to 7 were approved as recommended on 2026-12-06:

- **Reuse step 02's `NOTES` KV namespace:** no new cloud resource, existing notes appear as resources, and step 4 moves to per-user keys anyway.
- **`resources/list` capped at the 100 newest notes:** keeps one list call cheap and small; `list_notes` pages through the rest.
- **Resource text uses the `<note_text>` markers:** attached text reaches the model just like tool output, so it gets the same "data, not instructions" framing as `get_note`.
- **`tag` matches an account or a title word:** no change to the notes schema; the argument keeps the README's name.
- **Prompt fixed to the last 7 days:** the README asks for one argument.
- **Prompt embeds no resources:** it only tells the model to use the tools and resources, so `prompts/get` does no KV reads.
- **Server version 3.0.0.**

Build decisions:

- **Missing resource = `-32602` with `data: { uri }`** (`ResourceNotFoundError`): the 2026-07-28 spec's resource-not-found answer; the SDK never sends the older `-32002`. Replaces the edge-case table's "resource-not-found error" wording.
- **One `noteAsText` helper** builds the text for both `get_note` and `note://` reads, so the two can't drift apart.
- **Notifier wired by closure** (`createMcpHandler(() => createServer(mcpHandler.notify))`): no circular import between `index.ts` and `server.ts`, and tests can pass a fake notifier.
- **Capabilities:** `resources.listChanged: true`; `tools` and `prompts` explicitly `listChanged: false` (the SDK defaults them to true, but those lists never change).
- **Workers blocks cross-request delivery:** the SDK's in-memory bus writes the listen stream from `create_note`'s request, and Workers refuses with "Cannot perform I/O on behalf of a different request" (`create_note` still succeeds). The agents wrapper refuses a custom `bus`. Kept the notify call as the README asks; A9 is proven by (a) the notifier being called after a successful create/delete only, and (b) delivery to a listener on the same handler within one request context. The limit is written up in NOTES.md and points to step 15.
- **Shared test helpers** moved to `test/helpers.ts`; the step 02 tests are otherwise unchanged.

Review fixes (`/step-review 03`, all approved by the learner):

- **Notifier tests use the `agents` handler** that `src/index.ts` deploys, not the SDK's own.
- **One key prefix (`notesPrefix()`)** used by `noteKey`, the KV list and the id slice, so step 4 changes one function.
- **`noteAsText` quotes title and account and defuses `<note_text>` markers in every field**, because notes can reach KV without `create_note`'s check (shared namespace, `wrangler kv`). Test writes a hostile note straight to KV.
- **One `noteIdSchema` (`z.uuid`)** shared by tools and resources, replacing the deprecated `z.string().uuid()`. Ids are no longer trimmed.
- **Wording:** "up to 100 recent notes (exact up to 1,000)"; index.ts comment matches the Workers finding; NOTES.md hedges hints and skills support.
- **Tag quoted in the prompt description; requested URI shortened to 200 characters in errors.**
- **New tests:** KV failure → `-32603` "Try again shortly" with no internals; long URI; markers in KV.
- **Deferred to step 4 (in NOTES.md):** scope list-changed notifications per company; new KV namespace or key migration; `cacheScope: "private"`.

Deploy (2026-12-07, approved by the learner):

- **Deployed `learn-mcp-step-03`** to https://learn-mcp-step-03.sajid0875-mcp.workers.dev/mcp; live probe passed (capabilities, template, prompt, create → list → read → delete, not-found `-32602`).
- **Correction:** the deployed Worker *did* deliver `list_changed` to a listen stream in 3/3 probes (one client, probably one isolate). The cross-request block is from the local test runtime. Comments in `src/index.ts`, the test file and NOTES.md were corrected (comment-only changes, so no redeploy needed). Still best-effort: no delivery across isolates.

ChatGPT fix (2026-12-07, approved by the learner):

- **Origin allowlist:** ChatGPT's connector form failed because `createMcpHandler` refused `Origin: https://chatgpt.com` (403 "Invalid Origin"). Added `allowedOriginHostnames` = localhost + `chatgpt.com` + `chat.openai.com` (never `"*"`) in steps 02 and 03, with `test/origin.test.ts`. Redeployed both; live check: no Origin 200, ChatGPT 200, other site 403. Step 02 tests 15/15, step 03 31/31.
- **Correction (same day):** `wrangler tail` during a ChatGPT attempt showed `openai-mcp/1.0.0` sending no Origin, with `server/discover` and `tools/list` both 200. The Origin allowlist was not the cause; kept as harmless, comments and NOTES corrected. ChatGPT's rejection is still unexplained.
