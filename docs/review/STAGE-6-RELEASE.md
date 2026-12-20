# Stage 6 — release checklist

> For the Owner's release review (NEX-650), 2026-12-20, against the tree at d5236685. Migrations 0099–0116.
> Release approval is pending. The security evidence and proposed remediation are in [STAGE-6-SECURITY.md](STAGE-6-SECURITY.md).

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
| Frontend review:check on main | reviewer runs at review |
| Backend-check on main | reviewer runs at review |
| Mock e2e (personas, axe light/dark, en/hi/ta, pseudo-locale at 360px, offline queue incl. L3 gate, muster, boarding, till and taps) | reviewer runs at review |
| AI evaluation (nexus-ai-eval, fake provider) | reviewer runs at review |
| Demo seed (two runs, compare counts and sealed values) | reviewer runs at review |
| Guides | Both API and database indexes reference all 16 Stage 6 module guides in campus-life; all 32 files exist. |
| Compose install / upgrade / backup (0099–0116) | Owner item; pending. |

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

Prior reviews ran with PostgreSQL required and the 574xx port overrides due to Windows-reserved ports. NEX-649 upgraded the dev database to 0116, re-seeded, ran nexus-keycloak-dev, nexus-dev and dev:real for the in and eu cells. The builder used bt.cmd be (full run about 14 minutes, followed by the one passing storage retry), bt.cmd belint, and task:check. The storage retry used the existing private test storage on loopback port 57433 after it was started. The development containers started for this run were stopped afterward. The existing Stage 6 walkthrough and feedback sheet remain available for the Owner review; the feedback result cells are blank. Reviewer runs remain pending.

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
8. Compose install/upgrade/backup test of 0099–0116 on a Stage 5 install.
9. Live proof of M68 in SSO-only ten-nb (us region); parity already passed, employer portal links remain deferred (D204).
10. Release approval after reviewer results and disposition of findings.
