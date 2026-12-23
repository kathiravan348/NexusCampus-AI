# NexusCampus — Board index

> Read this first, then **only the current stage's board**. Never read boards of done or future stages.
> Task IDs `NEX-###` are global and never reused; each task file lives in its stage folder.

**Planning lock:** —
**Next builder:** Claude — plans, builds, self-reviews and merges, one task at a time (D237). No new Codex or Gemini work; the tick is paused
**Current stage:** Stage 7 — Enterprise & ecosystem, build (frozen, D284): [`stage-7/BOARD.md`](stage-7/BOARD.md)

| Stage | Name | Board | Tasks | Status |
|---|---|---|---|---|
| 1 | Platform foundation | [`stage-1/BOARD.md`](stage-1/BOARD.md) | NEX-001–065 (025–026 withdrawn) | **done** — released 2026-11-21 (D54) |
| 2 | Nexus Control & delivery | [`stage-2/BOARD.md`](stage-2/BOARD.md) | NEX-066–145 (138 moved out, D64) | **done** — released 2026-11-23 (D70) |
| 3 | Core institution operations | [`stage-3/BOARD.md`](stage-3/BOARD.md) | NEX-146–209 (198, 209 withdrawn) | **done** — released 2026-11-26 (D86) |
| 4 | Teaching & learning | [`stage-4/BOARD.md`](stage-4/BOARD.md) | NEX-210–348 | **done** — released 2026-12-06 (D139) |
| 5 | People, finance & operations | [`stage-5/BOARD.md`](stage-5/BOARD.md) | NEX-349–494 (487, 490 withdrawn) | **done** — released 2026-12-17 (D191) |
| 6 | Campus life & services | [`stage-6/BOARD.md`](stage-6/BOARD.md) | NEX-495–655 | **done** — released 2026-12-21 (D215) |
| 7 | Enterprise & ecosystem | [`stage-7/BOARD.md`](stage-7/BOARD.md) | NEX-656–783 (685–710, 783 build step, D284; 711–737 Stage 6 completion, D218; 738–756 splits; 757 test fix; 758–782 splits) | **current** — every task done 2026-12-23; waits for the Owner's release ([checklist](../review/STAGE-7-RELEASE.md)) |

## Rules
- The planner opens the next stage's folder (`stage-N/BOARD.md` + task files) at the current stage's freeze, and
  updates this table (task range, status). Next free task ID is one above the highest ID in any stage board.
- A stage is `done` when every task in its board is `done` or `withdrawn` and the Owner approved its release.
- Cross-stage work (e.g. a fix to a done stage) is a new task in the **current** stage's board.
- Two stages may be active at once only if the Owner says so; then both are marked **current** here.
