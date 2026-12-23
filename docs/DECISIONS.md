# NexusCampus — Decisions log

> New decisions go here, newest last, one short entry each. Rules that stay in force are in
> [`STANDARDS.md`](STANDARDS.md), with their D numbers. The full text of D1–D308 is in git:
> `git show docs-archive-stage7:docs/DECISIONS.md`.

| # | Date | Decision | Why |
|---|---|---|---|
| D308 | 2026-12-23 | **Stage 7 released (Owner, release review):** Stage 7 — enterprise & ecosystem (M73–M82, with the Stage 6 completion of D218) is released on local `main`, with the results and limits in `review/STAGE-7-RELEASE.md` and `review/STAGE-7-SECURITY.md`. The Owner items there stay open and are not decided by this approval: how long bus positions, door events and gate restrictions are kept; the source of the emission factors; the native check of the Hindi and Tamil texts; real hardware; live AI, payment and message providers; Helm on a live cluster. New work needs a new task and the Owner's go-ahead | The Owner approved the release on 2026-12-23 |
| D309 | 2026-12-23 | **Records cleaned up after Stage 7 (Owner: "Yes, clean up").** Lasting rules moved to `docs/STANDARDS.md`. Finished task files and stage boards, stage feedback, the release reports of Stages 1–6 and old notes are removed; this log keeps only current entries. D and NEX numbers never change and are never reused; the next task is NEX-786. Everything removed is in git under the tag `docs-archive-stage7` | The records had grown to 5 MB that nobody needs for new work |

## Requests
_(implementers note new dependencies or decision requests here; the planner moves them into the table)_

## Older numbers that code or guides still quote
These describe how something was built or who built it. The working rules among them are kept in `AGENTS.md`.

| # | About |
|---|---|
| D4 | Both agents may plan, review and build |
| D32 | Max 3 commits per task |
| D49 | Owner-away mode |
| D54 | Owner decisions |
| D55 | Stage 2 build starts before the freeze |
| D57 | Roles swapped (Owner) |
| D67 | Codex joins as a third agent (Owner) |
| D68 | Lead and backup lead; Gemini builds only (Owner) |
| D71 | Stage 3 opened (core institution operations: M08, M09, M12–M28, M86) |
| D76 | Stage 3 M86 rollover screen is read-only |
| D83 | Claude finishes Stage 3 alone while Codex and Gemini are at their weekly limits (Owner, 22:3x) |
| D86 | Stage 3 released (Owner, release review) |
| D102 | M37 / M38 build split (planner) |
| D112 | Write screens split one module per task (planner) |
| D118 | Builders check their own work; lighter models (Owner) |
| D131 | NEX-334 split (planner) |
| D139 | Stage 4 released (Owner, release review) |
| D143 | Weekly reserve for every agent (Owner) |
| D144 | Codex and Gemini are equal builders, in turns (Owner) |
| D146 | NEX-361 split (planner) |
| D153 | NEX-407 split (planner) |
| D167 | Local builds removed (Owner) |
| D168 | Bigger tasks, fewer Claude reviews (Owner) |
| D171 | Claude's weekly reserve is for the last two days (Owner) |
| D172 | Codex builds and self-reviews; Claude only plans (Owner) |
| D188 | Claude owns the rest of Stage 5: plans, builds, self-reviews and merges (Owner) |
| D191 | Stage 5 released (Owner, release review) |
| D215 | Stage 6 released (Owner, release review) |
| D231 | NEX-667 split (planner, D168 / D195 one module per task) |
| D237 | Claude plans, builds, self-reviews and merges; no Codex or Gemini work; the tick is stopped (Owner; in force, `AGENTS.md` §2) |

Only in git (agent roles, quotas, schedules, task splits, replaced choices): D6, D26, D27, D33, D34, D36, D65, D69, D72, D73, D74, D82, D88, D89, D90, D91, D92, D97, D101, D115, D116, D117, D119, D123, D124, D130, D141, D142, D145, D147, D148, D149, D150, D151, D152, D161, D169, D170, D186, D187, D193, D195, D198, D200, D201, D206, D207, D210, D217, D219, D220, D221, D222, D223, D224, D226, D232, D235, D249, D283.
