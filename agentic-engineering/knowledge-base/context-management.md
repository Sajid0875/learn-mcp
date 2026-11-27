# Context Management

How the context window works, what fills it, and how to keep it clean. Primary source: **T05** (Context Window Management), plus T03, T06, T10, T11, T13.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / corrected against official docs (see [TRANSCRIPT_VERIFICATION.md](../TRANSCRIPT_VERIFICATION.md)).

---

## 1. Definitions

- **[T] Context** = all the information needed to understand something correctly. For a programmer: the codebase, the PRD/spec, Jira or GitHub issues, Slack discussions, previous AI chats, and git history (T05).
- **[T] Context window** = the maximum number of tokens the model can see at once while producing a reply; the model's *working memory* (T05).

## 2. Facts that shape the workflow

1. **[T] Finite size.** The transcript quotes ~200k tokens for most models and ~1M for a recent Opus. **[⚠]** These numbers change per model; check with `/context`.
2. **[T] A new session = a fresh context window.**
3. **[T] Both directions count.** Your prompts, pasted code and images (input tokens) *and* Claude's replies, generated code and every tool output (output tokens) fill the window. The transcript's rough rule: output fills it ~6× faster than your messages. **[⚠]** heuristic, unverified.
4. **[T] LLMs are stateless.** Each new request resends the whole conversation so far. Worked example (T05): 200 tokens per turn → turn 10 costs 2,000 tokens per message. T11 makes the same point at scale: a 30k-token codebase loaded in turn 1 is resent every turn, and by turn 10 a single turn can exceed 75k tokens.
5. **[T] So: one feature per session.** Four features × 10 turns in one session costs roughly 4× the tokens of four separate sessions.
6. **[T] Subagents have their own isolated windows** and return only a summary to the main agent (T05, T11). See [subagents.md](subagents.md).

## 3. What is already in the window before you type

**[T]** (T05) Of the nominal window, only ~150k is really yours. The rest is used by:

| Item | Rough size (T05) |
| --- | --- |
| System prompt (Claude Code's own rules) | ~6k |
| Built-in tool schemas | ~8k |
| `CLAUDE.md` (and imports) | loaded every session |
| MCP tool schemas | per installed server |
| Skill names + descriptions | small, per skill |
| Auto-compaction buffer | ~33k reserved |
| Conversation history + tool outputs | grows as you work |

**[⚠]** Exact sizes are version-specific. Run **`/context`** to see the real breakdown.

## 4. Why it matters

1. **[T] Cost:** more tokens = more money / faster usage-limit burn.
2. **[T] Workflow shape:** it is the reason for one-feature-per-session.
3. **[T] Quality:** response quality starts degrading once the window is ~70–80% full; long contexts also cause "lost in the middle" forgetting of earlier instructions (T05, T11).

## 5. What to do when the window fills

| Technique | What it does | Source |
| --- | --- | --- |
| Auto-compaction | Claude summarises history automatically when the window is roughly 75–92% full | T05 [⚠ thresholds vary] |
| `/compact` | Manual compaction; do it proactively at ~70–75% *before* an important task | T05 |
| Subagents | Push exploration and heavy reading into an isolated window | T05, T11 |
| `/clear` or a new session | Clean reset | T05 |
| `/btw <question>` | Side question that never enters the history | T03 |
| `/rewind` | Roll back the conversation (and code) to an earlier point | T10 |

## 6. Best practices

1. **[T]** One feature per session (T03, T05).
2. **[T]** `/compact` proactively at 70–75% before critical work (T05).
3. **[T]** Focused, specific prompts; vague ones make Claude read and generate more (T05).
4. **[T]** Subagents for isolated or exploratory tasks (T05, T11).
5. **[T]** Keep `CLAUDE.md` short (under ~200–300 lines) because it is loaded every session (T06). See [claude-md-and-memory.md](claude-md-and-memory.md).
6. **[T]** Skills load progressively (only name + description up front), unlike long system prompts (T10).
7. **[T]** Don't install MCP servers you don't use: their tool schemas sit in the window from startup. Remove with `claude mcp remove <name>` (T13).
8. **[T → ⚠ corrected]** T05 recommends a `.claudeignore` file to hide build artefacts and data files. **Current docs say `.claudeignore` has no effect**; use `Read` deny rules in settings instead (e.g. `"deny": ["Read(./node_modules/**)"]`).

## 7. Applying this to the bootcamp

- **[R]** One session per step, renamed `step-NN-<topic>`. Steps are big, so expect to `/compact` once between "build" and "verify/review".
- **[R]** Always work from the step folder; don't let Claude read every other step folder (each is self-contained by design).
- **[R]** Use read-only reviewer subagents (`.claude/agents/`) for review, so the main window keeps the implementation context and the reviewer gets a fresh, unbiased one.
- **[R]** Before a step's build prompts, ask for a plan in Plan Mode; the plan becomes a compact substitute for re-reading the code later.
- **[R]** Long tool outputs (e.g. `wrangler dev` logs, test runs) are context-expensive: ask for "failures only" summaries, or run them through the `step-test-runner` subagent.
