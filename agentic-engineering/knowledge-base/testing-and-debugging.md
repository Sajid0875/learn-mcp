# Testing, Validation and Debugging

How the series validated work, and how that maps onto this bootcamp's Workers/MCP stack. Sources: **T04, T08, T09, T11, T12, T14**. The transcripts teach testing mostly through examples, so this file has more **[R]** content than the others.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. What the transcripts teach

- **[T] Validate after every change, in the real app** (T04): reload the page, click the new link, check the modal closes and the video stops. Then commit.
- **[T] Validate against acceptance criteria** (T07, T08): the spec's definition of done is the test list. For the DB setup: DB file exists, tables and seed data present, queries parameterised, `pytest` passes, app starts without errors.
- **[T] Iterate within the session** (T04): output is not guaranteed correct; spot the problem (an extra CSS file from a wrong filename), prompt a fix, commit.
- **[T] Seed realistic data to test features** (T09, T11): `/seed_user`, `/seed_expense [user_id] [count] [months]` to exercise dashboards and filters.
- **[T] Test pipeline with subagents** (T12): a test-writer agent derives test cases from the spec; a test-runner agent executes them and reports pass/fail (73/76 passed in the demo; failures then fixed).
- **[T] `/rewind`** (T10) to undo a bad attempt and retry with better guidance.
- **[T] Verify a deployment live** (T15): register, log in, add/edit/delete, filter – on the public URL.

## 2. Bootcamp test layers

**[R]** From AGENTS.md, the step READMEs and SUBMITTING.md:

| Layer | Tool | From step |
| --- | --- | --- |
| Type-check | `npm run typecheck` (`wrangler types && tsc`, TypeScript 7, `noEmit`) | 1 |
| Local protocol check | MCP Inspector against the local `/mcp` | 1 |
| Unit/integration tests in the Workers runtime | Vitest + Cloudflare Workers test pool (`npm test`) | 1 (concurrency/statelessness test) |
| Cross-tenant suite | tests proving company A can't reach company B | 7, then every step |
| Retrieval question set in CI | cite-or-abstain checks | 8 |
| Evals | eval script through the Claude API MCP connector + manual pass per client | 17 |
| Real clients | claude.ai / Claude Desktop and ChatGPT, screenshots `claude.png` / `chatgpt.png` | every step |

## 3. Debugging approach I will follow

**[R]**
1. **Reproduce first** with the smallest command (`npm test -- <file>`, one Inspector call, one `curl` to `/mcp`).
2. **Read the actual error**, not a guess. Ask for "failures only" output to save context.
3. **Form one hypothesis, test it, then change code.** No shotgun edits.
4. **Check the usual suspects for this stack:**
   - Module-level state in the Worker (must be per request; AGENTS.md, book lesson 17.4).
   - Wrong `compatibility_date` or stale `worker-configuration.d.ts` (re-run `wrangler types`).
   - Missing binding in `wrangler.jsonc` vs code (KV, D1, Hyperdrive, AI, DO, Queue, Workflow).
   - Secrets missing locally (`.dev.vars`) vs remotely (`wrangler secret put`) – I can't read `.dev.vars`, so I'll ask you to confirm the key *names* only.
   - RLS: tenant not set inside the same transaction (`set_config(..., true)`), connector role with `BYPASSRLS`, Hyperdrive query caching on.
   - Client connection issues: wrong URL (must end in `/mcp`), auth discovery, CORS, ChatGPT plugin settings.
5. **Write a regression test** for the bug before marking it fixed.
6. **Report honestly** in the log: what failed, the cause, the fix, what is still unverified.

## 4. Definition of done for a step

**[R]** A step is done only when:
- every item in its **Submission checklist** has evidence (command output, file, screenshot);
- `npm run typecheck` and `npm test` pass;
- the cross-tenant suite passes (step 7+) and the `Tenant isolation:` item is met (step 8+);
- it works in Claude and ChatGPT (or NOTES.md records the support status and fallback for extensions);
- `NOTES.md` has the live `/mcp` URL and a short, own-words explanation;
- you have reviewed the diff and committed/tagged it yourself.
