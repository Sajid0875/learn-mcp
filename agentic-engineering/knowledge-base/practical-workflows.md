# Practical Workflows and Decision Guide

How the pieces fit together, when to use which, and the exact workflow for this bootcamp. This file synthesises all transcripts (T01–T15); most of the decision logic is **[R]** built on **[T]** facts.

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. Concept dependency map

```
LLMs are stateless (T05, T06, T11)
 ├─► Context window is finite & expensive (T05)
 │     ├─► One feature per session, /compact, /clear (T03, T05)
 │     ├─► Subagents: isolated windows (T11) ─► Custom subagents (T12) ─► Review/test pipelines (T12)
 │     ├─► Skills: progressive disclosure instead of long prompts (T10)
 │     └─► Install few MCP servers (schemas cost context) (T13)
 └─► No memory between sessions (T06)
       └─► CLAUDE.md + rules + auto memory (T06)

Vibe coding loses control (T07)
 └─► Spec-Driven Development (T07)
       └─► Plan Mode to turn spec into a reviewed plan (T08)
             └─► Custom commands automate the ritual: /create_spec (T09)
                   └─► Subagent pipelines: /test-feature, /code-review-feature (T12)

LLM is probabilistic; harness is deterministic (T14)
 └─► Permissions (T03) and Hooks (T14) as guarantees

Everything above, packaged for a team ─► Plugins + marketplaces (T15)
External systems (DBs, Figma, GitHub) ─► MCP servers (T13)
```

**Learning order the series used** (and which I'd keep): fundamentals → context → CLAUDE.md → SDD → Plan Mode → commands → skills → subagents → custom subagents → MCP → hooks → plugins.

## 2. Which mechanism? (decision guide)

| Question | Answer | Why |
| --- | --- | --- |
| Must Claude know this in *every* session? | **CLAUDE.md / `.claude/rules/`** | Loaded at start (T06). Keep it short. |
| Only relevant for certain files? | **Path-scoped rule** (`paths:` frontmatter) or subdirectory CLAUDE.md | Loads only when those files are touched (T06, docs) |
| A procedure *I* trigger, maybe with arguments? | **Custom command** (`.claude/commands/`) or skill with `disable-model-invocation: true` | Explicit, repeatable, no retyping (T09, T10) |
| Specialist know-how Claude should apply *on its own* when relevant, possibly with scripts/templates? | **Skill** | Progressive disclosure; bundles resources (T10) |
| Heavy reading/searching, or a second unbiased opinion, without polluting my context? | **Subagent** (custom if it needs a checklist or restricted tools) | Isolated window, returns a summary (T11, T12) |
| Independent tasks that can run at once? | **Parallel subagents** | Parallelism (T11) |
| Claude needs live access to an external system (DB, design tool, issue tracker, docs)? | **MCP server** | The only way to add new tools (T13) |
| Something must *always* or *never* happen, whatever the model thinks? | **Permission rule** (simple) or **hook** (needs logic) | Deterministic (T03, T14) |
| Share the whole setup with other people/projects? | **Plugin** | One installable bundle (T15) |

**Typical combinations** (T12, T14): a *command* orchestrates *subagents* that follow a *skill*, while *hooks* guard the edges and an *MCP server* provides external data.

## 3. Common mistakes and limitations (from the transcripts)

| Mistake | Fix | Source |
| --- | --- | --- |
| Vague prompts; AI guesses key decisions | Spec first, numbered requirements, explicit scope limits | T04, T07 |
| Wrong file name in a prompt → duplicate file | `@`-mention existing files; check the diff | T04 |
| Building everything in one long session | One feature per session, rename, close | T03, T05 |
| Letting the window pass ~70–80% | `/compact` early, subagents, new session | T05 |
| Over-long CLAUDE.md, "IMPORTANT" everywhere | ≤200–300 lines, split into rules/imports | T06 |
| Trusting `/init` output as complete | It's ~30%; add workflows, constraints, avoid-lists | T06 |
| Pasting giant guidelines into every prompt | Make it a skill | T10 |
| Author agent reviewing its own code | Separate reviewer subagents | T11, T12 |
| Installing many MCP servers "just in case" | Install only what you use; `claude mcp remove` | T13 |
| Relying on CLAUDE.md for safety-critical rules | Hooks / permission deny rules | T14 |
| Allowing risky Bash commands without asking | Allow-list carefully; deny dangerous ones | T03 |
| Hand-copying setup to teammates | Plugin | T15 |
| Using a serverless host for a stateful Flask app | Pick the host that fits the runtime model | T15 |

## 4. The bootcamp workflow (how I will work)

**[R]** Combines the series' practice with this repo's non-negotiables (AGENTS.md, README "How we work", SUBMITTING.md).

### Before a step
1. You sync the fork (GitHub → *Sync fork*; GitHub Desktop → *Fetch/Pull origin*).
2. New session/thread named `step-NN-<topic>`.
3. I confirm which permissions and accounts I can use (README "How we work" item 6) and that the working tree is clean (`git status`, read-only).

### During a step
4. `/step-spec NN` → you review the spec.
5. Plan Mode on the step's first prompt → you approve the plan.
6. Paste the README prompts in order; I explain each important decision in plain language as I go.
7. Run `npm run typecheck` / `npm test` after each meaningful change.

### Closing a step
8. `/step-verify NN` → evidence for each checklist item.
9. `/step-review NN` → fix findings → re-verify.
10. Deploy only when you say so (permission prompt will ask); you connect it in claude.ai / ChatGPT and save screenshots.
11. You read the diff, commit, tag `step-NN-done` and push in GitHub Desktop.
12. I append an entry to `agentic-engineering/DEVELOPMENT_LOG.md`.

### Never
- Commit, tag, push, open PRs (and never to `panaversity/learn-mcp`).
- Edit bootcamp-owned files; delete the transcripts.
- Read `.dev.vars` / secrets, or put a secret in chat, code or a URL.
- Deploy, install packages, create paid resources or connect accounts without asking.
- Claim something works without running it; claim a reference implementation exists.

## 5. Configuration in this repo

| File | Purpose |
| --- | --- |
| `.claude/rules/agentic-engineering.md` | Always-loaded working rules + pointer to this knowledge base |
| `.claude/commands/step-spec.md` | `/step-spec NN` – SDD spec for a step (adapted `/create_spec`, no branches/commits) |
| `.claude/commands/step-verify.md` | `/step-verify NN` – typecheck/tests/checklist evidence/secret scan |
| `.claude/commands/step-review.md` | `/step-review NN` – parallel reviewer subagents |
| `.claude/agents/tenant-security-reviewer.md` | Read-only tenant isolation + security reviewer |
| `.claude/agents/mcp-quality-reviewer.md` | Read-only MCP design + code quality reviewer |
| `.claude/agents/step-test-runner.md` | Runs typecheck/tests, failures-first report |
| `.claude/settings.json` | Shared deny/ask permission rules + hook registration |
| `.claude/hooks/guard-bash.sh` | Blocks git write operations and transcript deletion, even inside compound commands |

## 6. Playbook: exploring an unfamiliar codebase

**[T]** facts from T02, T05, T06, T11; **[R]** order and bootcamp specifics.

1. **Start in the right folder.** Run Claude from the project root, so its context is the project (T02).
2. **Ask the three orientation questions** (T02): what does it do, what's the tech stack, explain the structure. **[R]** Add: "which files must I never edit?" and "how do I run, test and deploy it?"
3. **Read the high-signal files first**, the same ones `/init` scans (T06): `package.json` (scripts, dependencies), `README.md`, config files (`wrangler.jsonc`, `tsconfig.json`), then the directory tree.
4. **Push wide searches into a subagent** (T05, T11): ask Claude to use the Explore agent for "where is X handled?" questions, so the main context gets the answer, not every file.
5. **Pin exact files with `@`** when you move from reading to changing (T04).
6. **Write down what you learned.** **[R]** In this repo that goes in the step spec (`/step-spec`) or `NOTES.md`, not in CLAUDE.md, which is bootcamp-owned.
7. **Don't run `/init` here** (T06 + **[R]**): it would overwrite the bootcamp's one-line `CLAUDE.md`. In a project you own, run `/init`, then add the missing ~70% yourself.

## 7. Playbook: keeping project documentation current

**[R]** (built on T06's "CLAUDE.md is a living document" and T03's `/export`)

| What | Where | When | Who |
| --- | --- | --- | --- |
| Step requirements, edge cases, decisions | `agentic-engineering/specs/step-NN-*.md` | Before code; Decisions list updated during the build | Claude drafts, you review |
| How to run/test/deploy the step, live `/mcp` URL, your explanation | `step-NN-*/NOTES.md` | End of step | You (in your own words; graded) |
| What happened in each session | `agentic-engineering/DEVELOPMENT_LOG.md` | End of each session | Claude |
| Lasting working rules | `.claude/rules/agentic-engineering.md` | Only when a rule proves itself | Claude proposes, you approve |
| A conversation worth keeping (big refactor) | `/export <file>.md` (T03) | Before a large change | Either |

## 8. Worked example: how the series built its project

**[T]** The series builds **Spendly**, a Flask expense tracker. Each video adds one feature and introduces one technique. Use this as a map from "I need to do X" to a demonstrated example.

| Video | Feature built | Technique introduced |
| --- | --- | --- |
| T02 | Starter project running locally; GitHub repo | Install, bash mode, orientation questions |
| T04 | Footer links, Terms and Privacy pages, hero section from an image, "See how it works" video modal | Simple prompt workflow, `@` mentions, image as context, commit per milestone |
| T08 | Feature 01: database setup (users, expenses, seed data, `db.py` helpers) | Spec + Plan Mode + manual approvals + pytest validation + branch/PR flow |
| T09 | Feature 02: registration (form, route, password hashing with werkzeug/bcrypt, flash messages, validation); Feature 03: login/logout (sessions, redirect to profile, errors, protected routes) | Custom commands `/create_spec`, `/seed_user`, `/seed_expense` |
| T10 | Profile page UI | A `frontend-design` skill; `/rewind` to compare with and without the skill |
| T11 | Profile page wired to the DB (summary stats, transaction table, spending by category) | Three general-purpose subagents in parallel |
| T12 | Feature 06: date filter (this month, last 3 / 6 months, custom range) | Custom subagents: test pipeline (sequential) and review pipeline (parallel) |
| T13 | Feature 07: add-expense modal; an "Analytics coming soon" page from Figma | MCP servers: SQLite, Figma, GitHub |
| T14 | Feature 08: edit expense | Hooks: block DB deletion, auto-format with `black`; `/ship-feature` |
| T15 | Feature 09: delete expense; production deploy to Railway | Plugins and marketplaces; deploy via a plugin |

**[R]** Bootcamp equivalent: each step plays the role of one feature, and our `/step-spec` → Plan Mode → build → `/step-verify` → `/step-review` loop combines the T08, T09 and T12 techniques, without the Git automation of T13–T15.
