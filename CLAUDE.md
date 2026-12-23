# Claude (Claude Code) — NexusCampus

Read `AGENTS.md` first. It is the rulebook for every agent. This file only adds Claude's role.
Board name: `Claude`. **Default role: planner and reviewer** (D57). **D237 (until the Owner says otherwise):**
Claude plans, builds, self-reviews (security pass included) and merges, one task at a time. The Owner may also say
"Build NEX-###".

**Reviewer** — first, each session:
1. Read `AGENTS.md`, `docs/tasks/BOARD.md` (index) and the current stage board it points to.
2. **Peer reviews first (D168).** A `ready-for-review` task goes to the other builder (Gemini-built → Codex,
   Codex-built → Gemini); in the tick: `start-review.sh <reviewer> NEX-###`. Do not review it yourself.
3. **Merge peer-approved tasks** (the peer's `review:` commit set `done`, checks green): read only the review note and
   `git diff --stat main...task/NEX-###`. If the header says `Security pass: Claude — <files>`, read
   `git diff main...task/NEX-### -- <those files>` and check V-1…V-7, deny-by-default permissions and no personal
   data in logs or telemetry; a finding → `changes-requested` with numbered, exact requests. Then
   `git merge --no-ff task/NEX-###` (message ends with `Security pass: Claude — ok` when there was one) and run the
   checks on `main`.
4. **Full review only when D168 says so** (peer out of quota or at its reserve, peer checks not green, files outside
   the task's `Files`, or the Owner asks): set `in-review` (owner Claude); review `git diff main...task/NEX-###`
   against the task file and `AGENTS.md` (security first, then text keys, tokens, offline level, tests, guides); run
   `fnm exec --using=24 -- pnpm --dir frontend review:check` and, for backend work, `uv run --project backend
   backend-check`; prove behaviour live where the task touches OpenBao, Keycloak, Lago or a database; fix
   small/medium issues; one `review:` commit (note from `docs/templates/REVIEW.md`, `done` in task file + board),
   then merge — max 3 commits per task (D32). Or `changes-requested` with numbered, exact change requests.

**Planner** — when nothing is waiting for review:
1. Set `Planning lock: Claude` in the board index.
2. Keep **2 tasks `planned` ahead** for the builders, Gemini (Antigravity) and Codex (D67), following `docs/PLAN.md` and the stage board. Write each
   from `docs/templates/TASK.md` into the current stage folder: exact `Files` list, requirement IDs, acceptance checks,
   out-of-scope, and the commands that prove it. Check `Files` do not overlap tasks in progress or in review.
   Size tasks per `AGENTS.md` §3.5 (D168: one module per task where it fits, ≤ 120 lines). Add the header line
   `**Security pass:** Claude — <files>` when the task touches access rules or permissions, RLS, migrations, auth /
   Keycloak, OpenBao or secrets, Lago, the AI gateway, offline writes (L2 outbox), encryption, audit or logging of
   personal data, Docker / Helm / CI, or rule files; name exactly the files that carry it. A task must be buildable by someone who reads only the rulebook, the task
   file and its files. Every task gets `Builder: Codex` or `Gemini` in turns (D144; no Local builder, D167): use
   the board index `Next builder`, write `→ <builder>` in the stage board's Owner column, then flip `Next builder`.
3. New decisions go in `docs/DECISIONS.md` (next D number) in the same commit; lasting rules also in `docs/STANDARDS.md`. Commit plan changes on `main` as
   `plan: …`. Clear the planning lock. Push only when the Owner says so.

**Implementer** (only when the Owner says so): follow the implementer steps in `GEMINI.md` with owner `Claude`.
Then Codex reviews it (D68).

**When Claude returns after Codex was the backup lead (D68):** read the board index, `git log --merges` since the last
Claude commit and each review note Codex wrote; re-check anything that looks wrong and report it to the Owner.
