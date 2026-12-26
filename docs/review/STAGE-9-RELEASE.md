# Stage 9 release checklist (NEX-850)

> 2026-12-26. **Release approved by the Owner 2026-12-26 (D338).** Security: [STAGE-9-SECURITY.md](STAGE-9-SECURITY.md). Try it:
> [STAGE-9-WALKTHROUGH.md](STAGE-9-WALKTHROUGH.md).

## 1. Results

| Check | Result |
|---|---|
| Frontend (NEX-850) | Pass: format, lint, types, 7,302 tests, build |
| Backend (NEX-850, database required) | Pass: 2,161 tests; ruff and mypy clean |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | Pass: 119 of 119 in 8.2 minutes (target 3 minutes not met) |
| Rights of 254 routes for a person without rights | Pass: 250 refuse with `403`; 4 refuse for another reason and are listed one by one |
| Compose: Stage 8 install with demo data, upgraded | Pass: schema `0177` → `0199`; 502 tables, none lost, no row count fell; 33 new tables, 3 new rights |
| Same install: Stage 9 screens on real data, as administrator, teacher and parent | Pass: Little Steps and Apex, 10 screens and 40 tabs each; no failed request. M25, M52, M65, M66 and M80 were switched on for this |
| Same install: backup, check, restore, export of one institution | Pass: 534 tables, 7,794 rows, equal after restore |
| A reader and a bus tracker, from registration to withdrawal | Pass with simulated devices (`db/m80/test_device_day.py`). **No real device was tried** |
| Helm chart | Pass: lint, schema and rendering, with the map data claim. Not tested on a live cluster |
| Texts | Every text exists in English, Hindi and Tamil. Hindi and Tamil are machine drafts |
| Guides | API and database guides follow the changes; the only new step of an install is the optional map file |

The first run of the live screens opened no tab for one institution and still passed. The test now fails when nothing opens.

## 2. Not in this release

| Area | What is missing |
|---|---|
| Real devices | Common readers and trackers do not send our signed format. Each model needs a small translator program |
| Map | No map file is included or was tried; without one the screens show lists. Place names in Hindi or Tamil script were not checked |
| Live bus | No message to the office when a bus is late or silent; no warning about speed or leaving the route |
| Demo data of an install | No bus is running there; the moving bus is only in the review build |
| Family messages | No SMS, push or e-mail was sent to a real phone |
| Staff lists by place | Events, sport, connectors and devices follow the right, not the campus: see the security review, part 4 |
| Stored positions and door events | Hidden when their time is over, not deleted |
| AI | No live model |

## 3. For the Owner

1. Try the review build and write down what should change; each change becomes a new task (D339).
2. ~~Approve the release of Stage 9.~~ Approved 2026-12-26 (D338). The other items stay open.
3. Choose a reader and a tracker, or a GPS company, for the real test (NEX-883, [STAGE-9-DEVICE-TEST.md](STAGE-9-DEVICE-TEST.md)).
4. Decide whether hidden positions and door events are also deleted, and after how long.
5. Decide when the remaining staff lists follow the campus. Recommended: before a customer with more than one campus uses them.
6. Native check of the Hindi and Tamil texts ([TRANSLATIONS.md](TRANSLATIONS.md)).
7. Still open from Stage 8: an invitation with a real mail server; live payment, SMS and AI providers; Helm on a live cluster.
