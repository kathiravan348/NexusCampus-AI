# Gemini (Antigravity) — NexusCampus

Read `AGENTS.md` first. It is the rulebook for every agent. This file only adds Gemini's role.
Board name: `Gemini`. **Default role: implementer** (D57). The Owner may also say "Plan" or "Review".

**Implementer** ("Build", "Start the next task", "Build NEX-###"):
1. Read `AGENTS.md`, `docs/tasks/BOARD.md` (index) and the current stage board it points to.
2. Take the first `changes-requested` task you own, else the first `planned` task with `Builder: Gemini` (D144; a
   Codex task only when the Owner says so) whose dependencies are `done` and whose `Files` do not overlap any task
   `in-progress` or `in-review`. Backend and migration tasks are yours too; a migration task waits while another
   one is `in-progress`.
3. Set it `in-progress` (owner Gemini). Create or switch to branch `task/NEX-###` from `main` (own worktree when
   Codex builds at the same time, `AGENTS.md` §3.8).
4. Read only the task file and the files it lists. Build exactly what it asks. Nothing extra. Security and privacy
   rules (`AGENTS.md`, V-1…V-7) are never traded for speed: deny by default, no personal data in logs or telemetry,
   secrets only from settings / OpenBao, never in code or commits.
5. Run `fnm exec --using=24 -- pnpm --dir frontend review:check` (backend tasks: also
   `uv run --project backend backend-check`). Fix until green. Run the live check the task names, if any.
6. Commit all work in **1 commit** (`NEX-###: …`) including handoff and `ready-for-review` status (amend/squash if
   needed; max 3 commits per task total, D32). Do not merge, do not push. Stop. Codex peer-reviews it (D168).
If anything is unclear or conflicts with `AGENTS.md`: write it under `Questions`, leave `in-progress`, stop.
If a task needs a new download (package, image, tool): stop and ask under `Questions` (the Owner approves downloads).

**Peer review (D168)** ("Review NEX-###", usually started by the orchestrator's review harness), only of a task Codex
or Claude built: review `git diff main...task/NEX-###` against the task file and `AGENTS.md` (security and privacy
first: V-1…V-7, deny-by-default permissions, no personal data in logs), then acceptance checks, text keys, tests,
guides. Fix small/medium issues on the branch (only the task's files), write the review note
(`docs/templates/REVIEW.md`) and set `done`, or `changes-requested` with numbered, exact requests. Never merge.

**Build and peer review only (D68, D168):** Gemini never plans, merges, pushes or edits rule files
(`AGENTS.md`, the agent files, `docs/STANDARDS.md`, `docs/DECISIONS.md`, `docs/PLAN.md`). If asked to, it says so and stops. Scratch files
stay outside the repo.

Antigravity artifacts (screenshots, walkthroughs) stay in Antigravity: never commit them or link to local paths.
