# Spec: Step 02 – Designing Good Tools (notes toolset on Workers KV)

**Status:** draft, waiting for the learner's review (2026-12-06). No code written.
**Sources:** `step-02-tool-design/README.md`; AGENTS.md (Tech stack, Multi-tenancy, Coding conventions, Working in a step); `step-01-hello-world/NOTES.md`; `agentic-engineering/specs/step-01-hello-world.md` (Decisions).

## Problem statement

Stockroom's first feature is account notes for its customers' sales reps ("called Ali at Karachi Foods, wants a price list on Friday"). Before any of it is real data, Stockroom wants notes tools that the model calls correctly every time, because a wrong call in front of a customer's staff costs trust. The notes must survive between calls and across Worker copies, so they live in Workers KV, not in memory.

## Functional requirements

1. Copy the step 01 source and config into `step-02-tool-design/` (skipping `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, and the step 01 screenshots), rename the Worker to `learn-mcp-step-02`, install, confirm it builds.
2. Replace `greet` and `get_time` with four tools: `list_notes`, `get_note`, `create_note`, `delete_note`.
3. Store notes in a Workers KV namespace bound as `NOTES`; nothing kept in Worker memory.
4. Precise input schemas (required fields, length limits, formats), and descriptions that tell the model when to use each tool and what to do next.
5. Every tool returns `structuredContent` plus a short text summary, and declares an `outputSchema`.
6. Annotations: read tools `readOnlyHint: true`; `delete_note` `destructiveHint: true`.
7. Recoverable errors (`isError: true` plus a next step) for "not found" and invalid input; never an opaque throw.
8. A deliberately bad version of one tool in a separate file (vague name, loose schema, no description), not registered on the server, plus a short written comparison of bad vs good.
9. Deploy as `learn-mcp-step-02`; five realistic prompts that test tool selection in Claude and ChatGPT.
10. `NOTES.md` starts with the live `/mcp` URL.

## Inputs and outputs

A note: `{ id: string (UUID), title: string, body: string, account?: string, createdAt: string (ISO 8601) }`.

| Tool | Input (Zod) | Returns (`structuredContent`) | Annotations |
| --- | --- | --- | --- |
| `list_notes` | `{ limit?: int 1–50 (default 20), cursor?: string ≤ 512 }` | `{ notes: [{ id, title, account?, createdAt }], nextCursor?: string }` + text "Found 3 notes…" | readOnly, idempotent, not destructive, closed world |
| `get_note` | `{ id: string uuid }` | `{ note }` + text with title and body | readOnly, idempotent, not destructive, closed world |
| `create_note` | `{ title: 1–120, body: 1–2000, account?: 1–100 }` (trimmed, no control characters in title/account) | `{ note }` + text "Saved note '<title>' (id …)" | not readOnly, not destructive, **not idempotent** (each call makes a new note), closed world |
| `delete_note` | `{ id: string uuid }` | `{ deleted: true, id }` + text | not readOnly, **destructive**, idempotent, closed world |

**KV layout:** one key per note, `note:<uuid>`; value = the note JSON; KV **metadata** = `{ title, account, createdAt }` so `list_notes` can show summaries from one `list()` call without reading every note. The step 4 tenant module will prefix keys with `org:<orgId>:`, so all key building goes through one helper now.

**List order:** KV lists keys alphabetically, and UUID keys are random, so `list_notes` sorts the returned page by `createdAt` (newest first) and says so. Paging uses the KV cursor.

## Constraints

- Same stack and pins as step 01 (`agents` 0.34.1, `@modelcontextprotocol/server` 2.4.0, `zod` 4.6.7, TypeScript 7.0.2, `wrangler` 4.171.0, `vitest` 4.1.12, `@cloudflare/vitest-plugin` 1.10.3); stateless `createMcpHandler` with a per-request factory, never `McpAgent`.
- Worker `learn-mcp-step-02`; `compatibility_date` = the day the step is scaffolded; no `nodejs_compat`.
- `wrangler.jsonc` gets `kv_namespaces: [{ binding: "NOTES", id: "<created id>" }]`; `npm run typecheck` regenerates `Env` so `env.NOTES` is typed.
- Tools reach `env.NOTES` through the factory: `createMcpHandler` passes request context, and the Worker `env` is threaded into `createServer(env)` per request (exact mechanism confirmed from the installed `agents` types during planning).
- Spec 2026-07-28 rules as in step 01. Standard MCP APIs only.
- **Free-plan KV limits:** 100,000 reads, 1,000 writes, 1,000 deletes and 1,000 lists per day; values up to 25 MiB (ours ≤ ~3 KB). Tests use local KV, never the real namespace.

## Tenant isolation and security

Auth and companies arrive in step 4. In this step:
- **The server is public and unauthenticated, and now it can write.** Anyone with the URL can list, read, create and delete notes. Only test data goes in; NOTES.md says so.
- **Note text is untrusted output** (book 17.7): a note's body is whatever someone typed, so it may contain instructions aimed at the model. Tool descriptions and the text summary label it as stored note content, not instructions.
- Input limits keep each note small; IDs must be UUIDs, so no caller can read arbitrary KV keys.
- No secrets: the KV namespace ID is not a secret (it's useless without the account's credentials) and goes in `wrangler.jsonc`.
- Key prefix helper ready for `org:<orgId>:` in step 4.

## Edge cases and error handling

| Case | Result |
| --- | --- |
| `get_note` / `delete_note` with an ID that doesn't exist | `isError: true`, "No note with id …. Call list_notes to see the notes that exist." |
| ID that isn't a UUID | Schema error from the SDK, clear message |
| Empty or oversized title/body | Schema error with the limit in the message |
| `list_notes` with no notes | Not an error: empty list, text "No notes yet. Use create_note to add one." |
| Invalid or expired cursor | `isError: true`, "That page cursor is no longer valid. Call list_notes without a cursor to start again." |
| KV temporarily unavailable or over quota | `isError: true`, "Notes storage is unavailable right now; try again shortly." No stack trace |
| Read right after write from another region | May lag up to ~60 s (KV is eventually consistent); acceptable for notes and stated in NOTES.md |
| Concurrent creates | Each gets its own UUID; no lost writes |

## Acceptance criteria

| # | Criterion | Proof |
| --- | --- | --- |
| A1 | Fork synced | Learner: GitHub **Sync fork** |
| A2 | Code in `step-02-tool-design/`, pushed | `git ls-remote`, files on GitHub |
| A3 | No secrets | Secret scan; no `.dev.vars` |
| A4 | Typecheck | `npm run typecheck` exits 0 |
| A5 | Notes persist outside memory | Test: `create_note` in one request, `get_note` in a separate request returns it; `delete_note` then `get_note` gives not-found |
| A6 | Schemas and errors | Tests: invalid UUID, empty title, oversized body, unknown ID each give a clear `isError` |
| A7 | Annotations | Test: `tools/list` shows read tools `readOnlyHint`, `delete_note` `destructiveHint` |
| A8 | Pagination | Test: create 3 notes, `list_notes` with `limit: 2` returns a cursor, the next page returns the rest |
| A9 | Deployed, `/mcp` works | `npm run deploy` (approved); live probe of all four tools |
| A10 | Claude picks the right tool | `claude.png` with the tool call visible |
| A11 | ChatGPT picks the right tool | `chatgpt.png` with the tool call **expanded** |
| A12 | Bad vs good comparison | Bad tool file + comparison section in NOTES.md |
| A13 | NOTES.md first line = live URL | `head -1 NOTES.md` |
| A14 | Tag and push | `git ls-remote --tags origin step-02-done` (learner) |
| A15 | Form updated | Learner: last step 2, step-02 URL |
| A16 | Reviews | `/step-verify 02`, `/step-review 02`, no open high/medium findings |

## Files

**Create in `step-02-tool-design/`:** copies of `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc` (renamed, with KV binding), `src/index.ts`; new `src/server.ts` (factory registering the four tools), `src/notes.ts` (KV helpers: key builder, read, write, list, delete), `src/examples/bad-notes-tool.ts` (not registered), `test/notes.test.ts`, `NOTES.md`, later `claude.png`, `chatgpt.png`.
**Must not touch:** `step-02-tool-design/README.md`, any other step folder (step 01 stays deployed and unchanged), bootcamp-owned files, `agentic-engineering/transcripts/**`.

## Things that need the learner

- Approve `npm install` in the new folder.
- Approve **creating the KV namespace** (`wrangler kv namespace create NOTES`): a new free resource on your Cloudflare account.
- Approve the deploy.
- Add the step-02 connector in claude.ai and ChatGPT, run the test prompts, take both screenshots (tool call expanded).
- Commit, tag `step-02-done`, push; update the form.
- No defence video this step.

## Open questions

1. **`account` field:** add an optional `account` (customer name, e.g. "Karachi Foods") to notes? It matches Stockroom's example and makes the tool selection prompts realistic. Recommendation: yes.
2. **Bad tool and comparison location:** the rules keep extra docs out of step folders (the next step's copy prompt would copy them forward). Recommendation: bad tool in `src/examples/bad-notes-tool.ts` (type-checked, never registered); comparison as a section of `NOTES.md` (which the copy skips).
3. **`update_note`:** not asked for. Recommendation: leave it out; four tools is what the README specifies.
4. **Public write access:** acceptable for a demo until step 4 adds sign-in? Recommendation: yes, with test data only, as stated above.
5. **Copying step 01's tests:** the `greet`/`get_time` tests no longer apply. Recommendation: replace them with notes tests (keep the 20-concurrent-calls idea as concurrent `create_note` calls).

## Decisions

Open questions 1 to 5 were approved as recommended (optional `account`; bad tool in `src/examples/`; no `update_note`; public test-only data until step 4; notes tests replace step 01's tests).

- **KV namespace:** created once with `wrangler kv namespace create NOTES` (with the learner's approval); its id is in `wrangler.jsonc` because it is not a secret.
- **Bindings via `import { env } from "cloudflare:workers"`:** `createMcpHandler`'s factory receives no `env`, and this keeps `notes.ts` free of plumbing.
- **KV metadata holds title, account and date:** `list_notes` needs one `list()` call instead of one read per note.
- **One key builder (`noteKey`):** step 4 adds the `org:<orgId>:` prefix in one place.
- **Sorting is per page:** KV lists keys in key order (UUIDs are random), so the description says "newest first within each page" rather than promising a global order.
- **Bad-cursor test relaxed:** local KV (Miniflare) ignores an unknown cursor while Cloudflare's KV rejects it; the test checks the tool answers, and the error path was checked on the live server.
- **Review fixes:** `<note_text>` markers around the body in `get_note`, and `create_note` refuses bodies with those markers or control characters other than line breaks and tabs; clearer cursor error; test renamed.
- **`delete_note` reads before deleting:** costs one extra read but gives a "no note with that id" answer the model can act on.
- **Accepted risk until step 4 (KV quota):** anyone with the URL can spend the free plan's daily KV write limit. On the free plan this fails rather than bills, and sign-in in step 4 closes it, so no rate limiter now.
