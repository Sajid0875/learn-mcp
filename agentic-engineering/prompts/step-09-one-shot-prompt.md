# One-shot prompt: build step 9 (Generative UI with MCP Apps)

Copy everything below the line into the other AI, together with the repo link.
If that AI accepts file uploads, also attach the folder
`learn-mcp-steps-08-21/step-09-generative-ui-mcp-apps/` from the zip as a reference.

---

You are working on my fork of a bootcamp repo: https://github.com/Sajid0875/learn-mcp (branch `main`).
Clone it. Step 8 is finished, committed and tagged (`step-08-done`, commit `f1b3936`). Your job is to build **step 9** in a new folder `step-09-generative-ui-mcp-apps/` so it is ready for me to deploy.

## 0. Read these first, and obey them

1. `AGENTS.md` at the repo root: the stack, the coding conventions, the multi-tenancy rules and the **"Copying a step"** section. It overrides anything else.
2. `.claude/rules/agentic-engineering.md`: working rules for my fork.
3. `step-09-generative-ui-mcp-apps/README.md`: what step 9 must build, its prompts and its **Submission checklist**. This file is bootcamp-owned: **never edit it**.
4. `step-08-semantic-search-pgvector/`: the base code. Read `src/server.ts`, `src/database.ts`, `src/sales.ts`, `src/tenant.ts`, `package.json`, `wrangler.jsonc` and `db/migrations/` before you write anything.

Hard rules:
- Do **not** edit the root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, any `step-*/README.md` or anything in `.claude/skills/`.
- Do **not** commit to `main`, tag, deploy, run `wrangler secret put`, or create any Cloudflare, Neon or Stripe resource. Never open a pull request to `panaversity/learn-mcp`.
- Never write a secret, account ID, connection string or real URL into a file. Use `REPLACE_WITH_...` placeholders.
- Never read or create `.dev.vars`, `.env.neon-owner` or `.env.workers-ai`. Only the `*.example` files.
- TypeScript strict, Zod 4 for every input and output schema (wrapped in `z.object`), MCP SDK v2 (`@modelcontextprotocol/server`), Cloudflare's stateless `createMcpHandler`. No `McpAgent`, no `@modelcontextprotocol/sdk`, no Python, and no client-specific APIs (no `window.openai`).

## 1. Copy step 8 into step 9 (follow AGENTS.md "Copying a step")

- Copy only source and config files from `step-08-semantic-search-pgvector/` into `step-09-generative-ui-mcp-apps/`. Keep the existing step 9 `README.md` untouched. Skip `NOTES.md`, `*.png`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, `.env.neon-owner`, `.env.workers-ai` and `.DS_Store`. **Do copy** `.gitignore`, `.dev.vars.example`, `.env.workers-ai.example`, `policies/`, `evals/` and all of `scripts/`.
- Change `08` to `09` everywhere it names the step: the Worker name `learn-mcp-step-09`, the `package.json` name, the server name and version (`learn-mcp-step-09`, `9.0.0`), `BETTER_AUTH_URL` and the resource names.
- In `wrangler.jsonc`, give step 9 its own resources as placeholders, with a `TODO(user)` comment on each:
  - D1 `learn-mcp-step-09-auth` (`database_id: "REPLACE_WITH_D1_DATABASE_ID"`)
  - KV settings namespace `learn-mcp-step-09-settings`
  - Hyperdrive config(s) for Neon branch `step-09` (query caching **off**): `REPLACE_WITH_HYPERDRIVE_..._ID`
  - `BETTER_AUTH_URL: "https://learn-mcp-step-09.REPLACE_WITH_YOUR_SUBDOMAIN.workers.dev"`
  - Keep the `AI` binding. Keep every binding step 8 has, with the same names.
- Set `compatibility_date` to today's date in **UTC**, with no `nodejs_compat` flag.
- **Keep every step 8 feature working unchanged:** policy search (`search_sales_policy`, `add_policy_document`, `policies/`, `src/embedding.ts`), `find_products`, `compare:products`, the evals and all the step 8 tests.

## 2. Database migration

Step 8's Neon migrations end at `010_policy_search.sql`. Do not change migrations 001 to 010 (my Neon branch `step-09` will be created from `step-08` and their checksums must still match). Add only:

- `db/migrations/011_step09_connector.sql`: create this step's own least-privilege connector role `stockroom_step09_connector` (copy the pattern step 8 used in `009_step08_connector.sql`: no `BYPASSRLS`, the same grants on business tables including the policy-search tables, and step 8's role's rights revoked in this database). Read the password from the same mechanism step 8 used; never hard-code one.
- Update `scripts/test-fixture.ts`, `scripts/check-hyperdrive.ts` and any test that names the step 8 role so they use the step 9 role.

## 3. Build the step 9 feature: three React widgets over standard MCP Apps

Use `@modelcontextprotocol/ext-apps` (server helpers `registerAppTool`, `registerAppResource`, `RESOURCE_MIME_TYPE`; React client `useApp`, `useHostStyles`). The model picks one **fixed screen** per request by picking a tool (book lesson 20.10). Composing screens from parts is step 19, not now.

Add these dependencies, pinned to exact versions and compatible with the `agents` and `@modelcontextprotocol/server` versions step 8 already uses: `@modelcontextprotocol/ext-apps`, `react`, `react-dom`; dev: `@types/react`, `@types/react-dom`, `esbuild`. (Known-good set: ext-apps 2.0.4, react/react-dom 19.3.1, @types/react 19.3.3, @types/react-dom 19.3.0, esbuild 0.28.2.)

### Widgets (in `src/widgets/`)
1. **OrdersTable** at `ui://stockroom/orders-table.html`, linked from `list_orders` via `_meta.ui.resourceUri`. A real HTML table (caption, `scope` on headers, page revenue). A "Next page" button calls `list_orders` back through the host (`app.callServerTool`) with the same filters plus the cursor.
2. **SalesChart** at `ui://stockroom/sales-chart.html`, linked from `get_sales_summary`. A bar chart of the summary rows: labels and exact decimal values shown as text, bars `aria-hidden`. "By month / By product / By customer" buttons call `get_sales_summary` again through the host. If the result is truncated, the chart says so visibly.
3. **OrderForm** at `ui://stockroom/order-form.html`, linked from a **new read-only tool `show_order_form`** (`src/order-form.ts`). The tool returns the signed-in company's first 50 customers and first 50 products, with `customersTruncated` / `productsTruncated` flags, read through `forTenant`. The form has customer, date, 1 to 20 product lines with quantities, and an estimated total in exact cents. It submits by calling the existing `create_order` tool through the host, with **one `requestId` UUID per attempt**, so a retry after a lost response replays instead of duplicating. On success it shows the order number and total and calls `updateModelContext`. Errors appear in the form (`role="alert"`, success `role="status"`).

### Files
- `src/widgets/main.tsx`: entry point. Reads a global `__STOCKROOM_WIDGET__` to choose which screen to render.
- `src/widgets/components.tsx`: the three screens.
- `src/widgets/shared.ts`: Zod shape checks for every tool result before rendering. Untrusted strings render only as React text, never as HTML.
- `src/widgets/styles.ts`: CSS using host style variables, with light and dark `prefers-color-scheme` fallbacks, safe-area insets, visible focus and `prefers-reduced-motion`.
- `src/widgets/html.ts`: exports a `WIDGETS` list (`kind`, `name`, `uri`, `description`) and `widgetHtml(kind)`, which returns one self-contained HTML page with the bundle inlined and `__STOCKROOM_WIDGET__` set.
- `src/widgets/generated.ts`: **generated** by the build script, exporting the bundled JS as a string. Commit it, so tests and deploy serve the same bytes.
- `scripts/build-widgets.ts`: esbuild bundles `src/widgets/main.tsx` (React, ext-apps client, styles) into one IIFE, minified, and writes `generated.ts`. Enforce a size budget of 700,000 bytes and fail the build above it. If zod's non-English locales bloat the bundle, stub them with an esbuild plugin.

### Server changes (`src/server.ts`)
- Add `resources: { listChanged: false }` to the capabilities.
- Register each widget with `registerAppResource`, mimeType `RESOURCE_MIME_TYPE`, and `_meta.ui = { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] }, prefersBorder: true }` on both the resource and its contents. Widget pages hold **no company data**; data arrives only in tool results.
- Switch `list_orders` and `get_sales_summary` to `registerAppTool` with `_meta: { ui: { resourceUri } }`. Keep their input and output schemas, annotations and handlers exactly as they are.
- Rewrite the descriptions so the model knows which screen each tool shows and when to pick it:
  - `list_orders`: interactive table, for "see/list/browse orders"; for totals use `get_sales_summary`.
  - `get_sales_summary`: bar chart, for "how are sales doing / totals / trends"; for individual orders use `list_orders`.
  - `create_order`: for when the user gives the details in chat; the form widget also calls it; if the user wants a form, use `show_order_form`.
  - `show_order_form`: the user wants to enter an order themselves; records nothing until they press Record order; without widgets, use `list_customers`, `list_products` and `create_order`.
- **Text fallback:** every widget tool still returns its short text summary and `structuredContent`. `show_order_form`'s text lists the customers and products, so a client without widgets loses nothing.

### package.json scripts
Keep all of step 8's scripts (including the `--env-file-if-exists` ones and `compare:products`), and add:
- `"build:widgets": "node --experimental-strip-types scripts/build-widgets.ts"`
- `"dev": "npm run build:widgets && wrangler dev"`
- `"deploy": "npm run build:widgets && wrangler deploy"`

Update `tsconfig.json` (`"jsx": "react-jsx"`, include `src/widgets`) and `vitest.config.ts` as needed.

## 4. Tests (Vitest with `@cloudflare/vitest-plugin`, in the Workers runtime)

- `test/widgets.test.ts`: `resources/list` shows the three `ui://` resources. Each `resources/read` returns `RESOURCE_MIME_TYPE`, the empty CSP and `prefersBorder`, and HTML containing no external `src`/`href` and no company data. `tools/list` shows `_meta.ui.resourceUri` on `list_orders`, `get_sales_summary` and `show_order_form`, and the URIs match registered resources. `show_order_form` is read-only and returns only the caller's company's customers and products. The generated bundle is under budget and matches a fresh build.
- `test/tenancy/cross-tenant.test.ts`: add cases showing company B's caller never receives company A's customers or products from `show_order_form`, and that a widget-triggered `create_order` with company A's customer ID fails for company B. Keep every step 8 cross-tenant case passing.
- Run `npm install`, `npm run build:widgets`, `npm run typecheck` and `npm test`. All must pass. The DB-backed suite (`npm run test:db`) needs my Neon admin URL, so don't run it; list it as unverified.

## 5. CI

Add `.github/workflows/step-09.yml`, modelled on `.github/workflows/step-08.yml`: working directory `step-09-generative-ui-mcp-apps`, `npm ci`, `npm run build:widgets`, then `git diff --exit-code src/widgets/generated.ts` (fails on a stale bundle), typecheck and tests. No deploy job.

## 6. NOTES.md (step 9 folder)

First line: `Live /mcp URL: TODO(user)`. Then:
- **What was built:** the widgets, tools, migration and bundle size.
- **Tenant isolation:** the facts behind the README checklist's `Tenant isolation:` item.
- **TODO for me, in order:**
  1. Neon: create branch `step-09` from `step-08`, then set the `stockroom_step09_connector` password.
  2. `wrangler d1 create learn-mcp-step-09-auth`, `wrangler kv namespace create learn-mcp-step-09-settings`, the Hyperdrive config(s) with caching off. Paste the IDs into `wrangler.jsonc`.
  3. `.dev.vars` from `.dev.vars.example`, with a new `BETTER_AUTH_SECRET`.
  4. `npm run db:migrate:remote`, `npm run db:migrate:all`, `npm run embed`, `npm run test:db`.
  5. `npm run deploy`, then `wrangler secret put` for every secret.
  6. Connect in Claude and ChatGPT as two companies. Check that "Show me last month's orders" gives the table, "How are sales doing by month this year?" gives the chart, and "I want to record a new order" gives the form. Save `claude.png` and `chatgpt.png`.
  7. Practice line and reflection (written by me).
- **Unverified:** everything you could not run.

Do not invent URLs, screenshots, scores or reflections.

## 7. How to finish

- If you can push, push only to a **new branch `step-09-generative-ui`** on `Sajid0875/learn-mcp`. Never push to `main` or open a PR anywhere. Otherwise give me the changed files as a zip.
- End with a short report:
  - every file added or changed
  - the exact commands you ran, with pass/fail counts
  - bundle size
  - what is still unverified
  - every `REPLACE_WITH_...` placeholder I must fill in

Before you write code, show me a short plan of the files you will create and change, then carry on without waiting.
