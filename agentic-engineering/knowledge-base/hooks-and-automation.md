# Hooks and Automation

Deterministic guardrails that the harness enforces, regardless of what the model "decides". Primary source: **T14** (Hooks – Full Theory and Practical Use).

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / corrected against official docs on 2026-11-27.

---

## 1. Why hooks

**[T]** (T14)
- **The LLM is a probabilistic brain**: powerful and creative, but unpredictable and occasionally hallucinating.
- **Claude Code is the harness** – the deterministic "body and nervous system" that runs tools, holds state and talks to the OS.
- Giving a probabilistic model full shell and write access is risky (deleting files, editing `.env`, unsafe SQL).
- Instructions in CLAUDE.md work most of the time (the transcript says "98%" **[⚠ illustrative figure, not a measured statistic]**), but in long contexts or big refactors they can be forgotten or overridden.
- **Hooks give 100% deterministic enforcement at the harness level.**

**[R] Rule of thumb:** a rule in CLAUDE.md is a *request*; a hook or a permission `deny` is a *guarantee*. This matches the bootcamp README: *"A rule in a prompt is not a permission."*

## 2. Key concepts

- **[T] Agent loop:** model decides → tool call → tool result → model decides … until done.
- **[T] Lifecycle events:** `SessionStart`, `UserPromptSubmit`, `PreToolUse` (just before a tool runs), `PostToolUse` (just after), `Stop`, `SessionEnd`.
- **[⚠ verified]** Current docs list many more, including `PermissionRequest`, `PostToolUseFailure`, `Notification`, `SubagentStart`, `SubagentStop`, `PreCompact`, `PostCompact`, `InstructionsLoaded`, `ConfigChange`, `FileChanged`, `WorktreeCreate`.

## 3. Definition and structure

**[T]** Hooks are programmer-written scripts that the harness runs automatically at lifecycle events. Each has an *event*, a *matcher* (e.g. which tool) and a *command*.

**[⚠ verified] Current `settings.json` shape:**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/guard-bash.sh" }
        ]
      }
    ]
  }
}
```

- Handler `type` can be `command`, `http`, `mcp_tool`, `prompt` or `agent`; optional `if` (permission-rule syntax), `timeout`.
- `matcher` `"*"`, `""` or omitted matches everything; regex-style alternatives like `"Edit|Write"` work.
- `$CLAUDE_PROJECT_DIR` points at the project root.

## 4. Communication and exit codes

**[T]** The harness sends the event as JSON on **stdin**. Exit **0** = proceed; exit **2** = block the tool call and send the error back to the model.

**[⚠ verified]**
- PreToolUse stdin includes `tool_name`, `tool_input` (e.g. `{"command": "npm test"}` for Bash, `file_path` for Edit/Write), `cwd`, `session_id`, `hook_event_name`.
- Exit 2: **stderr** is shown to Claude as the reason. **Any other non-zero code (including 1) is a non-blocking error – the action still proceeds.** A broken hook script therefore fails *open*; test hooks.
- Alternative to exit 2: print JSON on stdout with exit 0, e.g. `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": "…"}}`. Don't mix the two styles in one hook.

## 5. Use cases from the transcript (T14)

1. **Auto-format / lint** on `PostToolUse` after Python files are edited (`black`).
2. **Block dangerous shell commands** on `PreToolUse` (e.g. `rm` of `spendly.db`, drop commands).
3. **Protect sensitive files** (credentials, production config, `.env`).
4. **Notifications** on `Stop` when a long task finishes (push service; the transcript's "Notify.sh" is probably ntfy.sh **[⚠]**).
5. **Telemetry / observability** – e.g. the `agents-observe` dashboard of subagent spawns used in T11.

Feature built: Edit Expense, with a `PreToolUse` hook blocking deletion of the DB and a `PostToolUse` hook running `black`.

## 6. Permissions vs hooks

**[R]** Prefer **permission rules** for simple allow/ask/deny on a tool or command pattern (declarative, no script to break). Use a **hook** when you need logic: inspecting compound commands, file paths inside a command, or running a formatter.

## 7. What this repo configures (and why)

**[R]** In `.claude/settings.json` (shared, committed) and `.claude/hooks/`:

| Guardrail | Mechanism | Why |
| --- | --- | --- |
| Claude never commits, tags, pushes or rewrites history | `deny` rules + `guard-bash.sh` hook (catches `cd x && git push` style compound commands) | AGENTS.md / README "How we work": you review and commit in GitHub Desktop |
| Never delete or move the original transcripts | `guard-bash.sh` + `deny Edit(/transcripts/**)` | Your instruction |
| Never edit bootcamp-owned files | `deny Edit(/README.md)`, `Edit(/step-*/README.md)`, `Edit(/AGENTS.md)`, `Edit(/SUBMITTING.md)`, `Edit(/CLAUDE.md)`, `Edit(/.claude/skills/**)` (a leading `/` = project root; an earlier `**/README.md` version was too broad and blocked unrelated READMEs) | Avoids merge conflicts on fork sync (SUBMITTING.md §3) |
| Never read secrets | `deny Read(**/.dev.vars)`, `Read(**/.dev.vars.*)` except example, `Read(**/.env)` | Secrets never enter the model context or chat |
| Ask before deploys, secrets, remote DB commands, package installs | `ask` rules for `wrangler deploy`, `wrangler secret put`, `wrangler d1 … --remote`, `npm install <pkg>`… | Your instruction: ask before installing, deploying or touching external resources |

**Not configured (deliberately):** auto-format hooks (no formatter is part of the step stack yet; revisit once a step adds Prettier/ESLint), notification hooks (the desktop app already notifies), telemetry hooks (no need yet).

**Testing hooks:** `.claude/hooks/guard-bash.sh` can be exercised by piping a sample JSON payload, e.g. `echo '{"tool_input":{"command":"git push origin main"}}' | .claude/hooks/guard-bash.sh; echo $?` → prints a reason and exits 2.

## 8. Plugins – packaging all of the above

See [plugins.md](plugins.md).
