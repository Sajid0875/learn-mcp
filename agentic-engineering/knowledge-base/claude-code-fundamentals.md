# Claude Code Fundamentals

Setup, the interface, sessions, models, permissions and the "agentic coding, not vibe coding" stance.

**Legend:** **[T]** taught in the transcripts (source in brackets) · **[R]** my own recommendation · **[⚠]** may be outdated or was corrected against the official docs on 2026-11-27 (details in [TRANSCRIPT_VERIFICATION.md](../TRANSCRIPT_VERIFICATION.md)).

---

## 1. Agentic coding vs vibe coding

- **[T] Vibe coding** (T01, T07): you describe what you want in plain English, the AI writes all the code, you test it and send corrections in a loop. Good for MVPs, idea exploration and hackathon prototypes. Not suitable for high-stakes software (scale, banking, insurance, anything where money is on the line).
- **[T] The core problem with vibe coding is loss of control** (T07): the AI silently makes crucial decisions for you (framework, JWT vs sessions, password rules, lockout behaviour). You discover the wrong guesses afterwards and fall into an endless correct-and-patch loop. Code arrives fast, but it may not be the *right* code.
- **[T] Agentic / AI-assisted coding** (T01, T07): the programmer stays in charge of requirements and architecture; the AI does the typing under a written spec, a reviewed plan and verifiable acceptance criteria. The instructor describes his own role shifting from "writing every line" to "a manager with system-level understanding".
- **[T] Prerequisite stance** (T01): learn coding fundamentals and Git/GitHub first; AI tools amplify understanding, they don't replace it.
- **[T] Why the instructor teaches Claude Code first** (T01), compared with Cursor, Windsurf, Codex, Replit and Lovable:
  1. raw coding intelligence (the Opus model) for complex features;
  2. long-context handling, which helps with architecture and refactoring on big codebases;
  3. agentic capabilities: separate agents for testing and code review, and several agents building features in parallel;
  4. overall, it felt like working next to a senior engineer.
  He doesn't rule out teaching Cursor or Codex later.
- **[T] Series goals** (T01): give a feel for AI-assisted coding, teach Claude Code fundamentals as a résumé skill, and reduce fear of AI by using it rather than hearing about it (his "a ghost is scary until you see it" analogy). Audience: developers, data professionals, and students about to job-hunt.
- **[R] For this bootcamp** the stance is enforced by the rubric itself: at milestone steps you must *defend your own code* on video (SUBMITTING.md §10). So every decision Claude makes must be explained to you in plain language, and you must be able to retell it.

## 2. Installing and starting Claude Code

- **[T] Paid product** (T02): needs a paid Claude plan (the transcript mentions the ~$20/month Pro plan). **[⚠]** prices and plan names change.
- **[T] Install** (T02): copy the install command from the Claude Code home page into a terminal. Then run `claude` inside the project folder.
- **[T] First run** (T02): Claude Code asks whether you trust the folder, and may open a browser to authorise your claude.ai account.
- **[T] Access modes** (T05): terminal (the original, "power user" way), Claude Desktop app, web, and a VS Code extension. The instructor prefers the terminal for full feature access, while noting GUIs are handy for things like diffs. **[R]** For this bootcamp the expected mode is a **Claude project thread** or the **Code tab of Claude Desktop** (AGENTS.md). We are currently working in the Code tab.
- **[T] Working layout used in the series** (T02): open the project folder in VS Code, open a new terminal there, and run `claude` *from inside the project folder* (not from your home folder), so Claude's context is the project.
- **[T] Why the series starts from a half-built project** (T02): it simulates joining a company where the code already exists and you add features; the starter had a landing page and non-working register/login screens.
- **[T] Put the project on GitHub on day one** (T02), for deployment later and as standard practice:
  ```bash
  git init
  git add .
  git commit -m "initial commit"
  git remote add origin <repo-url>
  git push origin main
  ```
  **[R]** Not needed here: your fork already exists, and you do Git in GitHub Desktop.
- **[T] Free/cheap alternatives** (T02): run Claude Code against open-source models through Ollama:
  - Install Ollama, then `ollama launch claude` and pick a model. **Cloud models** run on Ollama's servers (you connect your device once). They have session and weekly usage limits; in the demo one message used ~4.6% of the session allowance and ~9.7% of the weekly one.
  - **Local models**: `ollama pull <model>`, then pick it under "more" in `ollama launch claude`. Size the model to your RAM (the instructor has 16 GB and suggests a ~7B model, maybe 14B slowly). Responses are slow without a good GPU; in the demo even "hi" didn't come back.
  - OpenRouter and OpenCode are mentioned as other options.
  - **[⚠]** Model names in the transcript are garbled by speech-to-text, and the `ollama launch` command is unverified. **[R]** Out of scope here: the bootcamp assumes a paid Claude plan; see `docs/affordable-agentic-ai.md` for the repo's own cost guidance.

## 3. First questions to ask in an unfamiliar codebase

**[T]** (T02) The instructor always asks three questions when opening a project:

1. `What does this project do?`
2. `What tech stack does this project use?`
3. `Explain the project structure to me.`

Claude reads the files, builds context and answers. **[R]** For this repo add a fourth: *"Which files are bootcamp-owned and must never be edited?"* (answer: root `README.md`, `AGENTS.md`, `SUBMITTING.md`, `CLAUDE.md`, `.claude/skills/`, every step `README.md`).

## 4. Sessions

- **[T] A session is one conversation** (T03): starts when you run `claude`, ends with `/exit`. It has a unique ID and stores the full message history (your prompts, Claude's replies, tool messages). Sessions are saved automatically and can be resumed after closing the terminal.
- **[T] Resume:** `claude -r` lists past sessions to pick from; `/resume` switches session from inside a running one (T03).
- **[T] Session hygiene** (T03, T05):
  - **One task (feature) per session**, close it when the feature is done. Keeps context clean and saves tokens (see [context-management.md](context-management.md)).
  - **Rename immediately** with `/rename <name>` (e.g. `/rename landing-page-improvements`, `/rename database-setup`), otherwise the auto-name is derived from your first question.
  - **Commit at every meaningful milestone** inside a session (T03, T04).
  - **`/export <file>.md`** before big refactors, so the conversation can be fed back as context later (T03).
- **[R] Bootcamp mapping:** one session (thread) per step, named `step-NN-<topic>`. Commits are done *by you* in GitHub Desktop, never by Claude.

## 5. Bash mode

**[T]** (T02, T04) Typing `!` at the start of the prompt switches to **bash mode**: the command runs directly in the shell, and both the command and its output become part of the Claude conversation. Benefit: you can later ask "what libraries were installed?" and Claude knows. Running the same command in a separate terminal leaves Claude blind.

Examples from T02: `! python3 -m venv venv`, `! source venv/bin/activate`, `! pip install -r requirements.txt`, `! python3 app.py`.

**[R]** Bootcamp equivalents: `! npm install`, `! npm run dev`, `! npm run typecheck`, `! npm test`.

## 6. Pointing Claude at exact files: `@` mentions

- **[T]** (T04) Prefix a path with `@` (e.g. `@templates/landing.html`) to *mention* the file. This makes edits deterministic; without it Claude may pick the wrong file.
- **[T]** Don't `@`-mention a file that doesn't exist yet (a page Claude is about to create).
- **[T] Lesson from a real mistake** (T04): a wrong CSS filename in the prompt led Claude to create a second CSS file instead of editing the existing one. Prompt accuracy matters; fix such slips with a follow-up prompt and commit.
- **[T] Reading an edit proposal** (T04): before each edit Claude shows a diff and asks permission. Green lines will be added, red lines removed. Approve only what you understand.
- **[T] Iterate in the same session** (T04): if the result is right but looks wrong, follow up instead of starting over. Example: *"Also make sure the appearance of @templates/terms.html matches the website's theme"*.
- **[T] Know the limit of this simple workflow** (T04): prompt → approve → check in the browser → commit is fine for small edits (links, a page, a modal). For complex features the instructor switches to Plan Mode, a spec, feature branches and PRs (see [planning-and-spec-driven-development.md](planning-and-spec-driven-development.md)).
- **[T] End of session** (T04): check `/usage` to see what the session cost (14% of the session limit for these edits), push, then `/exit`.

## 7. Images as context (multimodal)

**[T]** (T04) Paste a design image straight into the prompt (Ctrl+V), then prompt: *"Modify only the hero section in @templates/landing.html and @static/css/landing.css to match this image exactly. Do not touch any other part of the page."* Claude reproduced the design closely. **[R]** Useful in step 9 and step 19 for widget mock-ups, and for pasting error screenshots from claude.ai / ChatGPT connector setup.

## 8. Writing good prompts

**[T]** (T04)
- Plan the prompt first; draft it in your own words, polish it in a chatbot, then paste it. Manually typed prompts forget aspects.
- State scope limits explicitly: *"don't make any other changes"*, *"Do not modify any other part of the project."*
- Give numbered, testable requirements. Example used for a video modal: open on click, embedded video, closes on button or outside click, **video must stop when closed**, vanilla JS only (no libraries), touch nothing else.

**[R]** The bootcamp's step READMEs already give polished prompts; paste them as written and add only scope limits or corrections.

## 9. Models

- **[T]** (T03) Three tiers: **Opus** (most capable, most expensive, burns usage fast; for complex work), **Sonnet** (default all-rounder for everyday coding), **Haiku** (fastest, cheapest; simple repetitive tasks). Switch with `/model`.
- **[T] Power-user pattern** (T03, T08): **Opus for planning** (architecture, specs, decisions), **Sonnet for implementation** (reliable code generation once the plan exists).
- **[⚠]** The transcript names "Sonnet 3.5/3.7" as default, which is long outdated. The current family is Claude 5 (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2). Context-window sizes quoted in the transcripts (200k, 1M for Opus) also change between models; check with `/context`.

## 10. Usage limits

**[T]** (T03) `/usage` shows the current session's usage and the weekly limit, with reset times; check it after each feature. Opus drains both fastest. `/extra-usage` buys a top-up mid-session (the transcript mentions $5 / $10 / $15) so you don't have to wait for the reset. The instructor also mentions a comparison table of the three models (input and output price, context window, max output tokens, latency, knowledge cutoff) but doesn't read the numbers aloud **[⚠ check current pricing pages]**. `/stats` shows usage statistics (sessions, active days, streaks). `/insights` generates a detailed HTML report on how you use Claude Code and how to improve; the instructor suggests running it after 10–15 sessions. **[⚠]** Command names verified only in the transcript; check `/` menu.

## 11. Tools and permissions

- **[T] Claude Code = an LLM brain + tools** (T03): read files, write files, run bash, web search; more tools can be added through MCP.
- **[T] Permission prompts** (T03): by default Claude asks before using a tool. `/permissions` has tabs **allow / ask / deny / workspace**. `allow` = never ask; `ask` = always ask; `deny` = never allowed.
- **[T] Where a rule is saved** (T03): *local project* (just you, this project → `.claude/settings.local.json`), *shared project* (everyone who clones the repo → `.claude/settings.json`), *user* (all your projects → `~/.claude/settings.json`).
- **[T] Bash rule example:** `Bash(git init)`. Be very careful what you allow without asking.
- **[T] Check and undo** (T03): a local rule lands in `.claude/settings.local.json` under `permissions.allow`. The instructor verified it there, then deleted that JSON file to undo the demo rules.
- **[⚠ verified]** Current docs: rule syntax is `Tool` or `Tool(specifier)`; evaluation order is **deny → ask → allow**, first match wins; wildcards `Bash(npm run *)` and `Bash(npm run:*)` are equivalent; `Read(./.env)` denies reading a file. Precedence: managed > command line > project local > shared project > user, and permission arrays merge across files.
- **[R] This project** ships a shared `.claude/settings.json` that *denies* `git commit/push/tag` and reading `.dev.vars`/`.env`, and *asks* before deploys, secrets, remote database commands and package installs. See [practical-workflows.md](practical-workflows.md) §5.

## 12. Other built-in commands mentioned

**[T]** (T03)
- `/config`: thinking mode, verbose, terminal progress bar, language.
- `/theme`; `/voice`: hold space while you speak a prompt.
- `/logout` and `/login`: switch between personal and company accounts. Logging in again asks for a theme, then a login method: Claude subscription, Anthropic Console (API billing), or a third-party platform. Authorise in the browser.
- `/btw`: ask a side question **while Claude keeps working** on the main task. The answer appears beside the work and never enters the conversation history; press space to dismiss it.
- Type `/` to see the full list with descriptions (widen the window if descriptions are cut off). You don't need to learn them all up front.

Full cheat sheet: [commands-and-examples.md](commands-and-examples.md).
