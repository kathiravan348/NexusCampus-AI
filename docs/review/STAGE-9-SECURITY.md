# Stage 9 security review (NEX-850, NEX-882)

> 2026-12-26. Covers attendance checks (M17), family messages (M25), transport (M52), gate (M60), trips (M66), connector setup
> (M75), devices (M80), migrations `0178`–`0199` and the map libraries. Written and checked by Claude, who also built part of it;
> no second reviewer read it. Test paths are below `backend/tests/`.

## 1. Rules V-1 to V-7

| Rule | Stage 9 | Proof |
|---|---|---|
| **V-1** No standing access | A signed-in person without rights gets `403` on 250 of 254 routes of these modules. The other 4 refuse for another reason and are listed one by one. All 33 new tables enforce row security | `security/test_stage9_route_permissions.py`; `security/test_no_access.py::test_V1_*` |
| **V-2** Keys | New free text about people is sealed: why somebody was left out of a count, name and phone of a hired driver | `db/test_sealed_columns.py`, `db/m66/test_trips_travel.py`, `db/m75/test_setup.py` |
| **V-3** Approved access | Unchanged | `security/test_no_access.py::test_V3_*` |
| **V-4** Operate without reading | Audits name fields, not values. Stage 9 added no log line to the API | the audit checks in the test file of each module |
| **V-5** Four eyes | A child is released by a person, never by a device. A student leader's list counts only after staff confirm it. An emergency needs two confirmations | `db/m52/test_pickup.py`, `db/m52/test_bus_leaders.py`, `db/m66/test_trips_missing.py` |
| **V-6** Self-hosted | The map is served by the installation; no outside map service is called | `deploy/test_helm_chart.py`, D335 |
| **V-7** No open door | No route without a session was added | `security/test_no_access.py::test_V7_*` |

## 2. New doors

| Door | How it is closed | Proof |
|---|---|---|
| Bus attendance by crew, teacher or student | Needs the right **and** the duty on that bus and day; names of that bus only | `db/m52/test_transport_duties.py`, `test_bus_crew.py`, `test_bus_leaders.py` |
| Live bus map | Families see their own child's bus, only while it runs. The vehicle has a position, a learner never | `db/m52/test_bus_map.py::test_who_sees_which_bus` |
| Position of a staff phone | Only during the trip and only from staff on that bus | `db/m52/test_position_sources.py` |
| Pickup changes and gate handover | Current link, court restriction and approval are checked by the server at the moment of handover; one handover for each child | `db/m52/test_pickup.py`, `db/m60/test_pickup.py` |
| Trips | A trip starts only with current consent and an approved risk assessment, with no override. The missing-learner screen and driver contacts are closed to API clients | `db/m66/test_trips_readiness.py`, `test_trips_missing.py` |
| Named attendance readers | Only a reader with that duty names a person. Fingerprint and face data cannot be stored. Late, repeated and copied messages are refused or counted once | `db/m80/test_readers.py`, `test_device_day.py` |
| Connector setup | Settings are tested before they are switched on; this screen takes no secret, and refuses one | `db/m75/test_setup.py` |

## 3. Found and fixed in this review (D337)

**Bus, gate and trip records of other places** (NEX-882). Staff with a right of M52, M60 or M66 at one campus could list the bus
stops, bus positions, gate restrictions, visitors and trips of every campus, and change some of them. A parent with trip rights
at another campus saw every learner on the child's trip. These records now follow the place of the right, for reading and for
writing. Proof: `db/first_year/test_connected_places.py`.

## 4. Still open

- **Staff lists of the other modules from Stages 4 to 7** follow the right, not the campus, as in the
  [Stage 8 review](STAGE-8-SECURITY.md), part 4. Of Stage 9 this holds for events (M64), sport (M65), connectors (M75) and
  devices (M80): clubs, teams, connectors and most devices have no campus. Other customers are never visible (row security).
- Vehicles, drivers, routes and the trip calendar are shared by all campuses of a customer. They name staff, never learners.
- Names of adults who travel on a trip are stored readable, as names of visitors are.
- Positions and door events that are past their time are hidden at once, but stay in the database.
- Real readers and trackers do not sign messages in our format. The small program that translates for them is a new door and
  needs its own review when the first model is chosen.
- No outside penetration test was done.
