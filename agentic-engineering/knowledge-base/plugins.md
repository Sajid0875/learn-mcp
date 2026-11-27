# Plugins and Marketplaces

Packaging skills, subagents, commands, hooks and MCP servers into one installable bundle. Primary source: **T15** (Plugins – Complete Guide and Deployment).

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. Why plugins

**[T]** (T15) Persona story: a senior data scientist spent six months tailoring Claude Code – EDA and feature-engineering skills, a `/model-eval` command, hooks that block data leakage and unsafe `dropna()` calls, MCP access to an experiment tracker. Copying all of that (`.claude/skills/`, `.claude/commands/`, `settings.json`, `.mcp.json`) to each new teammate by hand is error-prone. A plugin bundles it into one redistributable unit.

## 2. Plugin structure

**[T]** (T15)

```
my-plugin/
├── .claude-plugin/plugin.json   # manifest: name, version, description, author, repository, license
├── skills/
├── agents/
├── commands/
├── hooks/                       # [⚠] current docs: hooks/hooks.json
└── mcp.json                     # [⚠] typically .mcp.json at the plugin root
```

## 3. Marketplaces

- **[T]** A marketplace is a GitHub repo with a `marketplace.json` catalogue – an app store for plugins.
- **[T]** Official Anthropic marketplace `claude-plugins-official` is preinstalled (the transcript cites 170+ plugins, e.g. Supabase, Vercel, Figma, Playwright). **[⚠]** the number changes.
- **[T]** Add third-party marketplaces via `/plugin` → add marketplace.

## 4. Deployment demo (T15)

**[T]** Compared Vercel (serverless) and Railway (containers/PaaS) and chose Railway because a Flask app is better suited to a container host. Installed the Railway CLI and its Claude Code plugin, then prompted *"Deploy this Flask application to Railway and give me a public URL"*. The plugin generated `gunicorn` config and a `Procfile`, deployed, and returned a live URL, which was then tested end to end.

**[R]** Bootcamp equivalent: the host is fixed (Cloudflare Workers, deployed with `wrangler deploy`, see `docs/workers-vs-cloud-run.md` for why). No deploy plugin is needed, and deploys are always your call.

## 5. Relevance to this project

- **[R]** The README's recommended plugin is Anthropic's **`mcp-server-dev`** (the same three skills vendored in `.claude/skills/`), installed in the Claude app under *Customize → Plugins* so project threads get the skills.
- **[R]** Your user-level config already enables several official plugins (frontend-design, hookify, mintlify, claude-code-setup, coderabbit). I did not change them. `hookify` can generate hook rules from conversation; `coderabbit` offers an extra code reviewer (needs sign-in via `/mcp`).
- **[R]** We will **not** package this project's config as a plugin: it is one repo, and the files under `.claude/` already travel with the fork (and load in cloud sessions, unlike installed plugins – README "How we work" step 5).
