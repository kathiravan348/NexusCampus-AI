# NexusCampus — Board index

> Read this first, then the current stage's board, when there is one. Task IDs `NEX-###` are global and never reused.

**Planning lock:** —
**Next builder:** Claude (D340)
**Current stage:** 11, planned and **waiting for the Owner's approval** (D355): [`stage-11/BOARD.md`](stage-11/BOARD.md). Nothing is in build. Stage 10 was released 2026-12-27 (D353).
**Waiting for devices of the Owner:** NEX-871 (part 2) and NEX-883: [`DEVICE-TESTS.md`](../review/DEVICE-TESTS.md)
**Next free task ID:** NEX-910 · **Next decision:** D357

| Stage | Name | Tasks | Released |
|---|---|---|---|
| 1 | Platform foundation | NEX-001–065 | 2026-11-21 |
| 2 | Nexus Control & delivery | NEX-066–145 | 2026-11-23 |
| 3 | Core institution operations | NEX-146–209 | 2026-11-26 |
| 4 | Teaching & learning | NEX-210–348 | 2026-12-06 |
| 5 | People, finance & operations | NEX-349–494 | 2026-12-17 |
| 6 | Campus life & services | NEX-495–655 | 2026-12-21 |
| 7 | Enterprise & ecosystem | NEX-656–785 | 2026-12-23 |
| 8 | Real records & papers | NEX-786–820, 874, 880–881 | 2026-12-25 |
| 9 | Connected campus | NEX-821–850, 875, 882 | 2026-12-26 |
| 10 | Dashboards & cameras | NEX-851–873, 883–886 | 2026-12-27 |
| 11 | Tamil Nadu demo & UI at real size | NEX-887–909 | planned |

Finished boards and task files are in git, for example
`git show docs-archive-stage10:docs/tasks/stage-10/BOARD.md` (Stages 8 to 10) or
`git show docs-archive-stage7:docs/tasks/stage-7/BOARD.md`.

## Rules
- To open a stage, the planner creates `docs/tasks/stage-N/BOARD.md` and its task files and adds a row here. A change to a
  released stage is a task in the current stage's board; with none open, the planner opens one first.
- A stage is `done` when every task is `done` or `withdrawn` and the Owner approved its release. Its lasting rules then
  move to `docs/STANDARDS.md` and its files are removed (D309).
- Two stages may be active at once only if the Owner says so.
