# Spec: Step 04 – Authorization with Better Auth and D1 (sign-in, companies and roles, per-user notes)

**Status:** approved with the recommended answers to every open question (2026-12-07); built, reviewed and deployed (version 943f543f). Client sign-in tests, screenshots and the defence video are the learner's.
**Sources:** `step-04-auth/README.md`; AGENTS.md (Tech stack, Copying a step, Multi-tenancy, Coding conventions, Working in a step); `step-03-resources-and-prompts/NOTES.md` and its code; `agentic-engineering/specs/step-03-resources-and-prompts.md`; installed types of `agents` 0.34.1 (`createMcpHandler`, `getMcpAuthContext`) and `@modelcontextprotocol/server` 2.4.0 (`McpHandlerRequestOptions.authInfo`); `npm view` for the current Better Auth versions (all 1.7.30 today).

## Problem statement

Stockroom sells to companies, not individuals. Each customer company's staff must sign in before using the connector and see only their own notes, and admins need more rights than members. Bigger prospects already ask about signing in with their company accounts (SSO), so the auth server we pick must support it later without a rewrite.

## Functional requirements

1. **Copy step 03** into `step-04-auth/` by AGENTS.md "Copying a step": source and config only (skip `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars` and the step 03 screenshots). Rename the Worker, package and server name to step 04, and set `compatibility_date` to 2026-12-07. Create a **new KV namespace** `learn-mcp-step-04-notes`. Run `npm install`, then confirm typecheck and tests pass before any auth change.
2. **D1 auth database** `learn-mcp-step-04-auth`, bound as `AUTH_DB`, holding Better Auth's tables only.
3. **Better Auth in the Worker**, built per request from `env` (no instance or state kept between requests), with these plugins:
   - `mcp()` from `@better-auth/mcp`, which is the OAuth authorization server. No separate `oauthProvider()`.
   - `cimd()` from `@better-auth/cimd`, for Client ID Metadata Documents (the preferred client registration).
   - `jwt()` from `better-auth/plugins`, so access tokens can be checked against the JWKS.
   - `organization()`, with roles `member` and `admin`. On a user's first sign-in, create a personal company with that user as `admin`.
   - Dynamic Client Registration stays on only as the fallback the spec still allows.
4. **Schema** generated with Better Auth's CLI (`npx auth generate`, the `auth` package) once the plugins are set. The migrations are committed in the step and applied to local and remote D1.
5. **Discovery metadata**: `/.well-known/oauth-protected-resource` (resource = the `/mcp` URL, naming the auth server) and the authorization server metadata (`/.well-known/oauth-authorization-server`, plus OpenID metadata if `mcp()` serves it), as the MCP 2026-07-28 authorization spec requires.
6. **Sign-in and consent pages**: the minimum the OAuth flow needs, served by the same Worker. The sign-in method is open question 1.
7. **Protect `/mcp`**:
   - With no token or a bad one, return **401** with `WWW-Authenticate: Bearer resource_metadata="<…/.well-known/oauth-protected-resource>"`.
   - With a valid token, check its signature, issuer, **audience (this server's `/mcp` resource)** and expiry.
   - Resolve the identity once per request: `userId` from the token subject, and `orgId` (the company chosen at connect time) from the token.
   - Look up the **role** in the D1 membership table on every request. No membership means 403.
   - Pass the identity to tools through the handler's per-request `authInfo` (`mcpHandler.fetch(request, { authInfo })`) or `getMcpAuthContext()`. Settle which in planning. Never from tool arguments.
8. **Per-user notes**:
   - Every KV key becomes `org:<orgId>:user:<userId>:note:<noteId>`, built by one helper from the verified identity.
   - `list_notes` lists only that prefix. `get_note` and `delete_note` can't reach another user's note, even with its ID.
   - The `note://{id}` resources and the `summarize_notes` prompt keep working, scoped to the caller (open question 4).
9. **`list_company_members`**: admin-only, read-only. It lists the members of the caller's company from D1 and returns a clear 403-style error for a member.
10. **Tests** (Workers runtime, local KV and D1, no real accounts):
    - 401 and its discovery header
    - token audience, expiry and signature refusals
    - user A can't list, read or delete user B's note (same company and across companies)
    - a member gets the 403-style error from `list_company_members`, and an admin gets the list
    - role removed or demoted in D1 takes effect on the next call
    - the step 02 and 03 tests still pass under auth
    - the CIMD fetch rule (requirement 12) if we write our own fetcher
11. **Secrets and config**:
    - `BETTER_AUTH_SECRET` is set with `wrangler secret put`.
    - `BETTER_AUTH_URL` (the Worker URL) goes in `vars`.
    - `.dev.vars.example` holds placeholders. `.dev.vars` is never committed or read by Claude.
12. **Security review** (README prompt 8): token validation, redirect URIs (exact match, https only, apart from localhost for dev), secret handling, CORS and Origin. If we write our own CIMD fetcher, it refuses 301, 302, 303, 307 and 308, lets 304 through, and has one test per case.
13. **Deploy** as `learn-mcp-step-04`, apply the remote D1 migrations, and write a checklist for connecting and signing in from claude.ai, Claude Desktop and ChatGPT.
14. **`NOTES.md`**:
    - starts with the live `/mcp` URL
    - explains the flow (401 → discovery → CIMD or DCR → sign-in → token → identity → role)
    - says which registration Claude and ChatGPT used, seen in `wrangler tail` or D1
    - covers the tenant-isolation decisions and the defence video link
    - ends with the learner's Reflection
    - optionally covers SSO and Enterprise-Managed Authorization (README prompt 9)

## Inputs and outputs

**HTTP endpoints (new)**

| Path | Returns |
| --- | --- |
| `GET /.well-known/oauth-protected-resource` (and the `/mcp`-suffixed form) | JSON: `resource`, `authorization_servers`, `bearer_methods_supported` |
| `GET /.well-known/oauth-authorization-server` | Authorization server metadata from `mcp()`: authorize, token, JWKS and registration endpoints, `client_id_metadata_document_supported: true` |
| `/api/auth/*` | Better Auth's routes (authorize, token, JWKS, sign-in, register fallback) |
| Sign-in and consent pages | Minimal HTML forms (method decided in open question 1) |
| `POST /mcp` with no or invalid token | 401, `WWW-Authenticate` with `resource_metadata`, a short JSON error |
| `POST /mcp` valid | Same MCP behaviour as step 03, scoped to the caller |

**Tools**
- **Unchanged:** `list_notes`, `get_note`, `create_note`, `delete_note` keep their schemas, structured content, text summary and annotations. Only the storage scope changes.
- **No new inputs:** no tool takes a user, company or role.

| Tool | Input | Output |
| --- | --- | --- |
| `list_company_members` (new) | `z.object({ limit: z.number().int().min(1).max(100).default(50), cursor: z.string().max(200).optional() })` | `structuredContent: { members: [{ userId, name, email, role, joinedAt }], nextCursor? }` plus a text summary ("3 members in <company>: …"). Annotations: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`. A member gets `isError: true` with "Only company admins can list members. Ask an admin of <company>." |

**Resources and prompt:** `note://{id}` lists and reads only the caller's notes. `summarize_notes` is unchanged; it only builds a message, so it needs no data access.

## Constraints

- **Pins from step 03:**
  - `agents` 0.34.1, `@modelcontextprotocol/server` 2.4.0, `zod` 4.6.7
  - `typescript` 7.0.2, `wrangler` 4.171.0, `vitest` 4.1.12
  - `@cloudflare/vitest-plugin` 1.10.3, `@types/node` 24.19.4
- **New packages (installing them needs your OK):**
  - `better-auth` 1.7.30, `@better-auth/mcp` 1.7.30, `@better-auth/cimd` 1.7.30
  - `auth` 1.7.30 (the CLI, dev only)
  - `@better-auth/sso` 1.7.30 only if you do the optional SSO prompt
  - possibly a D1 adapter if Better Auth's built-in D1 support doesn't cover it (checked in planning)
- **Handler:** stateless `createMcpHandler` from `agents/mcp/server`, created once at module level, with a fresh `McpServer` per request. Never `McpAgent`.
- **Worker:** `learn-mcp-step-04`, `compatibility_date` 2026-12-07, no `nodejs_compat` flag.
- **Zod:** if the bundle hits `ZodLazy is not a constructor` (two Zod copies), alias `zod/v4` to `zod` in the wrangler config and record why in Decisions.
- **Spec 2026-07-28:**
  - the server is an OAuth resource server, and CIMD is preferred over DCR
  - no `initialize` handshake, sessions, Sampling, Roots, Logging or HTTP+SSE
  - the token goes only in the `Authorization` header, never in a query string
- **Portability:** standard MCP and OAuth only, with no client-specific APIs.
- **State:** nothing in Worker memory between requests. Auth data lives only in D1, and notes stay in KV.
- **Bindings and accounts:**
  - KV `NOTES` (new namespace), D1 `AUTH_DB` (new)
  - your Cloudflare account, already logged in with `wrangler login --device`
  - Claude, and ChatGPT Plus, for the client tests
  - no Neon yet
- **The Origin guard from step 03 is kept:** localhost, chatgpt.com and chat.openai.com are allowed, never `*`.

## Tenant isolation and security

- **Where the company comes from.** The verified token's company, chosen when the user connects. No switch-company tool, and no tool, resource or prompt takes a company or user ID.
- **Role.** Re-read from the D1 membership table on every request, so removal or demotion takes effect on the next call. A user with no membership in the token's company gets a 403 before any tool runs.
- **Names.** KV keys are `org:<orgId>:user:<userId>:note:<noteId>`, built by one helper. Listing always uses that prefix, and a note ID is still checked as a UUID, so input can't widen the prefix.
- **No RLS yet.** It arrives in step 6, with Neon.
- **No elicitation yet.** `delete_note` keeps its step 02 behaviour; confirmations arrive in step 16.
- **Caching.** Results that depend on the caller (`resources/list`, `resources/read`, `list_notes`) carry `cacheScope: "private"` if SDK 2.4.0 exposes it (checked in planning; noted if it doesn't).
- **Notifications.** The in-memory notify bus can't target one company, so a `list_changed` would reach other companies' listeners on the same isolate. It carries no data, but it signals activity (open question 5).
- **Tokens.** The audience must be this server's `/mcp`, and tokens from other resources are refused. Tokens are short-lived and never logged.
- **Secrets, by name only:**
  - `BETTER_AUTH_SECRET` is a Wrangler secret, plus a local `.dev.vars` you create yourself.
  - `BETTER_AUTH_URL` is not secret and goes in `vars`.
  - If you pick GitHub sign-in: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
- **Redirect URIs** match exactly. A CIMD document is fetched over https only, with a size and time limit, and redirects are refused.
- **Public sign-up.** Anyone can create an account (bootcamp scope). Each user still only sees their own company's data. Stated in NOTES.

## Edge cases and error handling

| Case | Result |
| --- | --- |
| No `Authorization` header, or a wrong scheme | 401 with the discovery `WWW-Authenticate`, no stack trace |
| Expired, bad signature, wrong issuer or wrong audience | 401 `invalid_token` (same header), with the reason in the error description |
| Valid token, user removed from the company | 403 "You are no longer a member of this company. Reconnect the connector." |
| Valid token, no company in the token | 403 telling the user to reconnect and pick a company |
| Member calls `list_company_members` | Tool error (`isError: true`), 403-style message, no data |
| User guesses another user's note ID | Same "No note with id …" as a missing note, so it can't reveal that the note exists |
| D1 unavailable during the role lookup | 503-style recoverable error ("Sign-in check is unavailable right now, try again"), never fail-open |
| KV unavailable | Step 02/03 storage errors, unchanged |
| ChatGPT's CIMD fetch gets a bot-check 403 locally | Expected. Test ChatGPT only on the deployed URL (README tip) |
| First sign-in creates a company | One personal company per user, created once (no duplicate on a retry) |
| Over the free plan's 10 D1 databases | Stop and show the options in `docs/costs-and-cleanup.md` |

## Acceptance criteria

| Checklist or testing item | Proof |
| --- | --- |
| Fork synced with the bootcamp repo | GitHub shows "not behind panaversity/learn-mcp:main" (you check) |
| All code in `step-04-auth/` and pushed | `git status` clean after your commit; the folder is on github.com (you push) |
| No secrets committed | `git ls-files step-04-auth \| grep -E '\.dev\.vars$\|\.env'` prints nothing; `.dev.vars.example` has placeholders only; `grep -rn "BETTER_AUTH_SECRET=" step-04-auth --exclude=.dev.vars` shows only the example |
| Typecheck and tests | `npm run typecheck` and `npm test` pass in `step-04-auth/`, including the auth, isolation and role tests in FR 10 |
| Deployed, `/mcp` works | `curl -i -X POST <url>/mcp` gives 401 with `resource_metadata`; `curl <url>/.well-known/oauth-protected-resource` gives JSON; the Inspector signs in and lists tools |
| Works in claude.ai or Claude Desktop | Connector added with no secret, sign-in completes, `create_note` then `list_notes` shows only your notes → `claude.png` |
| Works in ChatGPT | Same, in ChatGPT Plugins → `chatgpt.png`. **Risk:** steps 02 and 03 are still rejected by ChatGPT (open question 6) |
| Project defence (milestone) | Video link in NOTES.md (you record it) |
| Screenshots | `claude.png` and `chatgpt.png` in `step-04-auth/`, showing sign-in and own notes |
| NOTES.md starts with the live URL | First line `Live MCP URL: https://learn-mcp-step-04.<subdomain>.workers.dev/mcp` |
| Reflection | Last three lines of NOTES.md, written by you |
| Tag `step-04-done` pushed | In GitHub Desktop (you) |
| Form | Updated with step 04 and its URL (you) |
| Testing targets | claude.ai, Claude Desktop and ChatGPT, each recorded in NOTES.md as passed or not verified |
| Reviews | `/step-verify 04` and `/step-review 04` run, findings fixed or listed |

## Files

**Create, in `step-04-auth/`:**
- copied from step 03: `package.json`, lockfile, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`, `worker-configuration.d.ts` (regenerated), and `src/` and `test/` (adapted)
- new: `src/auth.ts` (Better Auth factory), `src/identity.ts` (token check, role lookup, identity type), `src/members.ts` (or the tool inside `server.ts`), sign-in and consent page handlers
- migrations from `npx auth generate` (e.g. `migrations/0001_better_auth.sql`)
- `.dev.vars.example`
- tests: `test/auth.test.ts`, `test/isolation.test.ts`, `test/roles.test.ts`, and `test/cimd-fetch.test.ts` if we write our own fetcher
- `NOTES.md`

**Change, outside the step:** `agentic-engineering/DEVELOPMENT_LOG.md` (session entry) and this spec (Decisions).

**Never touch:**
- `step-04-auth/README.md`, root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, `.claude/skills/**`, `transcripts/`
- any `.dev.vars` or `.env`
- the step 01–03 folders, apart from your own pending step 02 and 03 ChatGPT-fix changes, which stay as they are for you to commit

## Things that need the learner

- **Approve installs:** `npm install` of the Better Auth packages listed above.
- **Approve resource creation:**
  - `wrangler kv namespace create learn-mcp-step-04-notes`
  - `wrangler d1 create learn-mcp-step-04-auth`
  - applying the D1 migrations (local, then remote)
- **Make secrets:** create your local `.dev.vars` from `.dev.vars.example` (generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32` in your own terminal), then approve `wrangler secret put BETTER_AUTH_SECRET`.
- **Approve the deploy:** `npm run deploy`.
- **Sign in yourself:** in the Inspector, Claude and ChatGPT. Claude never types passwords. To test admin against member live, you'd use a second account (open question 2).
- **Your evidence:** screenshots, the defence video, the Reflection, then commit, tag `step-04-done`, push and update the form.
- **Still pending from step 03:** commit the ChatGPT-fix changes, tag `step-02-done-v2` and `step-03-done-v2`.

## Open questions

1. **Sign-in method.** Recommended: **email and password**. It needs no outside account and no extra secrets, email verification is off for test accounts, and a minimal sign-in/sign-up page is served by the Worker. The alternative is GitHub sign-in, which needs a GitHub OAuth app and two more secrets.
2. **Testing admin against member.** Automated tests seed D1 with an admin and a member directly. For a live demo: the first user is admin of their personal company, and a second account is added as `member` by an admin-only invite, or by a one-off local D1 insert you run. Recommended: tests only, plus a NOTES line on the live demo; no invite UI in this step.
3. **Company in the token.** Better Auth's `mcp()` may not put the active organization in the access token by itself. Planning checks whether it does; if not, we add an `org_id` claim at consent from the session's active organization (the personal company by default). Never take it from a header or argument.
4. **Keep the resources and the prompt?** Recommended: keep both, scoped per user (the README says "the notes server from steps 2 and 3").
5. **`list_changed` across companies.** Recommended: turn resource `listChanged` off in this step (capability `false`, no `notify` call), because the in-memory bus can't target one company. Per-company delivery comes with Events in step 15. The alternative is to keep it and accept a content-free activity signal across companies.
6. **ChatGPT is still rejecting the step 02 and 03 connectors** ("Some app settings were rejected"), and the cause is unknown. Step 04 adds OAuth, which ChatGPT's form treats differently, so it may pass or fail for its own reasons. If it still fails, we record evidence (`wrangler tail`) in NOTES and you ask in the bootcamp issues.
7. **Old notes.** The step 02/03 notes in the shared namespace don't carry over (new namespace, new key format). Recommended: accept that; it's test data.
8. **Optional SSO and Enterprise-Managed Authorization (prompt 9).** Recommended: skip SSO (it needs an Okta or Entra developer account), but write the Enterprise-Managed Authorization comparison in NOTES. Your call.

## Decisions

- **Open questions:** all 8 answered as recommended (email/password; admin vs member tested in automated tests only; `org_id` added at consent; resources and prompt kept per user; resource `listChanged` off; ChatGPT risk recorded; old notes not migrated; SSO skipped, EMA written up in NOTES).
- **Company in the token:** Better Auth's `mcp()` does not add the organization by itself. `postLogin.consentReferenceId` returns the session's active company (checked against `member`), the provider stores it as the consent's and tokens' `referenceId`, and `customAccessTokenClaims` writes it as `org_id`. `postLogin.shouldRedirect` is always false (there is no company picker).
- **Identity to tools:** `requireMcpAuth` verifies the token, `resolveIdentity` reads the membership, role and client from D1, and `mcpHandler.fetch(request, { authInfo })` passes the identity in `authInfo.extra`. The factory `createMcpHandler((ctx) => createServer(identityFrom(ctx.authInfo)))` builds one server per user per request. We chose this over `getMcpAuthContext()`, because the handler-level `authContext` is static.
- **D1 adapter:** none is needed. Better Auth detects a D1 binding (`batch`/`exec`/`prepare`) and uses its own D1 Kysely dialect.
- **Schema generation:** `npx auth generate` needs a SQLite database to inspect, so `auth.cli.ts` passes an in-memory `node:sqlite` database. `getPlatformProxy` failed to load under the CLI.
- **Our own CIMD fetcher:** the plugin requires one. Workers can't pin DNS, so it enforces https, port 443, no IP literals, no localhost and no redirects (304 passes), and it keeps the plugin's headers and signal.
- **Rate limits** are stored in D1 and keyed on `cf-connecting-ip`, so no counters live in Worker memory.
- **`resourceSeedScope: "process"`:** per isolate, it remembers only that the configured `/mcp` resource row exists (config values, no user data). This avoids a D1 read on every request.
- **No `ZodLazy` workaround needed:** Wrangler's esbuild bundle starts cleanly (`wrangler dev`, deploy).
- **Tests mint tokens two ways:** through the real OAuth flow (DCR client, sign-up, authorize, consent, token), and with `auth.api.signJWT`, using the server's own key, for refusals and cross-company cases.
- **Review fixes (`/step-review 04`, 0 blockers):**
  - The consent page is now rendered on the server from the stored client: name, return host, CIMD-verified vs self-registered, and company.
  - The personal company is created at consent if sign-up failed to make one.
  - `/mcp` refuses tokens of a deleted or disabled client.
  - Invitations need a verified email, so they are off.
  - New migration 0002: a unique index on `member(organizationId, userId)`.
  - New tests: 503 with Retry-After, the Basic scheme, the session JWT refused, cross-origin sign-in and consent refused, consent escaping, the lazy company, invitations blocked, `toRole`.
  - Tidy-ups: the `authFor` helper and comment fixes.
  - Dropped: removing the "duplicate" `Env` declaration. The global `Env` does not extend `Cloudflare.Env`, so both declarations are needed.
- **Localhost kept in the live Origin allowlist** on purpose, for the MCP Inspector against the deployed server.
