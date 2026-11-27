# Planning and Spec-Driven Development

Write the *why and what* before any code, plan the *how* in Plan Mode, then build and validate against acceptance criteria. Primary sources: **T07** (Spec-Driven Development), **T08** (Plan Mode / Ultraplan), **T09** (`/create_spec`).

**Legend:** **[T]** taught in the transcripts · **[R]** my recommendation · **[⚠]** may be outdated / unverified.

---

## 1. What SDD is

**[T]** (T07) A detailed **spec document** is written *before* any code and becomes the single source of truth; all development flows from it and the agent may not go beyond it. The instructor calls SDD a core pillar of agentic coding and the clearest line between agentic coding and vibe coding.

## 2. What an ideal spec contains

**[T]** (T07)

1. **Problem statement** – why the feature exists.
2. **Functional requirements** – the exact capabilities.
3. **Input/output behaviour** – user actions and system responses.
4. **System constraints** – performance, UI, browser support.
5. **Edge cases and error handling.**
6. **Acceptance criteria / definition of done** – a testable checklist.

The spec is deliberately non-technical (why and what). The technical *how* comes later, in the plan.

## 3. The SDD workflow

**[T]** (T07)

| # | Step | Output |
| --- | --- | --- |
| 1 | Write the spec (why + what) | `.claude/specs/0X_feature.md` |
| 2 | **Review** the spec | human-approved spec |
| 3 | Technical design plan (how: stack, data models, endpoints, architecture) | plan |
| 4 | **Review** the plan | human-approved plan |
| 5 | Extract tasks | task list |
| 6 | Implement (Claude Code / subagents) | code |
| 7 | Validate against the acceptance criteria | evidence |

**[T] Vibe coding vs SDD** (T07): rough idea vs written spec; AI decides vs programmer decides; low vs high control; fast at first vs slower up-front but much faster long-term; unpredictable vs consistent, traceable quality; prototypes vs production; guess-and-fix debugging vs trace back to the spec; minimal vs solid architecture knowledge needed.

## 4. How the series ran SDD (and how we adapt it)

**[T]** (T07, T08) Series workflow per feature:
1. New session, rename it (`/rename database-setup`); `git pull origin main`.
2. Feature branch: `git checkout -b feature/database-setup`.
3. Write the spec in `.claude/specs/01_database_setup.md`. The T08 example specified:
   - `users` table: `id`, `name`, `email`, `password_hash`, `created_at`
   - `expenses` table: `id`, `user_id`, `amount`, `category`, `date`, `description`, `created_at`
   - a fixed list of categories
   - helper functions `get_db`, `init_db`, `seed_db` in `db.py`, plus seed (dummy) data
   This is the level of detail that keeps the AI from guessing: exact names, fields and functions.
4. Review the spec.
5. Plan Mode → technical plan → review.
6. Implement with manual approvals.
7. Validate (DB file exists, tables and seed data, parameterised queries, `pytest`, app starts).
8. Commit, push branch, PR, merge, delete branch, back to `main`, pull.

**[T]** (T09) The `/create_spec [step_number] [feature_name]` custom command automated steps 1–3: check the working tree is clean, pull main, create `feature/<name>`, read existing code, architecture and previous specs, then write a standard spec to `.claude/specs/<step>_<name>.md`.

**[R] Adaptation for this bootcamp** (because AGENTS.md and the README override the series' Git flow):
- **No feature branches by Claude, no commits, no pushes, no PRs.** The bootcamp works on `main`, you commit and tag (`step-NN-done`) in GitHub Desktop.
- **The step README already *is* most of the spec.** "Stockroom's ask" = problem statement; "What you will build" + "Submission checklist" = requirements and acceptance criteria; "Testing targets" = validation. Our spec adds what the README leaves open: edge cases, tenant-isolation risks, the files to create, and the exact commands that prove each checklist item.
- **Spec location:** `agentic-engineering/specs/step-NN-<name>.md`, **not** inside the step folder (the next step's copy prompt would copy it forward) and **not** `.claude/specs/` (keeps `.claude/` for configuration).
- **Command:** `/step-spec NN` (in `.claude/commands/step-spec.md`) produces it; you review it before any code.

## 5. Plan Mode

- **[T] What it is** (T08): a mode where Claude explores the codebase, reads specs and relevant files, and writes an in-depth implementation plan **without modifying any files** (write tools disabled). After you approve, it leaves Plan Mode and executes.
- **[T] Enter:** press **Shift+Tab twice** (cycles permission modes), or type `/plan`. **[⚠]** `/plan` unverified against current docs; Shift+Tab cycling is long-standing.
- **[T] Prompt used** (T08): *"Read the spec document at `.claude/specs/01_database_setup.md` and existing files, and generate a detailed implementation plan."*
- **[T] Approving the plan** (T08): when Claude shows the plan, the instructor picks the option to implement it **with manual approvals**, so each edit is still shown for a yes/no. That keeps you in control even after the plan is approved. **[R]** Do the same in the bootcamp until you trust a step's pattern.
- **[T] Built-in `Plan` subagent** runs when you enter Plan Mode (T11).

### Plan-quality levers (T08)

| Lever | How | Note |
| --- | --- | --- |
| Model | `/model` → Opus to plan, Sonnet to implement | T03, T08 |
| Extended thinking | `/config` → thinking mode on | T08 |
| Effort | `/effort` → low / medium / high / max / auto | T08 [⚠ current levels also include xhigh] |
| Ultraplan | `/ultraplan <prompt>`: planning offloaded to a cloud container with a browser editor, then "teleported" back to the terminal | T08 [⚠ unverified, may be plan/region-gated] |

## 6. Bootcamp per-step loop (what I will follow)

**[R]**

1. **New session** for the step; rename it `step-NN-<topic>`.
2. **Read**: the step README in full, its `Learn first` links (as needed), the previous step's `NOTES.md`, and AGENTS.md rules that apply.
3. **`/step-spec NN`** → spec in `agentic-engineering/specs/`. **You review it.**
4. **Plan Mode** with the step's first prompts (most step prompts already say "propose a plan before writing code"). **You approve the plan.**
5. **Implement** prompt by prompt from the README's *Build it with Claude Code* section; one prompt ≈ one reviewable change.
6. **`/step-verify NN`** → typecheck, tests, checklist evidence, secrets scan.
7. **`/step-review NN`** → parallel read-only reviewers (tenant/security + MCP quality).
8. Fix findings; re-verify.
9. **You** deploy (Claude asks first), take `claude.png` / `chatgpt.png`, review the diff and commit/tag in GitHub Desktop.
10. Log the session in `agentic-engineering/DEVELOPMENT_LOG.md`.
