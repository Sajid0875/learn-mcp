Live MCP URL: https://learn-mcp-step-01.sajid0875-mcp.workers.dev/mcp

# Step 01 notes: Hello World MCP server

## What I built

A minimal remote MCP server for Stockroom, running on Cloudflare Workers and served over Streamable HTTP at `/mcp`. It has two tools:

| Tool | Input | What it returns |
| --- | --- | --- |
| `greet` | `name` (required, 1–100 characters, no control characters) | A greeting, e.g. "Hello, Sajid! Welcome to Stockroom." |
| `get_time` | `timezone` (optional IANA name, defaults to `UTC`) | The current date and time in that timezone |

Both tools are read-only (annotations say so), validate their input with Zod, and return structured content plus a short text summary. Input that gets echoed back to the model is restricted: names can't contain hidden newlines or other control characters, and timezones may only use the characters IANA names use. An unknown timezone such as `Mars/Base` returns a clear error the model can recover from, instead of crashing.

It works in Claude (`claude.png`) and ChatGPT (`chatgpt.png`).

## Files

- `src/index.ts`: the Worker entry. Creates the MCP handler once, sends `/mcp` to it, returns a short hint at `/` and 404 elsewhere.
- `src/server.ts`: `createServer()`, which builds a new `McpServer` and registers the two tools.
- `test/stateless.test.ts`: tests that run inside the Workers runtime.
- `wrangler.jsonc`: Worker name `learn-mcp-step-01`, `compatibility_date` 2026-12-01, no `nodejs_compat` flag.

## Why the server keeps no state

`createMcpHandler(createServer)` is created once at module level, but it calls `createServer()` for **every request**, so each request gets its own fresh `McpServer`. The 2026-07-28 MCP spec has no sessions and no handshake: each request carries its protocol version and client capabilities in `_meta`, so any copy of the Worker can answer any request.

If the `McpServer` were created once at module level instead, every request that one Worker instance handles would share a single server object. Two users calling at the same time could then step on each other's request handling, and anything stored on it would leak between users. Cloudflare can also run many copies of a Worker or restart them at any time, so memory is not a safe place for data anyway. Anything that must last between calls belongs in a store (KV, D1, Neon, a Durable Object). The concurrency test proves this: 20 simultaneous `greet` calls with different names each get their own name back.

## Run, test, deploy

From inside `step-01-hello-world/`:

```bash
npm install          # install pinned dependencies
npm run dev          # local server at http://localhost:8787/mcp
npm run typecheck    # wrangler types && tsc
npm test             # Vitest in the Workers runtime (9 tests)
npm run deploy       # wrangler deploy (needs `npx wrangler login` first)
```

To inspect locally: run `npx @modelcontextprotocol/inspector`, choose **Streamable HTTP**, and connect to `http://localhost:8787/mcp`.

## Choices I made

- Stateless `createMcpHandler` from `agents/mcp/server` with MCP SDK v2 (`@modelcontextprotocol/server` 2.4.0, the exact version `agents` 0.34.1 requires), not the deprecated `McpAgent`.
- Kept the default `legacy: "stateless"` mode, so older (2025-era) MCP clients still work alongside 2026-07-28 clients.
- `outputSchema` on both tools, so clients know the result shape and the SDK checks it.
- Tests use `@cloudflare/vitest-plugin`, the renamed successor of `@cloudflare/vitest-pool-workers`. The old package is deprecated and brought in 6 high-severity audit findings.
- On 6 December a new `ws` advisory flagged the local dev tools (not the deployed Worker); updating to `wrangler` 4.171.0 and `@cloudflare/vitest-plugin` 1.10.3 fixed it. `npm audit` reports 0.
- No `.dev.vars.example`: this step has no secrets. One will be added when the first secret appears (step 4).

## Verified

- `npm run typecheck` passes (TypeScript 7.0.2) and `npm test` passes 9/9.
- MCP Inspector against the local server: both tools listed and called.
- Live URL: `tools/list`, `greet`, `get_time` and the validation errors (newline in a name, bad timezone characters, unknown timezone) all answer correctly.
- Two read-only reviews (security, MCP quality): no high or medium findings; their small suggestions are applied.
- Connected and called from claude.ai and ChatGPT (screenshots in this folder).
