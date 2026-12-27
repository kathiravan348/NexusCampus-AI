# Stage 10 — Dashboards & cameras · task board

> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). **SP** = security pass (D168).
> Ideas are in [`ENHANCEMENTS.md`](../../ENHANCEMENTS.md), without the `ENH-` prefix here. Rules: [`STANDARDS.md`](../../STANDARDS.md).

**Step:** released 2026-12-27 (D353): [`STAGE-10-RELEASE.md`](../../review/STAGE-10-RELEASE.md). Still open: real devices (871 part 2, 883). List and order approved by the Owner on 2026-12-24 (D310).
**Goal:** each person opens the product and sees what needs doing, and the people chosen by the admin can view cameras safely.
**Builder:** Claude, one task at a time (D340); both full checks on `main` once per 5 to 10 tasks (last: 2026-12-27 with NEX-873: both green) · **Tasks:** 27 (NEX-851–873, 883–886), checked again when the stage opens

## How this stage works
- Dashboards come first; cameras do not depend on them and can move earlier if the Owner wants.
- A dashboard shows only what the viewer may already see. A figure says when it was last updated and when data is incomplete.
- Cameras are the new module M92 (D346). Video stays on the school's own recorder and never reaches Nexus Control.
- Parents, learners and support staff such as drivers and cleaners can never be chosen as camera viewers.
- No face recognition and no automatic attendance from cameras.
- The Owner tries the build after **Dashboards**, after **Cameras** and at NEX-872.

## Needed from the Owner

| What | Before |
|---|---|
| The three or four figures each role should see first; until then the planner's choice (D342) | any time |
| A legal check of classroom viewing and of how long recordings are kept, for each country (until then classrooms stay locked at each school, D349) | NEX-873 |
| A real camera and recorder to test with | NEX-871 |
| A real attendance reader, a bus tracker or GPS company, and a map file | NEX-883 |

## Dashboards

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-851 | Shared dashboard parts: figure, trend, comparison and "needs attention" card, with last update | done | Claude | 850 | M28-001 |
| NEX-852 | Needs-attention list (M27, M28): approvals, overdue work and unfinished registers in one place — **SP** | done | Claude | 851 | SHARED-008 |
| NEX-853 | Home for principals and administrators (M28) | done | Claude | 852 | M28-001 |
| NEX-854 | Home for teachers and class teachers (M27, M28) | done | Claude | 852 | M28-001, M27-002 |
| NEX-855 | Home for accountants (M28) | done | Claude | 852 | M28-001 |
| NEX-856 | Home for transport and gate staff (M28) | done | Claude | 852 | M28-001 |
| NEX-857 | Home for parents and learners (M25, M26) — **SP** | done | Claude | 851 | M28-001, M25-003 |
| NEX-858 | More report sources (M74): marks, exams, admissions, transport and library — **SP** | done | Claude | 850 | M74-001 |
| NEX-859 | Deeper reports (M74): trends, comparisons, and open a number to see its rows — **SP** | done | Claude | 858 | M74-002 |

## A dashboard in each module

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-860 | Core modules: admissions, learners, attendance, fees, marks, exams | done | Claude | 851, 859 | M28-001 |
| NEX-861 | Teaching modules: homework, tests, courses, library, early years | done | Claude | 851, 859 | M28-001 |
| NEX-862 | Staff and office modules: HR, leave, payroll, stock, purchasing, service desk — **SP** | done | Claude | 851, 859 | M28-001 |
| NEX-863 | Campus modules: transport, hostel, canteen, store, events, trips; health and safeguarding are left out | done | Claude | 851, 859 | M28-001 |
| NEX-864 | Saved views and a weekly summary (M28) — **SP** | done | Claude | 853 | M28-002 |
| NEX-884 | Learner leave screens (M17): a family asks, staff decide; the server has it, the app has no page — **SP** (found in NEX-857; OK of the Owner on 2026-12-26) | done | Claude | 857 | M25-003 |

## Cameras

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-865 | Camera module (M92): shapes, rights and catalogue entry — **SP** | done | Claude | 850 | CAM-001, CAM-003 |
| NEX-866 | Camera and recorder list: building, gate, classroom, bus; private places refused — **SP** | done | Claude | 865 | CAM-001 |
| NEX-867 | Recorder health: offline, covered, wrong clock, gaps in recording — **SP** | done | Claude | 866 | CAM-002 |
| NEX-868 | Who may watch: the admin chooses people, rooms and hours; people are told about cameras — **SP** | done | Claude | 866 | CAM-003 |
| NEX-869 | Live view on the school network: every view is logged and access can end at once — **SP** | done | Claude | 868 | CAM-003 |
| NEX-870 | From a bus or gate incident to the right moment on the recorder — **SP** | done | Claude | 869 | CAM-004 |
| NEX-886 | Camera incidents for a school without transport (found in NEX-873) — **SP** | done | Claude | 870 | CAM-004 |

## Finish

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-871 | Camera privacy and security check, with a real camera and recorder — **SP** (part 1 without equipment is done; part 2 waits for the devices, [steps](../../review/STAGE-10-DEVICE-TEST.md)) | planned | — | 867, 870 | CAM-001, CAM-002, CAM-003 |
| NEX-872 | Owner review build: [walkthrough](../../review/STAGE-10-WALKTHROUGH.md) (feedback of the Owner stays on the checklist) | done | Claude | 851–871 | — |
| NEX-873 | Harden and release: offline, languages, accessibility, security, install, upgrade, guides — **SP** ([report](../../review/STAGE-10-RELEASE.md)) | done | Claude | 872 | — |

## Moved from Stage 9

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-883 | Test with a real reader and tracker (M80, M52), with the [steps](../../review/STAGE-9-DEVICE-TEST.md) and results table; starts when the Owner has the devices, any other task may go first (D339) — **SP** | draft | — | the Owner's devices | M80-001 |
| NEX-885 | Access ends with the day at the school: role assignments, class reach and the other rules that count days in UTC, so in India a right that ended yesterday lasts until 05:30 — **SP** | done | Claude | — | V-1 |

## Not in this stage
- Clip sharing with approval, anonymous alerts and the coverage test (CAM-005 to CAM-007); campus displays and bells; AI summaries.
- Exception requests for M12, M17, M18, M20 and M21 (SHARED-002). They have no stage yet.
