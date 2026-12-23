# Stage 7 release checklist (NEX-710)

> 2026-12-23. **Release approved by the Owner 2026-12-23 (D308).** Security: [STAGE-7-SECURITY.md](STAGE-7-SECURITY.md). Try it:
> [STAGE-7-WALKTHROUGH.md](STAGE-7-WALKTHROUGH.md), notes in [STAGE-7-FEEDBACK.md](STAGE-7-FEEDBACK.md).

## 1. Results

| Check | Result |
|---|---|
| Frontend on `main` (`f0bb2e8b`) | Pass: format, lint, types, 6,971 tests, build |
| Backend on `main` (`34ca21c0`, database required) | Pass: 1,945 tests; ruff and mypy clean |
| Browser tests: personas, access (WCAG 2.2 AA, light and dark), en / hi / ta, 360 px, offline | Pass: 119 of 119 in 6.9 minutes (target 3 minutes not met) |
| Same answers from mock and real API | Pass: 55 answer types, every mock route of M73–M82 |
| Screens on real data | Pass: Riverside 10 screens and 33 tabs; Little Steps and Apex 7 screens and 23 tabs; no server error |
| Doors and visitors without internet | Pass: `test_m79_sync.py`, `test_m80_offline.py` (two servers in one test, no real hardware) |
| AI evaluation (test model) | Pass; no live model was used |
| Compose: Stage 6 install with demo data, upgraded | Pass: schema `0132` → `0154`; 442 tables, none lost; only system tables changed |
| Same install: Stage 7 screens, backup, restore, export of one institution | Pass: 498 tables, 7,742 rows, equal after restore |
| Helm chart | Pass: lint, schema and rendering. Not tested on a live cluster |
| Guides | API and database guides for M73–M82 |

NEX-710 (`34ca21c0`) changed no frontend file, so the frontend and browser results still hold.

## 2. Not in this release

| Area | What is missing |
|---|---|
| AI texts and suggestions | No live model writes them (D213 item 6); the demo shows examples |
| M73 | No screen creates shared items, group settings or franchise agreements |
| M75 | No connector to a named product; API clients only read; learning tools are registered by command |
| M76 | Publishing by command; themes and language packs are not used yet |
| M77 | Android only; apps and store pages are made by command |
| M78 | A website is made by command; pictures are not shown on public pages |
| M79 | A refused change can be settled but not opened on a screen |
| M80 | Gas meters cannot send figures; no screen for bus trackers |
| M81 | No file import; real emission factors need a source |

## 3. For the Owner

1. ~~Approve the release of Stage 7.~~ Approved 2026-12-23 (D308). The items below stay open.
2. Decide how long bus positions, door events and gate restrictions are kept.
3. Choose the source of the platform's emission factors.
4. Native check of the Hindi and Tamil texts ([TRANSLATIONS.md](TRANSLATIONS.md)).
5. Try real hardware (campus server, door reader, meter) and a store account before a school uses them.
6. Still open from Stage 6: live payment, SMS and AI providers; Helm on a live cluster; `ten-nb` (single sign-on) in a browser.
