# Stage 6 — Campus life & services · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). D168 sizes apply: one
> module per task, ≤ 120 lines; a split is noted in the row.

**Step:** design (D192; `docs/PLAN.md` → Stage 6) · **Modules:** M52–M56, M60–M62, M64–M70, M85 ·
**Module list and order:** approved by the Owner 2026-12-17 (D193).

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-495 | Contracts (M60): visitor passes (pre-registration, check-in / out, id kind + last 4), gate log (L3), gate restrictions; pickups reuse M37 `PickupCheck` | B | done | Claude | 146, 216 |
| NEX-496 | Contracts (M85): emergency events (drill / real), broadcasts, muster roll (L3), reunification (M14), crisis log, AI drafts (a person decides) | B | done | Claude | 495 |
| NEX-497 | Contracts (M61): clinic visits, medication and administration log, immunisations, allergies, health incidents — sealed `field_health`, restricted, no AI | B | done | Claude | 148 |
| NEX-498 | Contracts (M62): behaviour points, incidents, counselling sessions, safeguarding cases (restricted, sealed `field_health`), risk signals (off by default, a person decides) | B | done | Claude | 497 |
| NEX-499 | Contracts (M56): cards, wallets, append-only ledger, top-ups (provider reference only), guardian spending limits, access-control taps (L3) | B | done | Claude | 148 |
| NEX-500 | Contracts (M54): menus, allergen tags, meal plans, pre-orders, POS sales (L3, wallet), demand forecast (AI, a person decides) | B | done | Claude | 497, 499 |
| NEX-501 | Contracts (M55): campus store catalogue (uniforms, books, kits), stock, POS and online orders (L2, wallet), stock suggestions (AI) | B | done | Claude | 499 |
| NEX-502 | Contracts (M52): routes, stops, vehicles, drivers, trips, vehicle positions (never a child's), boarding scans (L3), delay alerts | B | done | Claude | 148 |
| NEX-503 | Contracts (M53): hostel blocks, rooms, allocations, roll calls (L2), out-passes (M60 gate), mess; allocation suggestions (AI) | B | done | Claude | 495 |
| NEX-504 | Contracts (M64): events, clubs, memberships, registrations, tickets, house points; event plan drafts (AI) | B | done | Claude | 146 |
| NEX-505 | Contracts (M65): teams, fixtures, training sessions, fitness records (restricted), results | B | done | Claude | 504 |
| NEX-506 | Contracts (M66): trips, trip versions, risk assessments (AI drafts), guardian consent per version, payments, roll calls (L2) | B | done | Claude | 148 |
| NEX-507 | Contracts (M67): recruiters, drives, applications, offers, guidance; résumé review and job matching (AI, a person decides) | B | done | Claude | 146 |
| NEX-508 | Contracts (M68): placements, logbooks, hours, employer reviews; logbook summaries (AI) | B | done | Claude | 507 |
| NEX-509 | Contracts (M69): international learners, visas and passports (kind + last 4 + files), exchange, credit transfer; checklist assistant (AI) | B | ready-for-review | Claude | 148 |
| NEX-510 | Contracts (M70): alumni, alumni events, donations, campaigns, endowment funds; donor segments and appeal drafts (AI) | B | planned | → Claude | 146 |
| NEX-511 | Stage 6 access (mock only, D192): permission codes, system-role grants, module entitlements, en / hi / ta texts | B | draft | — | 495–510 |
| NEX-512 | Stage 6 fixtures (part 1): M60, M85, M61, M62 for the 5 demo tenants and the Group | B | draft | — | 511 |
| NEX-513 | Stage 6 fixtures (part 2): M56, M54, M55, M52, M53 | B | draft | — | 512 |
| NEX-514 | Stage 6 fixtures (part 3): M64–M70 | B | draft | — | 513 |
| NEX-515 | MSW handlers + services: M60, M85, M61, M62 | B | draft | — | 512 |
| NEX-516 | MSW handlers + services: M56, M54, M55, M52, M53 | B | draft | — | 513, 515 |
| NEX-517 | MSW handlers + services: M64–M70 | B | draft | — | 514, 516 |
| NEX-518 | M60 Visitors & gate (offline L3 gate log) | C | draft | — | 515 |
| NEX-519 | M85 Emergency, safety & crisis (offline L3 muster roll) | C | draft | — | 515, 518 |
| NEX-520 | M61 Health centre (restricted, sealed, no AI) | C | draft | — | 515, 519 |
| NEX-521 | M62 Wellbeing, behaviour & safeguarding (restricted; risk signals off by default) | C | draft | — | 515, 520 |
| NEX-522 | M56 Campus card & wallet (offline L3 taps) | C | draft | — | 516, 521 |
| NEX-523 | M54 Canteen & meal plans (offline L3 POS, allergy checks) | C | draft | — | 516, 522 |
| NEX-524 | M55 Campus store (offline L2) | C | draft | — | 516, 523 |
| NEX-525 | M52 Transport (offline L3 boarding scans) | C | draft | — | 516, 524 |
| NEX-526 | M53 Hostel & boarding (offline L2 roll calls) | C | draft | — | 516, 525 |
| NEX-527 | M64 Events, clubs & activities | C | draft | — | 517, 526 |
| NEX-528 | M65 Sports & athletics | C | draft | — | 517, 527 |
| NEX-529 | M66 Trips & consent (offline L2 roll calls) | C | draft | — | 517, 528 |
| NEX-530 | M67 Placement & careers (AI suggestions, a person decides) | C | draft | — | 517, 529 |
| NEX-531 | M68 Internships & apprenticeships | C | draft | — | 517, 530 |
| NEX-532 | M69 International & mobility | C | draft | — | 517, 531 |
| NEX-533 | M70 Alumni & fundraising | C | draft | — | 517, 532 |
| NEX-534 | Stage 6 review build: walkthrough per persona × institution type, Playwright smoke | C | draft | — | 518–533 |
| NEX-535 | Stage 6 freeze (planner + Owner); build tasks planned at the freeze | — | draft | — | 534 |
| NEX-536 | Control screen tests: per-test limit above the wait, as campus (timeouts under the full run) | C | done | Claude | — |
| NEX-537 | Tiered checks (D194): `task:check` runs only affected Vitest tests and the build when needed; full `review:check` on `main` | D | done | Claude | — |
| NEX-538 | `backend-check` on several workers (D194): pytest-xdist, one test database per worker | D | done | Claude | — |
