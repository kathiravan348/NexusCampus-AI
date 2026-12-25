# Stage 8 release checklist (NEX-820, NEX-880, NEX-881)

> 2026-12-25. **Release approved by the Owner 2026-12-25 (D331).** Security: [STAGE-8-SECURITY.md](STAGE-8-SECURITY.md).

## 1. Results

| Check | Result |
|---|---|
| Frontend (NEX-881) | Pass: format, lint, types, 7,161 tests, build |
| Backend (NEX-881, database required) | Pass: 2,094 tests; ruff and mypy clean |
| An empty installation runs one full year, for each of 8 institution types | Pass: `tests/db/first_year/test_year.py` |
| Owner review of the build (NEX-819) | "Good", no change asked |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | Pass: 119 of 119 in 7.6 minutes after NEX-881 (target 3 minutes not met). A first run found a year-end table that a keyboard could not scroll on a phone; fixed |
| Rights of 266 routes for a person without rights | Pass: 250 refuse, 16 listed one by one |
| Compose: Stage 7 install with demo data, upgraded | Pass: schema `0154` → `0177`; 499 tables, none lost, no row count changed; 3 new tables |
| Same install: first-year screens on real data | Pass: Little Steps and Apex, 19 screens and 39 tabs each; no failed request |
| Same install: backup, check, restore, export of one institution | Pass: 501 tables, 7,721 rows, equal after restore |
| Same install without a mail server: invite a person | Pass: the screen says the e-mail was not sent |
| Helm chart | Pass: lint, schema and rendering, with the new launch job. Not tested on a live cluster |
| Texts | Every text exists in English, Hindi and Tamil. Hindi and Tamil are machine drafts |
| Guides | API and database guides follow the changes; upgrade steps are unchanged |

## 2. Not in this release

| Area | What is missing |
|---|---|
| Staff lists of the other modules from Stages 4 to 7 | They follow the right, not the campus or class: see the security review, part 4 |
| Attendance | The monthly paper needs a role for the campus; a role for one class is not enough |
| Invitations | Not tried with a real mail server: that an e-mail arrives is not proven |
| Fees | No online payment |
| Approvals | No exception requests beyond the steps each module has |
| Families | No leave requests or notices from the P1 list |
| Bus, gate, live map, connectors; dashboards, cameras | Stages 9 and 10 |
| AI | No live model |

## 3. For the Owner

1. ~~Approve the release of Stage 8.~~ Approved 2026-12-25 (D331). The items below stay open.
2. Decide when the staff lists of the other modules from Stages 4 to 7 follow the campus and class. Recommended: before a customer
   with more than one campus uses those modules.
3. Try one invitation with a real mail server.
4. Look at what the Starter, Standard and Enterprise plans contain (`provisioning/plans.py`, D327).
5. Native check of the Hindi and Tamil texts ([TRANSLATIONS.md](TRANSLATIONS.md); the list is current).
6. Still open from Stage 7: how long bus positions, door events and gate restrictions are kept; source of emission factors;
   real devices and a store account; live payment, SMS and AI providers; Helm on a live cluster.
