# Stage 9 — Connected campus · task board

> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). **SP** = security pass (D168).
> Ideas are in [`ENHANCEMENTS.md`](../../ENHANCEMENTS.md), without the `ENH-` prefix here. Rules: [`STANDARDS.md`](../../STANDARDS.md).

**Step:** list and order approved by the Owner on 2026-12-24 (D310). Starts after Stage 8 is released.
**Goal:** buses, gates, trips and devices work with the real learners of Stage 8, and every child is accounted for from home to school and back.
**Builder:** Claude, one task at a time (D237) · **Tasks:** 31 (NEX-821–850, 875), checked again when the stage opens

## How this stage works
- A person releases a child, never a device. Scans, roll calls and handovers are only added, never changed.
- Bus, trip and gate attendance works offline and is sent later.
- Positions are kept only while a trip is running. A learner's location is never recorded.
- Everything also works by hand when a school has no devices.
- The Owner tries the build after **Bus attendance**, after **Trips and long journeys** and at NEX-849.

## Needed from the Owner

| What | Before |
|---|---|
| OK for the new rights in NEX-821: bus attendance taker, student bus leader, reader in-charge | NEX-821 |
| How long bus positions and door events are kept (open since Stage 7) | NEX-842, NEX-846 |
| The map for the live bus view: an open-source map or a paid provider. The product has no map today | NEX-875 |
| A real attendance reader and a bus tracker to test with, and the GPS company's details if one is used | NEX-848 |

## Bus attendance

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-821 | Rights for this stage: who may take bus attendance, lead a bus as a student, or be in charge of a reader — **SP** | draft | — | 820 | M52-011, M52-012, M80-006 |
| NEX-822 | Bus trips (M52): make daily trips from the calendar, use a spare bus or driver | draft | — | 821 | M52-001 |
| NEX-823 | Attendance takers (M52): driver, cleaner or teacher on their own bus and day, with a backup person — **SP** | draft | — | 821, 822 | M52-011 |
| NEX-824 | Student bus leader (M52): marks the list, staff on the bus confirm it — **SP** | draft | — | 823 | M52-012 |
| NEX-825 | Driver and crew day (M52): trips, stops, safety checklist before leaving, SOS | draft | — | 823 | M52-004, M52-010 |
| NEX-826 | End of trip (M52): who is still on board, empty bus check, suggestion for class attendance — **SP** | draft | — | 823 | M52-005 |
| NEX-827 | Family messages (M52): boarded, reached school, got off, own child only — **SP** | draft | — | 826 | M52-003 |
| NEX-828 | Change of pickup for one day (M25, M52, M60): request, school confirms, bus and gate are told — **SP** | draft | — | 823 | M25-002, M52-006 |
| NEX-829 | Bus breakdown (M52): move riders to another bus and check that nobody is missed — **SP** | draft | — | 826 | M52-007 |

## Trips and long journeys

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-830 | Trips for every institution type (M66); adult learners give their own consent — **SP** | draft | — | 820 | M66-009 |
| NEX-831 | Attendance points (M66): planned counts from leaving school to coming back — **SP** | draft | — | 830 | M66-004 |
| NEX-832 | Buses and groups on a trip (M66) | draft | — | 824, 831 | M66-005 |
| NEX-833 | Overnight stays (M66): room list, night and morning checks — **SP** | draft | — | 831 | M66-006 |
| NEX-834 | Joining or leaving on the way, and a missing learner (M66, M85) — **SP** | draft | — | 832 | M66-007, M66-008 |
| NEX-835 | Long journeys and hired buses (M52, M66): rest stops, relief driver, vehicle papers | draft | — | 832 | M52-013 |
| NEX-836 | Outside events, matches and exams use the same attendance (M64, M65); days away are suggested to class attendance | draft | — | 831 | M66-009, M17-007 |
| NEX-837 | Trip readiness (M66): missing consents, payments, staffing, arrival messages — **SP** | draft | — | 830 | M66-001, M66-002 |

## Gate

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-838 | Gate desk (M60): who is inside, late slips, register in Excel and PDF — **SP** | draft | — | 820 | M60-001 |
| NEX-839 | Pickup at the gate (M60): check rights, one handover for each child, several gates — **SP** | draft | — | 828, 838 | M60-003, M60-004 |

## Connections and devices

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-840 | Connector setup (M75): choose, enter settings, test, switch on, warn when one goes silent — **SP** | draft | — | 820 | M75-001, M75-002 |
| NEX-841 | Device adapters and a simulator (M80): attendance readers, gates and trackers — **SP** | draft | — | 840 | M80-001 |
| NEX-842 | Attendance readers that name a person (M80, M60); ordinary door readers still never do — **SP** | draft | — | 821, 841 | M80-002, M60-002 |
| NEX-843 | Reader in-charge (M80): check scans, hand over, take over when unavailable — **SP** | draft | — | 842 | M80-006 |
| NEX-844 | Trial week (M80): readers run beside manual attendance and are compared | draft | — | 843 | M80-003 |
| NEX-845 | Bus, gate and class compared (M17): boarded but not at school, at school but not in class — **SP** | draft | — | 826, 839, 842 | M17-004 |

## Live bus

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-846 | Bus position sources (M52, M80): tracker, GPS company, driver or staff phone, main and backup; changes D303 — **SP** | draft | — | 822, 841 | M52-002 |
| NEX-875 | Map and stop locations (M52): staff set each stop on the map; stops saved at 0, 0 are listed and left out until set — **SP** | draft | — | 821 | M52-014 |
| NEX-847 | Live bus map (M52): arrival times, trip replay, delay and silent-tracker alerts; families see their own bus — **SP** | draft | — | 827, 846, 875 | M52-002, M52-003 |

## Finish

| ID | Title | Status | Owner | Depends on | Ideas |
|---|---|---|---|---|---|
| NEX-848 | Test with a real reader and tracker | draft | — | 844, 847 | M80-001 |
| NEX-849 | Owner review build: walkthrough and feedback | draft | — | 845, 848 | — |
| NEX-850 | Harden and release: offline, languages, accessibility, security, install, upgrade, guides — **SP** | draft | — | 849 | — |

## Not in this stage
- Cameras and role dashboards (Stage 10).
- Fuel and service records, bus seats and fees (M52-008, M52-009); visitor flows (M60-006); face recognition; iPhone apps.
