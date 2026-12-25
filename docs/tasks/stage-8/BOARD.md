# Stage 8 — Real records & papers · task board

> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). **SP** = security pass (D168).
> Ideas are in [`ENHANCEMENTS.md`](../../ENHANCEMENTS.md), without the `ENH-` prefix here. Rules: [`STANDARDS.md`](../../STANDARDS.md).

**Step:** list and order approved by the Owner on 2026-12-24 (D310). In build.
**Goal:** a new institution starts empty and completes one academic year, with no demo data and no developer help.
**Builder:** Claude, one task at a time (D237) · **Tasks:** 36 (NEX-786–820, 874) · **Migrations:** from `0155`, one at a time

## How this stage works
- The modules and their read screens already exist. Each task adds the missing writes for one module: input contract, mock, API, screen, texts in three languages, tests and guides.
- Released read shapes stay as they are; new writes are added input shapes (D96). A task that needs more says so and asks the Owner.
- Existing `manage` rights are used. A new right needs the Owner's OK.
- The Owner tries the build after **People**, after **Daily work** and at NEX-819, instead of only at the end.
- The daily-work and marks groups may run in either order once **People** and **Papers** are done.

## Setup

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-786 | Staff sign-in (M02): a staff profile with each staff invite, and for accounts that have none — **SP** | done | Claude | — | M02-005 |
| NEX-874 | Nobody can give more rights than they hold (M02): roles, accounts, single sign-on — **SP** | done | Claude | 786 | — |
| NEX-787 | First academic year (M01): create a calendar, copy last year, check the first teaching week | done | Claude | — | M01-001, M01-002 |
| NEX-788 | Canteen allergy block (M54): no override for severe, anaphylaxis or unknown — **SP** | done | Claude | — | M54-003 |
| NEX-789 | Programmes, year levels and subjects (M15), with starter templates per institution type — **SP** | done | Claude | 787 | M15-001, M15-003 |
| NEX-790 | Staff records (M47): create and edit, connected to the staff profile — **SP** | done | Claude | 786 | M47-001 |
| NEX-876 | HR lists (M47): positions, staff records and onboarding tasks only for the places of the reader — **SP** | done | Codex | 790 | — |
| NEX-791 | Class groups, their subjects and teachers (M15) — **SP** | done | Claude | 789, 790 | M15-002 |
| NEX-792 | Go-live switch and readiness list (M01): no message or invoice reaches families before go-live — **SP** | done | Claude | 787 | M01-003 |

## People

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-793 | Learners (M13): create, edit and enrol, with a duplicate check — **SP** | done | Claude | 789 | M13-001 |
| NEX-794 | Families (M14): households, guardians and pickup people — **SP** | done | Codex | 793 | M14-001 |
| NEX-795 | Guardian and learner invites (M02), connected to the person on record — **SP** | done | Codex | 794 | M02-003 |
| NEX-796 | Admissions (M12): walk-in, application, offer and waitlist — **SP** | done | Codex | 793 | M12-001, M12-002 |
| NEX-797 | Admissions (M12): enrol from an offer, cancel a place — **SP** | done | Codex | 794, 796 | M12-003, M12-004 |
| NEX-877 | Learners (M13): change class, go on leave, leave and come back — **SP** | done | Codex | 793 | — |
| NEX-878 | Families (M14): printed contact lists and pickup cards — **SP** | done | Codex | 794 | M14-001 |

## Import

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-798 | Import (M09): upload Excel or CSV, match columns, check rows before saving — **SP** | done | Codex | 793 | M09-001 |
| NEX-879 | Stage 8 batch repair: link colours and integration expectations | done | Codex | 793 | — |
| NEX-799 | Import (M09): save classes, staff, learners and guardians in the right order, retry failed rows — **SP** | done | Codex | 790, 794, 798 | M09-002, M09-007 |

## Papers and exports

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-800 | Shared paper maker: letterhead, three languages, A4 and receipts, private files — **SP** | done | Codex | — | SHARED-015 |
| NEX-801 | **Export** action on lists (M74): Excel, CSV, PDF and print — **SP** | done | Codex | 800 | M74-001 |

## Daily work

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-802 | Rooms and bell times (M16) | done | Codex | 787 | M16-001 |
| NEX-803 | Timetable (M16): build, check clashes and publish | done | Codex | 791, 802 | M16-003 |
| NEX-804 | Attendance (M17): create, submit and lock sessions — **SP** | done | Codex | 793, 803 | M17-001 |
| NEX-805 | Attendance card, monthly register and shortage list (M17), Excel and PDF — **SP** | done | Claude | 800, 804 | M17-003 |
| NEX-806 | Fee setup (M18): fee heads, plans, instalments and concessions — **SP** | done | Claude | 789 | M18-001 |
| NEX-807 | Fee work (M18): invoices, refunds and printed receipts — **SP** | done | Claude | 793, 800, 806 | M18-001 |
| NEX-808 | Financial year (M19): open, close, opening balances — **SP** | done | Claude | 807 | M19-001 |
| NEX-809 | Import (M09): opening balances, totals compared with the old system — **SP** | done | Claude | 799, 808 | M09-005 |

## Marks and results

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-810 | Assessments and grading schemes (M20) | done | Claude | 791, 793 | M20-001 |
| NEX-811 | Marksheets and class result sheets (M20), Excel and PDF — **SP** | done | Claude | 800, 810 | M20-001 |
| NEX-812 | Exams (M21): exams, papers, hall tickets and seating lists | done | Claude | 800, 802, 810 | M21-001 |
| NEX-813 | Report cards and transcripts (M22): make, approve, publish, replace — **SP** | done | Claude | 811 | M22-001 |
| NEX-814 | Certificates and ID cards (M23) — **SP** | done | Claude | 793, 800 | M23-001 |

## Year end and finish

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-815 | Year-end run on screen (M86): dry run, change, confirm, roll back | done | Claude | 793 | M86-001 |
| NEX-816 | Whole-year rehearsal (M86): placement, fees, staffing, promotion lists — **SP** | done | Claude | 808, 813, 815 | M86-002 |
| NEX-817 | Launch checklist (P15): counts and sign-off dates only reach Nexus Control — **SP** | done | Claude | 792, 799 | P15-001 |
| NEX-818 | First-year test: an empty installation runs one full year, for each institution type | done | Claude | 786–817 | First acceptance test |
| NEX-819 | Owner review build: walkthrough and feedback | done | Claude | 818 | — |
| NEX-820 | Harden and release: offline, languages, accessibility, security, install, upgrade, guides — **SP** | in-progress | Claude | 819 | — |

**For NEX-820 (found while building 813–818):**

- After an update, an open tab shows the raw "Failed to fetch dynamically imported module" error: offer a reload instead.
- Staff lists of report cards, marks and issued documents (M20–M22) are not narrowed to the place of the viewer.
- `useLearnerNames` reads only the first 200 learners.
- Cloud cells send launch progress only when `nexus-agent launch` is scheduled there.
- Invitation e-mail: try it with a real mail server; without one the account exists, but the screen does not say so.

## Not in this stage
- Bus, gate, journeys, live map and connectors (Stage 9); dashboards and cameras (Stage 10).
- Exception requests beyond the approvals each module already has; online payments; live AI; leave requests and notices from the P1 list.
