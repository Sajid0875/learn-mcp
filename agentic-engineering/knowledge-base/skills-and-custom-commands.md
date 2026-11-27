# Skills and Custom Slash Commands

Reusable instructions: commands you trigger by name, skills Claude loads when relevant. Primary sources: **T09** (Custom Slash Commands), **T10** (Skills Full Guide). Anthropic has since merged the two concepts.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / corrected against official docs on 2026-11-27.

---

## 1. Custom slash commands

- **[T] What** (T09): user-defined shortcuts saved as Markdown files; typing `/command_name` runs a predefined prompt or workflow, so you stop retyping long instructions.
- **[T] Scope:** project `.claude/commands/<name>.md` (this project only) or user `~/.claude/commands/<name>.md` (all projects).
- **[T] File format:**
  ```markdown
  ---
  description: Short text shown in the / menu
  allowed-tools: Read, Bash(python3:*)
  argument-hint: [user_id] [count] [months]
  ---
  Prompt body. Use $ARGUMENTS for whatever the user typed after the command.
  ```
- **[T]** Restart the session (`/exit`, then `claude`) to pick up new commands. **[⚠]** may no longer be needed; if a new command doesn't appear, restart.
- **[T] Examples from the series:**
  - `/seed_user` – insert a realistic random user into SQLite.
  - `/seed_expense [user_id] [count] [months]` – N categorised expenses over M months.
  - `/create_spec [step_number] [feature_name]` – automate SDD set-up (see [planning-and-spec-driven-development.md](planning-and-spec-driven-development.md)).
  - `/test-feature [spec_path]`, `/code-review-feature [spec_path]` – orchestrate subagents (T12).
  - `/ship-feature` – commit, push, PR via GitHub MCP, squash-merge, branch cleanup (T14). **[R] Not adopted here:** Claude never commits or pushes in this bootcamp.
- **[⚠ verified]** Tool names in `allowed-tools` are `Read`, `Edit`, `Write`, `Bash`, `Grep`, `Glob`, etc. The transcripts' `FileRead`/`FileEdit`/`FileWrite` are not real tool names. Arguments also support `$ARGUMENTS[N]` / `$0`, `$1`.

## 2. Skills

### The problem (T10)

**[T]** Claude is a strong generalist, but there is a gap between general ability and reliable specialist output (your design system, typography, component rules). Long prompts or system prompts are the wrong fix because they are:
1. repetitive (paste every session);
2. a constant context burn even when irrelevant;
3. unable to bundle scripts, templates or reference files;
4. hard to version and share;
5. not composable – one huge prompt covering many tasks confuses the model.

### The definition (T10)

**[T]** Skills are reusable, file-based packages of domain expertise, workflows, context and best practices that turn a general agent into a specialist. They also work in the Claude chat app and Cowork, not just Claude Code.

```
.claude/skills/<skill-name>/
├── SKILL.md          # required: YAML frontmatter (name, description) + instructions
├── scripts/          # optional: python/bash helpers
├── templates/        # optional
└── references/       # optional: docs loaded only when needed
```

**[⚠ verified]** The file is **`SKILL.md`** (uppercase); the transcript writes `skill.md`.

### Progressive disclosure (T10)

**[T]** Three loading levels keep context small:
1. Only `name` + `description` are loaded at start.
2. When a prompt matches the description, the body of `SKILL.md` loads.
3. Files in `scripts/`, `templates/`, `references/` load only if the instructions reference them during execution.

**[R]** Consequence: **the `description` is the trigger**. Write it as "Use when…" with the words a user would actually type.

### Kinds and creation (T10)

- **[T]** Personal `~/.claude/skills/` vs project `.claude/skills/` (shared via git).
- **[T]** Create manually, with the **skill-creator** skill, or take community skills (e.g. Anthropic's public skills repo).
- **[T] Demo:** built a profile page without a skill, `/rewind` to undo, added a `frontend-design` skill, rebuilt – Claude loaded it automatically and produced a much more coherent design.

### Commands and skills are unified

- **[T]** (T10) Custom commands can now be written as skills; add `disable-model-invocation: true` to make a skill run only when invoked with `/`.
- **[⚠ verified]** Docs: *"Custom commands have been merged into skills. Your existing `.claude/commands/` files keep working."* A skill folder wins over a same-named command. Extra skill frontmatter now includes `when_to_use`, `user-invocable`, `allowed-tools`, `model`, `effort`, `context: fork`, `paths`.

## 3. Skills in this repo

| Skill | Where | Use |
| --- | --- | --- |
| `build-mcp-server` | `.claude/skills/` (vendored, **do not edit**) | Entry point for every step's server work. Note: its Cloudflare reference still shows the deprecated `McpAgent`; the bootcamp uses `createMcpHandler` (AGENTS.md). |
| `build-mcp-app` | same | MCP Apps widgets (steps 9, 19, 21) |
| `build-mcpb` | same | Local bundles; rarely needed here |

**[R] Why our own workflow files are *commands*, not new skills:** `.claude/skills/` is vendored and bootcamp-owned (adding folders there risks sync conflicts and blurs what is upstream). Our workflows (`/step-spec`, `/step-verify`, `/step-review`) should only run when *you* ask, which is exactly what the still-supported `.claude/commands/` format does. If upstream ever moves its skills, we can convert them to skills with `disable-model-invocation: true`.

## 4. When to use what (short form)

| Need | Use |
| --- | --- |
| A workflow I trigger on purpose, with arguments | Custom command (or skill with `disable-model-invocation: true`) |
| Expertise Claude should pull in automatically when relevant | Skill |
| Always-on project facts and rules | CLAUDE.md / `.claude/rules/` |
| Work that should not pollute my main context | Subagent |
| A guarantee, not a request | Hook or permission rule |

Full decision guide: [practical-workflows.md](practical-workflows.md).
