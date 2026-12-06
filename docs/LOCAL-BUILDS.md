# Local builds (D142 — pilot)

> Goal: move build tokens off the cloud. Cloud agents plan, split and review; open models on the Owner PC build small,
> fully specified subtasks unattended. Slow is fine; unclear is not.

## Machine and models (Owner PC, dev tools only)
- Ollama 0.40+ (`OLLAMA_CONTEXT_LENGTH=65536`, flash attention, `q8_0` KV cache, 1 model loaded, 1 request at a time;
  the Ollama app's own context slider must match, it wins over the variable).
- Builder `qwen3-coder:30b`; challenger `flint-1.1:40b-a2b-q4_K_M` (pilot compares them); checker `mimo-v2.6:9b-q4_K_M`.
- Runner: a coding-agent CLI driving Ollama (Aider or Codex CLI `--oss`; installing one needs the Owner's OK).
- Never shipped, never called by product code (product AI goes through the AI gateway only, D14). The runner never
  reads `backend/.env` or OpenBao, and never pushes.

## Which tasks (the planner decides, in the parent task: `**Builder:** Local (D142)`)
Eligible: contracts (Zod + types from a written spec), fixtures and mocks, MSW handlers, services, screens,
components, stories, tests. **Not eligible** (cloud builders only): anything touching auth, permissions or access maps,
RLS, migrations, OpenBao, Keycloak, Lago, the AI gateway, the offline outbox, Docker / Helm / CI, design tokens, rule
files, or a V-1…V-7 concern.

## Flow (board status of the parent task)
1. **Split** — `in-progress`, owner Codex or Gemini (the splitter). Read the parent task and its files; write
   `docs/tasks/stage-N/NEX-###/S1.md`, `S2.md`, … from `docs/templates/SUBTASK.md`, and list them under `## Subtasks`
   in the parent. Splitting never changes the parent's `Files`, scope, acceptance checks or decisions; anything unclear
   goes under the parent's `Questions` and the split stops. Work in the worktree `../NexusCampus-AI-local` on branch
   `task/NEX-###` (`AGENTS.md` §3.8). Then set owner `Local`.
2. **Build** — `in-progress`, owner `Local`. The runner takes subtasks in order (respecting `Depends on`), one at a time:
   - builder edits only the subtask's `Change` files; run the subtask's `Check`;
   - checker (mimo) answers pass / fail for each line of the subtask's checker list against the diff;
   - both pass → commit `wip: NEX-### S#`, subtask `built`; otherwise feed the errors back and retry;
   - after **3 failed attempts** → subtask `blocked` with the last error (≤ 10 lines); continue with subtasks that do
     not depend on it. Each attempt is logged in the subtask's `Builder log`.
3. **Pre-review** — `pre-review`, owner Codex or Gemini (not a cloud agent that built a subtask). Re-split a blocked
   subtask once, or build it yourself; run `fnm exec --using=24 -- pnpm --dir frontend review:check` (and
   `backend-check` if touched) until green; fix small issues; check the parent's acceptance checks. Then squash all
   `wip:` commits into the **one** `NEX-###: …` commit (`git reset --soft $(git merge-base main HEAD)`, task branch
   only, never pushed) with the handoff, a `Local stats:` line and `ready-for-review`. Write the pre-review note
   (≤ 10 lines) in the handoff: what was fixed, which subtasks a cloud agent built.
4. **Final review and merge** — Claude (Codex when backup lead), as for any task (`CLAUDE.md`, D32: one `review:`
   commit, one merge). During the pilot every Local task gets the full review.

## Split rules (the reason this works)
- One subtask = one small step: ≤ 2 files changed (plus own lines in shared list files, `AGENTS.md` §3.3),
  about ≤ 150 changed lines, ≤ 4 files to read, ≤ 40 lines of subtask file.
- Name a **pattern file** to copy (an existing, merged file of the same kind).
- Write every name: paths, exports, props and types, Zod fields, routes, message keys.
- Write every text key with `en`, `hi`, `ta` and a description; the builder never translates.
- Write the test (or exact test cases with expected values) and one scoped check command.
- Leave no choice: never "choose", "decide", "if needed", "as appropriate", "etc.". Masking, roles and offline level
  are stated, not implied.

## Pilot (3 Stage 5 tasks, then the Owner decides: keep, change or stop — next decision)
Handoff line per task: `Local stats: subtasks N · green first try N · attempts N · blocked N · built by cloud N ·
builder <model> · wall time h:mm · pre-review fixes N · final review rounds N`.
