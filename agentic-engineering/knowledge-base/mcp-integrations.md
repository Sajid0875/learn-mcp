# MCP Integrations (Claude Code as an MCP *client*)

Giving Claude Code extra tools by connecting MCP servers. Primary source: **T13** (Claude and MCP Explained).

> Don't confuse the two roles. In **this knowledge base** MCP means servers *Claude Code connects to while helping you code*. In **the bootcamp** you *build* an MCP server for Stockroom. Building servers is covered by the vendored `build-mcp-server` skill and the step READMEs, not here.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. What MCP is

**[T]** (T13) An open standard from Anthropic that works as a universal connector between LLM apps (like Claude Code) and external tools, databases, APIs and data sources. Before MCP every service needed a bespoke wrapper; now any MCP server works with any MCP client. Out of the box Claude Code only has file and shell tools; MCP servers add live databases, design files, GitHub, Jira, Slack, cloud services and more.

**[R]** Since December 2025 MCP is governed by the Agentic AI Foundation under the Linux Foundation, and the current spec is 2026-07-28 (stateless, extensions) – see the root README.

## 2. The three demos (T13)

| Server | Transport / auth | What it enabled |
| --- | --- | --- |
| SQLite | stdio, pointed at `spendly.db` | Natural-language DB questions ("list tables", "show schema", "group spending by category") with no Python script |
| Figma | plugin + OAuth | Turned a Figma frame link into matching HTML/CSS |
| GitHub | Personal Access Token | List issues and PRs; automate commit → PR → squash-merge → branch cleanup |

## 3. Recommended servers in the transcript (T13)

Context7 (up-to-date library docs) · Jira · Notion · Slack · AWS (CloudWatch logs, EC2) · Docker.

## 4. The key best practice

**[T]** (T13) **Don't install dozens of servers.** Every server's tool descriptions are loaded into the context at startup. Install only what you actively use; remove with `claude mcp remove <server_name>`.

**[R]** Related commands (check `claude mcp --help` for your version): `claude mcp list`, `claude mcp add …`, `claude mcp remove …`; in-session `/mcp` shows status and handles OAuth sign-in. Shared project servers live in `.mcp.json` at the repo root.

## 5. Evaluation for this project (nothing installed yet)

**[R]** Per your rules, I have **not** installed or connected any MCP server. My assessment, to decide together when we reach the relevant step:

| Candidate | Value for the bootcamp | Account / risk | Proposed timing |
| --- | --- | --- | --- |
| **Cloudflare documentation MCP server** (read-only docs search) | High: Workers, KV, D1, Durable Objects, Queues, Workflows APIs change often, and AGENTS.md demands deep links to official docs | None (public docs) | Step 1, if you approve |
| **Context7** | Medium: library docs (Better Auth, Zod, Vitest) | None for basic use | Optional |
| **Neon MCP server** | Medium: create branches `step-NN`, inspect schemas and RLS policies | Needs your Neon account (OAuth/API key); can run SQL against your DB, so only on a bootcamp-only Neon project | Step 5+, only with your approval |
| **Cloudflare bindings/observability MCP** | Medium: inspect Workers, logs | Needs your Cloudflare account | Step 17–18, optional |
| **GitHub MCP** | Low: you do Git in GitHub Desktop; `gh` CLI is already installed for read-only checks | PAT scope risk; conflicts with "Claude never pushes" | Not recommended |
| **Stripe MCP** | Low/medium: step 20 only, test mode | Stripe account | Step 20, optional |

**[R] Testing your own server:** the bootcamp uses the **MCP Inspector** against `http://localhost:8787/mcp` (or the step's dev port), then the deployed URL in claude.ai / ChatGPT. You could also add your deployed step server to Claude Code itself (`claude mcp add --transport http …`) to exercise tools from the terminal, but the graded evidence is claude.ai/Claude Desktop and ChatGPT screenshots.
