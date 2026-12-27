# Stage 10 security review (NEX-871, NEX-873)

> 2026-12-27. Covers the home pages (M25 to M28), reports (M74), learner leave (M17), cameras (M92), the day rule for rights
> (NEX-885) and migrations `0200`–`0207`. Written and checked by Claude, who also built it; no second reviewer read it.
> Test paths are below `backend/tests/`.

## 1. Rules V-1 to V-7

| Rule | Stage 10 | Proof |
|---|---|---|
| **V-1** No standing access | A signed-in person without rights gets `403` on every route of these modules, but for 13 that show the person's own page or own cameras; those are empty, and are listed one by one. A right ends at midnight at the school, not at midnight UTC | `security/test_stage10_route_permissions.py`, `db/test_school_day.py` |
| **V-2** Keys | The address and sign-in of a recorder and the reason of a leave are sealed | `db/test_sealed_columns.py`, `db/stage7/test_m92.py` |
| **V-3** Approved access | The camera rights are all sensitive, so no provider grant and no API client can hold one | `db/test_permissions.py::test_camera_rights_never_leave_the_school` |
| **V-4** Operate without reading | Audits name fields, not values. After a whole camera day the address, user name, password and stream of the recorder are in no table, answer or log line. After the live test of the upgraded install (NEX-873) the logs of the API, worker and agent held no name or e-mail address | `db/stage7/test_m92_camera_day.py` |
| **V-5** Four eyes | Nobody can choose themselves as a viewer. Whoever chooses does not watch | `db/stage7/test_m92_viewers.py`, `test_m92_viewings.py` |
| **V-6** Self-hosted | Video goes from the recorder over the school's own server to the browser, on the school network only | `security/test_no_access.py::test_V6_*` (one named UDP port), `deploy/test_helm_chart.py` |
| **V-7** No open door | No route without a session was added | `security/test_no_access.py::test_V7_*` |

## 2. New doors

| Door | How it is closed | Proof |
|---|---|---|
| Watching a camera | No right opens it. A choice by name, for cameras, days and hours; checked before the view, before its first picture, every 10 seconds by the page and every 5 seconds by the worker | `db/stage7/test_m92_viewings.py` |
| Classroom cameras | Locked for each school until somebody with the right for the whole school confirms the local rules | `db/stage7/test_m92_viewers.py::test_classrooms_are_locked` |
| The server calls a recorder | Only private addresses inside networks that the installation names; no redirect is followed; the password leaves as a digest | `test_m92_probe.py`, `db/stage7/test_m92_health.py` |
| The video server | No access to the database, no order without the password, keeps nothing. Public addresses in the browser's offer are dropped | `test_m92_stream.py`, live proof in NEX-869 |
| From an incident to the recorder | Needs the camera right and the right that shows the incident. Names neither visitor nor crew; no recorded video | `db/stage7/test_m92_incidents.py` |
| Rows behind a figure of a report | The same place rule and field rights as the report; never kept; recorded without values | tests of M74 |
| Weekly summary | Counted with the rights of that moment; the message holds no number | tests of M28 |

## 3. Found and fixed in this stage

- **Rights ended at the wrong hour** (NEX-885, D352). In India a role that ended yesterday worked until 05:30. A test now refuses the
  UTC day in every rule of `core` and `modules`.
- **A picture could have left the school network** (NEX-869): the browser could name public addresses to the video server.
- **The incident list failed** at an institution with a gate but no transport (NEX-886). Nothing was shown to the wrong person.
- **The time of a refused visitor moved** when the photo was removed later (NEX-870).

## 4. Still open

- **No real camera or recorder was tried.** The steps are in [STAGE-10-DEVICE-TEST.md](STAGE-10-DEVICE-TEST.md).
- **The law.** Whether classrooms may be watched, and how long recordings, the viewing log and the checks of incidents may be kept,
  differs by country. Until a legal check, classrooms stay locked at each school and the logs are kept.
- A chosen person can still photograph the screen. The page asks them not to; the log says who watched when.
- A bus with a camera has its recorder on the bus: it is reachable only while the bus is on the school network.
- Some figures on the home page count for the whole customer, because their lists do not follow the campus yet: lesson plans, staff
  leave, purchases, repairs, service requests and out-passes ([Stage 8](STAGE-8-SECURITY.md), part 4). Only counts are shown.
- No outside penetration test was done.
