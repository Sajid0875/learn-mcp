Live MCP URL: https://learn-mcp-step-04.sajid0875-mcp.workers.dev/mcp

# Step 04 notes: Authorization with Better Auth and D1

## What I built

The step 03 notes server, now behind sign-in.

- **Sign-in server:** Better Auth runs inside the same Worker as the OAuth authorization server, using the `mcp()`, `cimd()`, `jwt()` and `organization()` plugins.
- **Auth data:** users, sessions, OAuth clients, consents, signing keys, companies and memberships live in D1 (`learn-mcp-step-04-auth`), and only there.
- **Notes:** notes stay in Workers KV, in this step's own namespace (`learn-mcp-step-04-notes`). Every key is `org:<orgId>:user:<userId>:note:<noteId>`.
- **Companies and roles:** every user belongs to a company with the role `admin` or `member`. The first sign-in creates a personal company, with the new user as its admin.
- **New tool:** `list_company_members` is admin-only and read-only. It gives a member a clear 403-style error with no data.
- **Pages:** the Worker serves its own sign-in page (email and password) and consent page.

## The flow, from "Add connector" to a tool call

1. The client calls `POST /mcp` with no token. The server answers **401** with the header `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
2. The client reads that **protected-resource metadata** (resource = this `/mcp` URL, authorization server = `.../api/auth`). It then reads the **authorization-server metadata** at `/.well-known/oauth-authorization-server/api/auth`, which advertises `client_id_metadata_document_supported: true`.
3. **Client registration.** A client with a Client ID Metadata Document uses an https URL as its `client_id`, and our server fetches that document (CIMD, the preferred way). Other clients register themselves at `/api/auth/oauth2/register` (DCR, which the spec deprecates but still allows).
4. The browser goes to `/api/auth/oauth2/authorize`, then to **`/sign-in`** (sign in or create an account), then to **`/consent`**. The consent page shows the app's stored name, where it will send you back, whether its identity was verified, and the company it will act in.
5. On **Allow**, the client gets a code and swaps it for an **access token**: a JWT signed with this server's own key. Its claims:
   - `aud` is this `/mcp` URL.
   - `sub` is the user.
   - `org_id` is the company chosen at consent.
   - `azp` is the app.
6. On every `/mcp` request the server:
   - checks the signature, issuer, audience and expiry (`requireMcpAuth`);
   - checks that the app still exists and isn't disabled;
   - re-reads the user's membership and role in D1 (removal or demotion counts on the next call; if D1 can't be reached the answer is 503, never "let it through");
   - builds a fresh MCP server for that one user and company.

Which registration each client used:
- **Claude (claude.ai): CIMD.** The consent page said "Identified by claude.ai", and that line only appears for a client whose metadata document our server fetched.
- **ChatGPT:** not checked yet.

## Tenant-isolation decisions (for the defence video)

- **The company comes only from the verified token.** At consent, `consentReferenceId` picks the session's active company (checked against the membership table) and stores it with the consent. `customAccessTokenClaims` writes it into the token as `org_id`. No tool, resource or prompt takes a user or company ID, and there is no switch-company tool.
- **The role is re-checked on every request** from D1, not trusted from the token. Tests show that promotion, demotion and removal each take effect on the next call with the same token.
- **One helper builds every KV key** from the verified owner, and listing uses that prefix. A note ID must be a UUID, so input can't change the prefix. Another user's note ID gets the same "No note with id …" answer as a missing note, so it doesn't reveal that the note exists.
- **Results that depend on the caller are private.** `tools/list`, `resources/list`, `resources/read` and the others carry `cacheScope: "private"`.
- **Resource list-changed notifications are off.** In step 03 they went out on an in-memory bus inside one Worker copy, which can't target one company, so another company's listener would learn that someone was active. Events in step 15 bring per-company delivery back.
- **Invitations are off.** Accepting one needs a verified email, and this server sends none. Otherwise anyone could sign up with an invited address and join that company. A test proves it.

## Security decisions

- **Tokens:** only the `Authorization` header counts; a token in the URL gets a 401 (tested). Access tokens last 1 hour (Better Auth's default). Revoking consent doesn't cut off a token that was already issued, but disabling the app does, on the next call.
- **CIMD fetcher (`src/cimd-fetch.ts`):** fetches https only, on port 443, with no credentials in the URL, and never to IP literals or localhost. It refuses 301, 302, 303, 307 and 308, lets 304 through for revalidation, and keeps the plugin's If-None-Match header and timeout. There is one test per case.
- **Open registration (DCR):** anyone can register an app. That is why the consent page shows the app's stored details and warns, in red, that a self-registered app's name is not verified.
- **Pages:** values go in through server-side HTML escaping (tested with an app named `<img onerror=…>`). Each response gets a nonce CSP, `frame-ancestors 'none'` (no clickjacking), `no-store` and `no-referrer`. Better Auth refuses a sign-in or consent POST from another website (tested).
- **CORS:** `*` without cookies, only on the public discovery, token, register and JWKS endpoints. `/mcp` keeps the step 03 Origin allowlist: localhost, chatgpt.com and chat.openai.com. Localhost is kept on the live server on purpose, for the MCP Inspector.
- **Secrets:** `BETTER_AUTH_SECRET` is a Wrangler secret, generated and piped straight into `wrangler secret put`, so it was never printed or saved. `.dev.vars.example` has placeholders only. `BETTER_AUTH_URL` is not a secret, so it lives in `vars`.
- **Rate limits** are counted in D1, per `cf-connecting-ip`, so they hold across Worker copies.
- **Public sign-up:** anyone can create an account (bootcamp scope), and each account only ever sees its own notes. Email verification is off because the server sends no email. A client-ready server would turn it on.

## SSO and Enterprise-Managed Authorization (optional prompt 9: notes only, nothing built)

- **SSO** (`@better-auth/sso`) changes *how a person proves who they are*. Instead of our email-and-password page, they sign in at their company's identity provider (Okta, Entra ID) over OIDC or SAML. The connector flow above stays the same: the person still sees our consent page, and we still issue our own token and decide roles ourselves. I skipped it because it needs an Okta or Entra developer account.
- **Enterprise-Managed Authorization** changes *who decides that an app may connect*. The company's identity provider hands the AI app a signed pass (an ID-JAG), and the app trades it at our token endpoint for an ordinary access token. Nobody clicks consent, because an admin decided once for all staff. To accept one, our server would have to:
  1. check the ID-JAG's signature against the provider's published keys, plus its issuer, audience (us) and expiry;
  2. map its subject (and email, for existing accounts) to a user and a company;
  3. issue our own short-lived token with that `org_id`, re-checking membership as usual.
- **Status:** Better Auth 1.7.30 has no ID-JAG grant that I could find in the installed `mcp` and `oauth-provider` packages, so per the prompt I built nothing.

## Run, test, deploy

```bash
npm install
cp .dev.vars.example .dev.vars    # then put your own secret in it: openssl rand -base64 32
npm run db:migrate:local
npm run dev                       # http://localhost:8787/mcp
npm run typecheck
npm test                          # 86 tests in the Workers runtime (local KV and D1)
npm run db:migrate:remote         # once per new migration
npm run deploy
```

To regenerate the schema after changing Better Auth's plugins, run `npm run auth:generate`. It writes `migrations/0001_better_auth.sql` from `auth.cli.ts`, which uses an in-memory SQLite database and never the real one.

## Connect and sign in: checklist

**claude.ai or Claude Desktop**
1. Go to Settings → Connectors → Add custom connector. Use the URL above and leave the OAuth fields empty.
2. A browser window opens at `/sign-in`. Choose **Create an account**, then **Allow** on the consent page. Check that it names Claude and your company.
3. In a chat, ask it to save a note, then to list your notes. Only your notes should appear. Take the screenshot `claude.png`.
4. Optional: connect a second account (a second email) and check that it sees none of the first account's notes.

**ChatGPT (Plus)**
1. In ChatGPT Plugins, create a plugin with the URL above, and set authentication to **OAuth** (not "No authentication" as in steps 02 and 03).
2. Sign in and allow, as above. Test only on the deployed URL; locally, ChatGPT's metadata fetch can hit a bot check.
3. Save a note, then list your notes. Take the screenshot `chatgpt.png`.
4. If ChatGPT rejects the app as it did for steps 02 and 03, run `wrangler tail` while you retry and record what it shows here.

## Verified (2026-12-07)

- `npm run typecheck` exits 0. `npm test` passes 86 of 86 tests in 7 files:
  - auth: discovery, token refusals, the full OAuth flow
  - isolation, within a company and across companies
  - roles: promotion, demotion and removal
  - the CIMD fetcher
  - the step 02 and 03 behaviour, under auth
- `/step-review 04` (two read-only reviewers) found 0 blockers. All important findings and nits were fixed; see the spec's Decisions.
- Wrangler's bundle builds (656 KB compressed) and starts in `wrangler dev`, with no `ZodLazy` error.
- In a real browser, against `wrangler dev`, sign-up led to consent, then a redirect with an authorization code.
- **Deployed:** version 943f543f, with remote D1 migrations 0001 and 0002 applied and the secret set. Live checks:
  - `POST /mcp` with no token gives 401 with `resource_metadata`.
  - Both metadata documents are correct.
  - `/sign-in` returns 200.
  - Step 03 is still live.

- **claude.ai, live (2026-12-07):**
  - Connected with OAuth and created an account at `/sign-in`.
  - The consent page named Claude, "Identified by claude.ai" (CIMD), the return place `claude.ai`, and my personal company.
  - Requested scopes: `openid profile email offline_access`.
  - After Allow, these tools worked:
    - save a note
    - list my notes (only this account's note came back)
    - `list_company_members` (one member, me, as admin)
  - So the live CIMD fetch of a real client's document works.
  - Note: the first attempt failed with a 401 warning because the connector had been added with "no sign-in". The fix was to remove it and add it again with OAuth.

## Not verified yet

- Signing in from Claude Desktop (it shares claude.ai's connectors) and from ChatGPT, and which registration ChatGPT uses.
- The screenshots (`claude.png`, `chatgpt.png`).
- How long Claude and ChatGPT keep using a refresh token.

## Defence video

Link: _(add after recording)_

## Reflection

- **What I learned:** _(your words)_
- **What was hard and how I got past it:** _(your words)_
- **What I will learn next on my own:** _(your words)_
