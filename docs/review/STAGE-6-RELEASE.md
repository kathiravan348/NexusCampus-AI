# Stage 6 — release checklist

> For the Owner's release review (NEX-650), 2026-12-20, against the tree at d5236685. Migrations 0099–0116.
> Reviewer runs filled by Claude 2026-12-20. Fixes NEX-651–655 (migrations 0117–0119) merged 2026-12-21 (D213). Release approved by the Owner 2026-12-21 (D215). The security evidence and proposed remediation are in [STAGE-6-SECURITY.md](STAGE-6-SECURITY.md).

## 1. Result at a glance

| Area / run | Result |
|---|---|
| Security rules V-1…V-7 and D192 / D208 | Existing automated security tests passed in the full backend run. Findings and coverage gaps remain for Owner decisions; see the security report. |
| Builder backend (bt.cmd be, database required) | 1587 tests collected. First attempt failed at database setup while Docker Desktop was stopped; full rerun reached 100% with one M31 live storage failure, before storage was available. Exact failing test passed on the subsequent retry; all test failures resolved. |
| Builder backend lint (bt.cmd belint) | Pass — ruff lint/format (1100 files) and strict mypy (961 source files). |
| Builder task:check | Pass — format, lint and typecheck (24.65 s; budget 180 s). |
| Contract and route parity, part 1 (NEX-646 review) | Pass; 132 new routes, MOCK_ONLY empty; DB-required backend-check 1522 passed plus six storage tests passed on rerun, 574xx overrides. |
| Contract and route parity, part 2 (NEX-647 review) | Pass; 155 more routes (287 Stage 6, 673 overall), MOCK_ONLY empty; DB-required backend-check 1587 passed and lint/types clean. |
| Screens on real data (NEX-649 review) | Pass; ten-ax 7, ten-ls 9, ten-rv 15 screens, 0 backend 5xx; M68 is covered by parity only. |
| Frontend review:check on main | **Pass** — 815 files, 5,729 tests (Claude, main at d5236685; NEX-650 changes docs only) |
| Backend-check on main | **Pass** — `NEXUS_REQUIRE_DB=1 backend-check`: 1,587 passed, 0 failed (5 m 40 s); lint, format and mypy clean |
| Mock e2e (personas, axe light/dark, en/hi/ta, pseudo-locale at 360px, offline queue incl. L3 gate, muster, boarding, till and taps) | **Pass with load flake** — 71 passed, 2 failed (6 m 40 s; budget 180 s, 220 s over). Both failures were the 10 s page-heading wait (Riverside teacher `/campus/trips` desktop, Apex admin `/people/hr` 360 px); re-run alone 4 / 4 passed. Same load timeout as the Stage 5 known flake; Owner item 11 |
| AI evaluation (nexus-ai-eval, fake provider) | **Pass** — 5 / 5 |
| Demo seed (two runs, compare counts and sealed values) | **Pass** — dev DB at `0116`; `nexus-seed --clear`, then `nexus-seed` twice gave identical counts; the 32 sealed Stage 6 columns hold 106 values, all `v1:` |
| Guides | Both API and database indexes reference all 16 Stage 6 module guides in campus-life; all 32 files exist. |
| Compose install / upgrade / backup | Done 2026-12-23 from the released Stage 6: [STAGE-6-COMPLETION.md](STAGE-6-COMPLETION.md) (Owner item 8). |

## 2. Stage 6 build tasks

The board contains 134 active rows, 133 done and this task. D209 removed 22 withdrawn IDs from the table.

| Area | Build tasks |
|---|---|
| Alumni writes and controls | NEX-604, NEX-605 |
| Stage 6 access | NEX-606 |
| Module DB and API | NEX-607, 609, 611, 614, 616, 618, 620, 622, 624, 626, 628, 630, 633, 636, 638, 641 |
| Demo seed | NEX-643, NEX-644 |
| Route and contract parity | NEX-646, NEX-647 |
| Screens on real data | NEX-649 |

## 3. How the runs were done

Prior reviews ran with PostgreSQL required and the 574xx port overrides due to Windows-reserved ports. NEX-649 upgraded the dev database to 0116, re-seeded, ran nexus-keycloak-dev, nexus-dev and dev:real for the in and eu cells. The builder used bt.cmd be (full run about 14 minutes, followed by the one passing storage retry), bt.cmd belint, and task:check. The storage retry used the existing private test storage on loopback port 57433 after it was started. The development containers started for this run were stopped afterward. The existing Stage 6 walkthrough and feedback sheet remain available for the Owner review; the feedback result cells are blank. Reviewer runs (Claude, 2026-12-20): Compose `db redis keycloak vault` with the 574xx override plus the test store on 57433, `alembic upgrade head`, `nexus-seed --clear`, `nexus-seed` twice, `nexus-ai-eval`, `check-main.sh` (review:check + backend-check with the database), then `pnpm --dir frontend e2e` under the check lock.

## 4. Fixes found by the release runs

The security report records plain personal notes, contextual text and verification gaps. NEX-650 is a documentation task. The following Owner items specify proposed follow-up tasks.

## 5. Owner items before release

1. Carry over D191: review whole-table grants from Stages 4 and 5; confirm whether M89 incident notes and M90 minutes stay plain; complete native Hindi/Tamil review of Stage 5 texts; Compose install/upgrade/backup test of 0072–0098; live proof of M51, M71, M72 and M89 in SSO-only ten-nb.
2. Review all 30 personal-note/contextual-text finding candidates in the Stage 6 security inventory, by module. Proposed task(s): D190-style migrations, ciphertext guards, export registry, seed and parity coverage for personal free-text fields, including contextual JSON; decide treatment of institutional text that may incidentally name a person.
3. Review Stage 6 whole-table INSERT and the visitor_passes/emergency_events UPDATE grants with the earlier grant review. Proposed task: narrow column grants where required.
4. Proposed task: add database append-only protection on inherited M37 pickups, reject M60/M85 device-mismatched replay and enforce offline device requirement; add regression tests.
5. Proposed task: prove service-level permissions on the 107 module-only operations and ids-only audit/telemetry across all modules; the route walk found zero unguarded and zero wrong-module routes across 287 routes.
6. Proposed task: verify live AI generation has the approved inputs, excludes M61/M62 sealed text and labels outputs, with source/reason retention and human decision gates. Keep outside-provider generation deferred until configured.
7. Native-speaker review of Stage 6 Hindi and Tamil strings.
8. Compose install/upgrade/backup test of 0099–0116 on a Stage 5 install. *(2026-12-23: install, upgrade `0119` → `0133`, backup and restore done on a Stage 6 install with demo data, see [STAGE-6-COMPLETION.md](STAGE-6-COMPLETION.md) §4–5; the step from Stage 5 is not tested.)*
9. Live proof of M68 in SSO-only ten-nb (us region); parity already passed, employer portal links remain deferred (D204).
10. Release approval after reviewer results and disposition of findings.
11. Mock e2e now takes 6 m 40 s against a 180 s budget and two persona screens hit the 10 s heading wait under load (pass alone). Proposed task: split the e2e run or raise the per-screen wait for the persona sweep. *(2026-12-23: the persona tour is split and a dropped start script reloads once (NEX-736); 119 of 119 pass in 6.4 minutes. The 180 s budget is still exceeded.)*
