# Stage 10 release checklist (NEX-873)

> 2026-12-27. **Release approved by the Owner 2026-12-27 (D353).** Security: [STAGE-10-SECURITY.md](STAGE-10-SECURITY.md). Try it:
> [STAGE-10-WALKTHROUGH.md](STAGE-10-WALKTHROUGH.md).

## 1. Results

| Check | Result |
|---|---|
| Frontend | Pass: format, lint, types, 7,447 tests in 1,099 files, build |
| Backend (database required) | Pass: 2,274 tests; ruff and mypy clean |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | 118 of 119 passed in 8.5 minutes (target 3 minutes not met). The last one met a start file that Chrome dropped under load, and the page repaired itself (D282); alone it passed 3 of 3 |
| Rights of the routes for a person without rights | Pass: `403` on more than 70 routes but for 13, which are listed one by one and show nothing |
| Compose: Stage 9 install with demo data, upgraded | Pass: schema `0199` → `0207`; no table lost a row; 8 new tables, 4 new rights |
| Same install: Stage 10 screens on real data, as administrator, teacher, learner and parent | Pass after one fix, at Riverside, Apex and Little Steps: the 29 modules this stage touched, with every tab the administrator has |
| Same install: backup, check, restore, export of one institution | Pass: 542 tables, 7,843 rows, equal after restore |
| One camera day with a pretend recorder and video server | Pass (`db/stage7/test_m92_camera_day.py`). **No real camera or recorder was tried** |
| Helm chart | Pass: lint, schema and rendering, with the video server. Not tested on a live cluster |
| Texts | Every text exists in English, Hindi and Tamil. Hindi and Tamil are machine drafts; the 410 new ones are in `TRANSLATIONS.csv` |
| Guides | User, API and database guides follow the changes; an install needs new settings only for cameras |

Found by the live screens and fixed: **Cameras**, **Incidents** failed at an institution with a gate but no transport (NEX-886).

## 2. Not in this release

| Area | What is missing |
|---|---|
| Real cameras | The connection follows the official documents of the recorders and was never tried with one ([steps](STAGE-10-DEVICE-TEST.md)) |
| Live picture | Works on the school network only. A recorder that sends H.265 only shows no picture |
| Law | No legal check of classroom viewing, or of how long recordings, the viewing log and incident checks may be kept. Classrooms are locked at each school until it confirms its own rules; NexusCampus deletes none of the logs |
| Recorded video | Is watched on the recorder itself; the product names the camera and the time |
| Home figures by campus | Six kinds of work are still counted for the whole customer: see the security review, part 4 |
| Homes of accountants, transport and gate staff | Tested on the server, never seen with a real person: the demo has none |
| AI | No live model |

## 3. For the Owner

1. Try the review build and write down what should change; each change becomes a new task.
2. ~~Approve the release of Stage 10.~~ Approved 2026-12-27 (D353). The other items stay open.
3. A camera and a recorder for the test (NEX-871, part 2); a reader and a tracker, or a GPS company (NEX-883).
4. The legal check for each country, before a school opens classroom viewing.
5. Whether teachers who also drive a school bus may be chosen for classroom cameras. Today they may not.
6. Native check of the Hindi and Tamil texts ([TRANSLATIONS.md](TRANSLATIONS.md)).
