---
description: Independent review of a bootcamp step by two read-only subagents in parallel (tenant/security + MCP quality).
argument-hint: [step-number, e.g. 01]
---

Review bootcamp step **$ARGUMENTS**. This command finds problems; it does not fix them.

1. Locate the step folder `step-$ARGUMENTS-*`, its spec in `agentic-engineering/specs/` (if any) and, for context, the output of `git diff --stat` and `git status` for that folder.
2. In a single message, launch both subagents in parallel, giving each the step folder path, the spec path and the step README path:
   - `tenant-security-reviewer`
   - `mcp-quality-reviewer`
3. When both return, check each finding yourself by opening the cited file and line. Drop findings you cannot confirm and say so.
4. Present one merged list, most severe first, each with: severity (blocker = fails the rubric, e.g. cross-tenant leak or committed secret / important / nit), file:line, the problem, and the concrete fix.
5. Ask the learner which findings to fix. Do not edit files until they answer.
