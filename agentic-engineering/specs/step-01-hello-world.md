# Spec: Step 01 – Hello World (minimal remote MCP server on Cloudflare)

**Status:** draft, waiting for the learner's review (2026-11-29). No code written.
**Sources:** `step-01-hello-world/README.md`; AGENTS.md (Tech stack, Multi-tenancy, Coding conventions, Working in a step); `step-00-readiness-check/NOTES.md` (Node 24.12.0, npm 11.6.2, git 2.50.1, wrangler 4.169.0 via npx).

## Problem statement

Stockroom wants proof that its customers can reach a server of ours from Claude and ChatGPT before it pays for anything bigger. The proof is a live, public `/mcp` URL on Cloudflare Workers with two working tools, called by the model in both clients.

## Functional requirements

1. A remote MCP server in TypeScript in `step-01-hello-world/`, served over Streamable HTTP at `/mcp`.
2. `/mcp` is served by Cloudflare's stateless `createMcpHandler` (from `agents/mcp/server`) with MCP SDK v2. The handler is created **once at module level**; its factory builds a **new `McpServer` and registers the tools on every request**. Never `McpAgent`.
3. Tool `greet`: takes a required `name`, returns a friendly greeting.
4. Tool `get_time`: takes an optional IANA `timezone`, returns the current time.
5. Clear, model-facing tool names, descriptions and input schemas (AGENTS: "treat them as prompts").
6. Runs locally (`npm run dev`) and is inspectable with the MCP Inspector (list tools, call each).
7. A Vitest test on the Workers test pool sends **20 concurrent** `tools/call` requests to `greet` with different names and checks each response carries its own name.
8. A written explanation of what would break if `McpServer` were created once at module level.
9. Deployed with Wrangler as Worker `learn-mcp-step-01` on the learner's own `*.workers.dev` subdomain.
10. Connected as a custom connector in claude.ai / Claude Desktop and as a custom MCP server in ChatGPT; the model calls `greet` in each.
11. `step-01-hello-world/NOTES.md` explains run, test and deploy, and **starts with the live `/mcp` URL**.

## Inputs and outputs

| Tool | Input schema (Zod) | Returns | Annotations |
| --- | --- | --- | --- |
| `greet` | `{ name: string }`, required, trimmed, `min(1)`, `max(100)` | `structuredContent: { greeting: string }` + text content with the same greeting, e.g. "Hello, Sajid! Welcome to Stockroom." | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` |
| `get_time` | `{ timezone?: string }`, optional IANA name (e.g. `Asia/Karachi`), `max(64)`; default `UTC` | `structuredContent: { timezone: string, iso: string, display: string }` + text summary, e.g. "It is 14:05 on Sunday 29 November 2026 in Asia/Karachi." | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: false` (time changes), `openWorldHint: false` |

| Endpoint | Behaviour |
| --- | --- |
| `POST /mcp` | MCP over Streamable HTTP, handled by `createMcpHandler` |
| Any other path | `404` plain text (decide in plan whether `/` returns a short "MCP endpoint is /mcp" hint) |

Both tools may declare an `outputSchema` matching their `structuredContent` (decide in plan).

## Constraints

- **Language/tooling:** TypeScript strict, ES modules. **TypeScript 7 pinned, type-check only** (`noEmit`); Wrangler bundles with esbuild. `tsconfig`: `moduleResolution: "bundler"`, `isolatedModules: true`, `types: ["./worker-configuration.d.ts", "node"]`; `@types/node` installed. Script `typecheck` = `wrangler types && tsc`.
- **Scripts:** `dev`, `test`, `deploy`, `typecheck` (AGENTS: same names across steps).
- **Wrangler config:** `name = "learn-mcp-step-01"`, `compatibility_date` = the day the project is scaffolded, **no `nodejs_compat` flag** (Node compatibility is default from 2026-08-04). Wrangler pinned as a dev dependency.
- **Dependencies:** minimal, all pinned to exact versions: `agents`, MCP SDK v2, `zod`; dev: `wrangler`, `typescript`, `@types/node`, `vitest`, `@cloudflare/vitest-pool-workers`.
- **Spec 2026-07-28:** no protocol sessions, no `Mcp-Session-Id`, no `initialize` handshake logic, no SSE transport, no Sampling/Roots/Logging. Standard MCP APIs only; no client-specific calls.
- **Statelessness:** nothing about a request in module scope. Only the handler (and constants) live at module level.
- **Bindings:** none in this step (no KV/D1/AI). **Accounts:** Cloudflare (free plan is fine), claude.ai/Claude Desktop, a ChatGPT plan that allows custom MCP servers.
- **Self-contained:** own `package.json`, lockfile, `tsconfig.json`, wrangler config. No imports from other folders.

## Tenant isolation and security

Not in scope until step 4 (no auth, no company, no stored data). Still applies now:
- No secrets exist in this step. No `.dev.vars` needed; if one is added, a `.dev.vars.example` with placeholders is committed instead.
- No user input is reflected unsafely: `name` is length-limited; `timezone` is validated before use.
- The server is public and unauthenticated on purpose; tools are read-only and touch no data.
- Claude never reads `.dev.vars`/`.env`, never asks for Cloudflare credentials (`wrangler login` happens in the learner's browser), and asks before `npm install`, `wrangler deploy` and anything touching the Cloudflare account.

## Edge cases and error handling

| Case | Result |
| --- | --- |
| `greet` with missing/empty/whitespace `name` | Schema validation error from the SDK (input error, `isError` result or JSON-RPC invalid params), message says a non-empty name is required |
| `greet` with a 10,000-character name | Rejected by `max(100)` |
| `get_time` with an invalid timezone (`Mars/Base`) | `isError: true` with text "Unknown timezone 'Mars/Base'. Use an IANA name such as 'Asia/Karachi' or 'UTC'." (caught `RangeError` from `Intl.DateTimeFormat`) – recoverable, never a crash |
| `get_time` with no timezone | Uses `UTC` and says so |
| 20 concurrent requests | Each response has its own name (proves no shared server instance) |
| `GET /mcp` or wrong method | Whatever `createMcpHandler` returns per spec (405 or similar); not customised |
| Unknown path | 404 |
| Unknown tool name | SDK's standard tool-not-found error |

## Acceptance criteria

| # | Criterion | Proof |
| --- | --- | --- |
| A1 | Fork synced with the bootcamp repo | Learner: GitHub **Sync fork** shows "up to date" |
| A2 | All code in `step-01-hello-world/`, pushed | `git status` clean after learner's push; files listed under the folder on GitHub |
| A3 | No secrets committed | `/step-verify 01` secret scan; `git ls-files` shows no `.dev.vars`; only `.dev.vars.example` if any |
| A4 | Type-check passes | `npm run typecheck` exits 0 |
| A5 | Concurrency test passes | `npm test`: 20 concurrent `greet` calls, each response matches its name |
| A6 | Local server works | `npm run dev`; MCP Inspector against `http://localhost:8787/mcp` lists `greet` and `get_time` and calls both |
| A7 | Deployed to the learner's account, `/mcp` works | `npm run deploy` (learner approves); Inspector or a `tools/list` request against `https://learn-mcp-step-01.<subdomain>.workers.dev/mcp` succeeds |
| A8 | Works in claude.ai or Claude Desktop | Custom connector added; test prompt makes the model call `greet`; `claude.png` |
| A9 | Works in ChatGPT | Custom MCP server added; `@` the server, model calls `greet`; `chatgpt.png` |
| A10 | Screenshots committed | `step-01-hello-world/claude.png`, `chatgpt.png`, private data cropped |
| A11 | NOTES.md starts with the live URL | First line of `step-01-hello-world/NOTES.md` is the `/mcp` URL |
| A12 | Tagged and pushed | Learner tags `step-01-done`; `git ls-remote --tags origin step-01-done` |
| A13 | Submission form | Learner submits once (or updates) with fork URL, last step, live URL |
| A14 | Stateless explanation | Written in NOTES.md (and the learner can say it in their own words) |
| A15 | Reviews clean | `/step-verify 01` and `/step-review 01` with no unresolved findings |

## Files

**Create (all in `step-01-hello-world/`):** `package.json`, `package-lock.json`, `tsconfig.json`, `wrangler.jsonc` (or `.toml`, decide in plan), `src/index.ts` (Worker + handler), possibly `src/tools.ts`, `test/` with the concurrency test, `vitest.config.ts`, generated `worker-configuration.d.ts`, `NOTES.md`, later `claude.png`, `chatgpt.png`.
**Must not touch:** `step-01-hello-world/README.md`, root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, `.gitignore`, `.claude/skills/**`, any other step folder, `agentic-engineering/transcripts/**`.
**Never commit:** `node_modules/`, `.wrangler/`, `.dev.vars` (already in `.gitignore`).

## Things that need the learner

- Approve `npm install` (Claude asks first).
- A Cloudflare account; run `wrangler login` in the browser (Claude never sees credentials) and pick/create the `workers.dev` subdomain.
- Approve the deploy (publishes a public URL).
- Add the connector in claude.ai/Claude Desktop and ChatGPT settings; take and crop both screenshots.
- Commit, tag `step-01-done`, push in GitHub Desktop; sync the fork; submit or update the form.
- No defence video this step (first one is at step 4).

## Open questions

1. **ChatGPT plan:** does your ChatGPT account allow custom MCP servers (ChatGPT Plugins / developer mode)? If not, A9 can't be met yet.
2. **Exact package names and versions for MCP SDK v2** and `agents`: to be confirmed from the Cloudflare handler API docs during planning, not guessed.
3. **Vitest pool compatibility:** `@cloudflare/vitest-pool-workers` supports specific Vitest versions; pin a matching pair during planning.
4. **Wrangler config format:** `wrangler.jsonc` (Cloudflare's current default) vs `wrangler.toml`. Recommendation: `jsonc`.
5. **`.dev.vars.example`:** the checklist mentions it, but this step has no secrets. Recommendation: don't create one until a secret exists (step 4); note this in NOTES.md.
6. **`compatibility_date`:** the date scaffolding actually happens (likely 2026-11-29).
7. **Root path `/`:** plain 404 or a one-line hint pointing to `/mcp`? Recommendation: short hint, no HTML.

## Implementation plan (proposed 2026-11-29, waiting for approval)

**Spec approved by the learner 2026-11-29.** Open questions 2–4, 6 and 7 answered below from the Cloudflare handler API page (modified 2026-10-27) and `npm view`; questions 1 and 5 stay with the learner.

### Facts confirmed
- `createMcpHandler` from `agents/mcp/server`; `McpServer` from **`@modelcontextprotocol/server`** (the SDK v2 package; the old `@modelcontextprotocol/sdk` is v1 and not used).
- Signature: `createMcpHandler(factory, options?)`. It takes the **factory**, not a server. Route defaults to `/mcp`. Default `legacy: "stateless"`: GET/DELETE return 405, no session ID.
- Tools are registered with `server.registerTool(name, { description, inputSchema, ... }, handler)`, with a Zod schema.
- `agents@0.34.1` pins its peer `@modelcontextprotocol/server` to **exactly 2.4.0**. The docs page shows 2.3.1 but says to use the version your `agents` release requires, so 2.4.0.
- `@cloudflare/vitest-pool-workers@0.23.0` needs **Vitest ^4.1**, so Vitest 4.1.12, not the newer 5.x.

### Exact pins
| Package | Version | Why |
| --- | --- | --- |
| `agents` | 0.34.1 | latest; provides `createMcpHandler` |
| `@modelcontextprotocol/server` | 2.4.0 | exact peer of agents 0.34.1 |
| `zod` | 4.6.7 | latest; agents and the SDK need ^4 |
| `wrangler` (dev) | 4.169.1 | latest; local, not global |
| `typescript` (dev) | 7.0.2 | TypeScript 7, type-check only |
| `@types/node` (dev) | latest 24.x | matches Node 24 |
| `vitest` (dev) | 4.1.12 | the version the Workers pool supports |
| `@cloudflare/vitest-pool-workers` (dev) | 0.23.0 | runs tests inside the Workers runtime |

### File layout (`step-01-hello-world/`)
| File | Purpose |
| --- | --- |
| `package.json` | pins above; scripts `dev` (`wrangler dev`), `deploy` (`wrangler deploy`), `typecheck` (`wrangler types && tsc`), `test` (`vitest run`) |
| `wrangler.jsonc` | `name: "learn-mcp-step-01"`, `main: "src/index.ts"`, `compatibility_date: "2026-11-29"`, no flags, no bindings |
| `tsconfig.json` | strict, `noEmit`, `moduleResolution: "bundler"`, `isolatedModules`, `types: ["./worker-configuration.d.ts", "node"]` |
| `worker-configuration.d.ts` | generated by `wrangler types`, committed so the type-check is reproducible |
| `src/index.ts` | Worker entry: `const handler = createMcpHandler(createServer)` **at module level**; `fetch` sends `/mcp` to it, `/` returns a one-line text hint, anything else 404 |
| `src/server.ts` | `createServer()` factory: a new `McpServer` per request, registers `greet` and `get_time` (schemas, descriptions, annotations, `outputSchema`, `structuredContent` + text) |
| `vitest.config.ts` | Workers pool pointing at `wrangler.jsonc` |
| `test/stateless.test.ts` | 20 concurrent `tools/call` POSTs to `/mcp` via the pool's worker fetch, each with a different name; assert each reply has its own name. Also: invalid timezone gives `isError`, empty name is rejected |
| `NOTES.md` | live URL first, then run/test/deploy and the statelessness explanation (written at the end) |

### Order of work
1. **Ask you**, then run one `npm install` with the exact pins (Claude does not install without your yes).
2. Write the files above; `npm run typecheck`.
3. `npm test` through the `step-test-runner` subagent.
4. `npm run dev`; you open the MCP Inspector against `http://localhost:8787/mcp` (`npx @modelcontextprotocol/inspector` downloads it: ask first); list tools, call both.
5. Pause. Deploy only after you log in (`npx wrangler login` in your browser) and approve `npm run deploy`.
6. Connectors and screenshots (you), `NOTES.md`, `/step-verify 01`, `/step-review 01`, fixes.
7. You commit, tag `step-01-done`, push.

### Risks
- **Test runtime date:** the pool bundles an older workerd (2026-08-15 build) than our `compatibility_date` (2026-11-29). It may warn or refuse; fix by overriding the compatibility date in `vitest.config.ts` for tests only, never in the deploy config.
- **Request shape in the test:** a stateless 2026-07-28 request carries version and capabilities per request. The exact headers and `_meta` the SDK expects are confirmed from the installed SDK's types and tests, not guessed.
- **TypeScript 7 + `wrangler types`:** new combination; if `tsc` rejects generated types, report it instead of loosening `strict`.
- **build-mcp-server skill:** used for the deployment-model and tool-design guidance. Its Cloudflare reference shows the deprecated `McpAgent`, which we ignore (AGENTS.md). I did not fetch the skill's suggested `claude.com/docs/llms-full.txt`; its connector review criteria matter more at step 18.

## Decisions

_(filled during the build: one line per important decision and why)_

- **2026-12-01 `compatibility_date: "2026-12-01"`** – the day the project was scaffolded (the plan said 2026-11-29; the build started later).
- **Handler at module level, factory per request** – `createMcpHandler(createServer, { route: "/mcp" })` runs once; `createServer()` builds a new `McpServer` for every request, so no caller's data can reach another caller.
- **Default `legacy: "stateless"` kept** – 2026-07-28 clients use the modern path; older 2025-era clients still work statelessly. `reject` would lock those clients out for no gain.
- **`z.object(...)` schemas, not raw shapes** – the raw-shape `registerTool` overload is marked deprecated in SDK 2.4.0.
- **`outputSchema` on both tools** – the SDK validates `structuredContent` against it, and clients learn the result shape up front.
- **Invalid timezone gives `isError: true`, not a throw** – the model gets a message it can recover from ("Use an IANA name such as…").
- **`/` returns a one-line text hint; other paths 404** – helps a human who opens the URL in a browser; no HTML.
- **`worker-configuration.d.ts` committed** – the type-check is reproducible without rerunning `wrangler types`.
- **Verified locally (wrangler dev + a probe script):** `tools/list` shows both tools and their annotations. `greet` and `get_time` return structured content plus text. Unknown timezone, blank name and 101-character name each give a clear `isError` message. Unknown tool gives `-32602 Tool nope not found`. `GET /mcp` gives 405.
- **Request shape learned for the test:** a 2026-07-28 request needs `MCP-Protocol-Version: 2026-07-28`, an `Mcp-Method` header (plus `Mcp-Name` for `tools/call`), and `params._meta` with `io.modelcontextprotocol/protocolVersion`, `clientCapabilities` and `clientInfo`.
- **Test package swapped to `@cloudflare/vitest-plugin@1.10.2` (learner approved, 2026-12-01)** – `@cloudflare/vitest-pool-workers@0.23.0` is deprecated (renamed), and all 6 high-severity `npm audit` findings came from its bundled old wrangler, miniflare and zod. After the swap: `npm audit` reports 0 vulnerabilities.
- **Tests call the Worker through `exports.default.fetch` from `cloudflare:workers`** – the plugin marks the older `SELF` from `cloudflare:test` deprecated.
- **2026-12-06 deployed** to `https://learn-mcp-step-01.sajid0875-mcp.workers.dev/mcp` (workers.dev subdomain registered by the learner). Login used `wrangler login --device`, because the browser could not reach the localhost callback.
- **Review fixes (learner approved):** `name` rejects control characters and `timezone` allows only IANA characters, because both are echoed back to the model. Friendly messages on the timezone limits, and a comment on the double `/mcp` check. Two tests added (9 in all).
- **Dev tools patched:** a new `ws` advisory (4 high, dev-only) was fixed by `wrangler` 4.171.0 and `@cloudflare/vitest-plugin` 1.10.3; `npm audit` reports 0.
