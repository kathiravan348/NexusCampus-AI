# Stage 6 — Campus life & services · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). D168 sizes apply: one
> module per task, ≤ 120 lines; a split is noted in the row.

**Step:** build (frozen D208, 2026-12-19; design D192; `docs/PLAN.md` → Stage 6) · **Modules:** M52–M56, M60–M62, M64–M70, M85 ·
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
| NEX-509 | Contracts (M69): international learners, visas and passports (kind + last 4 + files), exchange, credit transfer; checklist assistant (AI) | B | done | Claude | 148 |
| NEX-510 | Contracts (M70): alumni, alumni events, donations, campaigns, endowment funds; donor segments and appeal drafts (AI) | B | done | Claude | 146 |
| NEX-511 | Stage 6 access (mock only, D192): permission codes, system-role grants, module entitlements, en / hi / ta texts | B | done | Claude | 495–510 |
| NEX-512 | Fixtures (M60): visitors & gate for the 5 demo tenants (D195: one module per task) | B | done | Claude | 511 |
| NEX-513 | Fixtures (M85): emergency & crisis for the 5 demo tenants (D195: one module per task) | B | done | Claude | 512 |
| NEX-514 | Fixtures (M61): health centre for the 5 demo tenants (D195: one module per task) | B | done | Claude | 513 |
| NEX-515 | MSW handlers + services (M60): visitors & gate; wires Stage 6 access on the first (D195) | B | done | Claude | 512 |
| NEX-516 | MSW handlers + services (M85): emergency & crisis; wires Stage 6 access on the first (D195) | B | done | Claude | 513, 515 |
| NEX-517 | MSW handlers + services (M61): health centre; wires Stage 6 access on the first (D195) | B | done | Claude | 514, 516 |
| NEX-518 | M60 Visitors & gate screens, read only (D197: writes split to NEX-565 / 566) | C | done | Claude | 515 |
| NEX-519 | M85 Emergency & crisis screens, read only (D197: writes split to NEX-568 / 569) | C | done | Gemini | 516, 518 |
| NEX-520 | M61 Health centre screens, read only (restricted, sealed, no AI; D197: writes split to NEX-570 / 571) | C | done | Gemini | 517, 519 |
| NEX-521 | M62 Wellbeing, behaviour & safeguarding screens, read only (restricted, sealed; risk signals off by default, D199; D197: writes split to NEX-572 / 573) | C | done | Gemini | 552, 520 |
| NEX-522 | M56 Campus card & wallet screens, read only (D197: writes split to NEX-574 / 575) | C | done | Gemini | 553, 521 |
| NEX-523 | M54 Canteen & meal plans screens, read only (D197: writes split to NEX-576 / 577) | C | done | Gemini | 554, 522 |
| NEX-524 | M55 Campus store screens, read only (D197: writes split to NEX-578 / 579) | C | done | Gemini | 555, 523 |
| NEX-525 | M52 Transport screens, read only (D197: writes split to NEX-582 / 583) | C | done | Gemini | 556, 524 |
| NEX-526 | M53 Hostel & boarding screens, read only (D197: writes split to NEX-584 / 585) | C | done | Gemini | 557, 525 |
| NEX-527 | M64 Events, clubs & activities screens, read only (D197: writes split to NEX-586 / 587) | C | done | Gemini | 558, 526 |
| NEX-528 | M65 Sports & athletics screens, read only (D197: writes split to NEX-588 / 589) | C | done | Gemini | 559, 527 |
| NEX-529 | M66 Trips & consent screens, read only (D197: writes split to NEX-590 / 591) | C | done | Gemini | 560, 528 |
| NEX-530 | M67 Placement & careers screens, read only (AI suggestions, a person decides; D197: writes split to NEX-592 / 593) | C | done | Gemini | 561, 529 |
| NEX-531 | M68 Internships & apprenticeships screens, read only (D197: writes split to NEX-594 / 595) | C | done | Gemini | 562, 530 |
| NEX-532 | M69 International & mobility screens, read only (D197: writes split to NEX-596 / 597) | C | done | Gemini | 563, 531 |
| NEX-533 | M70 Alumni & fundraising | C | done | Gemini | 564, 532 |
| NEX-534 | Stage 6 review build: walkthrough per persona × institution type, Playwright smoke | C | done | Gemini | 518–533, 601–603 |
| NEX-535 | Stage 6 freeze (planner + Owner); build tasks planned at the freeze (D208) | — | done | Claude | 534 |
| NEX-536 | Control screen tests: per-test limit above the wait, as campus (timeouts under the full run) | C | done | Claude | — |
| NEX-537 | Tiered checks (D194): `task:check` runs only affected Vitest tests and the build when needed; full `review:check` on `main` | D | done | Claude | — |
| NEX-538 | `backend-check` on several workers (D194): pytest-xdist, one test database per worker | D | done | Claude | — |
| NEX-539 | Fixtures (M62): wellbeing & safeguarding for the 5 demo tenants (D195: one module per task; risk signals only in the opted-in tenant, D199) | B | done | Claude | 514 |
| NEX-552 | MSW handlers + services (M62): wellbeing & safeguarding, audited reads (D195, D199) | B | done | Claude | 539, 517 |
| NEX-540 | Fixtures (M56): campus card & wallet for the 5 demo tenants (D195: one module per task) | B | done | Codex | 539 |
| NEX-553 | MSW handlers + services (M56): campus card & wallet; wires Stage 6 access on the first (D195) | B | done | Codex | 540, 552 |
| NEX-541 | Fixtures (M54): canteen for the 5 demo tenants (D195: one module per task) | B | done | Codex | 540 |
| NEX-554 | MSW handlers + services (M54): canteen; wires Stage 6 access on the first (D195) | B | done | Codex | 541, 553 |
| NEX-542 | Fixtures (M55): campus store for the 5 demo tenants (D195: one module per task) | B | done | Codex | 541 |
| NEX-555 | MSW handlers + services (M55): campus store; wires Stage 6 access on the first (D195) | B | done | Codex | 542, 554 |
| NEX-543 | Fixtures (M52): transport for the 5 demo tenants (D195: one module per task) | B | done | Codex | 542 |
| NEX-556 | MSW handlers + services (M52): transport; wires Stage 6 access on the first (D195) | B | done | Codex | 543, 555 |
| NEX-544 | Fixtures (M53): hostel for the M53 demo tenants, Riverside and Northbridge (D195: one module per task) | B | done | Codex | 543 |
| NEX-557 | MSW handlers + services (M53): hostel; wires Stage 6 access on the first (D195) | B | done | Codex | 544, 556 |
| NEX-545 | Fixtures (M64): events & clubs for the 5 demo tenants (D195: one module per task) | B | done | Codex | 544 |
| NEX-558 | MSW handlers + services (M64): events & clubs; wires Stage 6 access on the first (D195) | B | done | Codex | 545, 557 |
| NEX-546 | Fixtures (M65): sports for the 5 demo tenants (D195: one module per task) | B | done | Gemini | 545 |
| NEX-559 | MSW handlers + services (M65): sports; wires Stage 6 access on the first (D195) | B | done | Codex | 546, 558 |
| NEX-547 | Fixtures (M66): trips & consent for the 5 demo tenants (D195: one module per task) | B | done | Codex | 546 |
| NEX-560 | MSW handlers + services (M66): trips & consent; wires Stage 6 access on the first (D195) | B | done | Codex | 547, 559 |
| NEX-548 | Fixtures (M67): placement for the 5 demo tenants (D195: one module per task) | B | done | Codex | 547 |
| NEX-561 | MSW handlers + services (M67): placement; wires Stage 6 access on the first (D195) | B | done | Codex | 548, 560 |
| NEX-549 | Fixtures (M68): internships for the 5 demo tenants (D195: one module per task) | B | done | Codex | 548 |
| NEX-562 | MSW handlers + services (M68): internships; wires Stage 6 access on the first (D195) | B | done | Codex | 549, 561 |
| NEX-550 | Fixtures (M69): international for the 5 demo tenants (D195: one module per task) | B | done | Codex | 549 |
| NEX-563 | MSW handlers + services (M69): international; wires Stage 6 access on the first (D195) | B | done | Codex | 550, 562 |
| NEX-551 | Fixtures (M70): alumni & fundraising for the 5 demo tenants (D195: one module per task) | B | done | Codex | 550 |
| NEX-564 | MSW handlers + services (M70): alumni & fundraising; wires Stage 6 access on the first (D195) | B | done | Codex | 551, 563 |
| NEX-565 | M60 writes (mocks + services): pre-register, check-in / out, deny, cancel; gate entries and corrections (L3 outbox); restrictions (D197) | B | done | Codex | 518 |
| NEX-566 | M60 write controls in the Visitors & gate screens (offline L3 gate log), i18n, guides (D197) | C | done | Gemini | 565 |
| NEX-567 | Services hook tests: wait limit 10 s and test limit 20 s under the full run (as campus / control, NEX-536) | C | done | Claude | — |
| NEX-568 | M85 writes (mocks + services): start / end / cancel events, broadcasts (sent only from an accepted or edited draft), muster marks and releases (L3 outbox), crisis log entries, AI draft decisions (D197) | B | done | Codex | 519 |
| NEX-569 | M85 write controls in the Emergency screens (offline L3 muster roll), i18n, guides (D197) | C | done | Gemini | 568, 566 |
| NEX-570 | M61 writes (mocks + services): visits and closing them, doses (L2 outbox), allergies, immunisations, incidents; audited (D197) | B | done | Codex | 520 |
| NEX-571 | M61 write controls in the Health centre screens (offline L2), medication-only menu access, D126 file indicators, i18n, guides (D197, D202) | C | done | Gemini | 570, 569 |
| NEX-572 | M62 writes (mocks + services): behaviour points (L2 outbox) and incidents, counselling sessions, safeguarding cases and chronology entries, risk-signal decisions and the tenant risk-signal switch (D197, D199); audited | B | done | Codex | 521 |
| NEX-573 | M62 write controls in the Wellbeing screens (offline L2 points), counsellor- and safeguarding-only menu access, teacher view of points they awarded, i18n, guides (D197) | C | done | Gemini | 572, 571 |
| NEX-574 | M56 writes (mocks + services): top-ups (provider reference only), guardian spending limits, freeze / block / report lost, adjustments and refunds (append-only ledger), access taps (L3 outbox) (D197) | B | done | Codex | 522 |
| NEX-575 | M56 write controls in the Campus card & wallet screens (offline L3 taps), i18n, guides (D197) | C | done | Gemini | 574 |
| NEX-576 | M54 writes (mocks + services): menu items and daily menus, meal plans, pre-orders (allergy check against M61 tags), offline till sales (L3 outbox, wallet entry, audited allergy override), forecast decisions (D197) | B | done | Codex | 523, 574 (ledger helper) |
| NEX-577 | M54 write controls in the Canteen screens (offline L3 till with allergy checks), i18n, guides (D197) | C | done | Gemini | 576 |
| NEX-578 | M55 writes (mocks + services): products and variants, online orders (wallet / online, collection), offline till sales and returns (L2 outbox, wallet entry), restock decisions (D197) | B | done | Codex | 524, 574, 576 |
| NEX-579 | M55 write controls in the Campus store screens (offline L2 till), i18n, guides (D197) | C | done | Gemini | 578 |
| NEX-580 | M61 files (mocks + services): allergy emergency-plan and immunisation evidence upload (D126 two-step) and short-lived signed fetch links, same visibility as the row; audited (D202) | B | done | Codex | 570 |
| NEX-581 | M61 file controls: attach and open plan / evidence files in the Health centre forms, anaphylaxis allergies with their plan, i18n, guides (D202) | C | done | Gemini | 580, 571 |
| NEX-582 | M52 writes (mocks + services): routes and stops, vehicles, driver and stop assignments, trip start / end, boarding scans (L3 outbox, append-only), delay alerts, route suggestion decisions (D197) | B | done | Codex | 556 |
| NEX-583 | M52 write controls in the Transport screens (offline L3 boarding scans), i18n, guides (D197) | C | done | Gemini | 582, 525 |
| NEX-584 | M53 writes (mocks + services): blocks and rooms, bed allocations, roll calls and marks (L2 outbox, append-only), out-pass requests / guardian approval / decisions, mess subscriptions, allocation suggestion decisions (D197) | B | done | Codex | 557 |
| NEX-585 | M53 write controls in the Hostel screens (offline L2 roll calls), i18n, guides (D197) | C | done | Gemini | 584, 526 |
| NEX-586 | M64 writes (mocks + services): events and clubs, memberships, registrations and tickets (free / online), offline door check-ins (L2 outbox), house point awards and corrections (append-only), plan draft decisions (D197) | B | done | Codex | 558 |
| NEX-587 | M64 write controls in the Events & clubs screens (offline L2 door check-ins), i18n, guides (D197) | C | done | Gemini | 586, 527 |
| NEX-588 | M65 writes (mocks + services): teams and squads, fixtures and results, match contributions (append-only), offline pitch-side attendance (L2 outbox, append-only), restricted fitness entries; audited (D197) | B | done | Codex | 559 |
| NEX-589 | M65 write controls in the Sports & athletics screens (offline L2 attendance), i18n, guides (D197) | C | done | Gemini | 588, 528 |
| NEX-590 | M66 writes (mocks + services): trips and versions, risk assessment approval, AI risk draft decisions, guardian consent and withdrawal, trip payments (wallet / online / waived), offline roll calls (L2 outbox, append-only); audited (D197) | B | done | Codex | 560 |
| NEX-591 | M66 write controls in the Trips & consent screens (offline L2 roll calls; paper-scan consent NEX-601, D206), i18n, guides (D197) | C | done | Gemini | 590, 529 |
| NEX-592 | M67 writes (mocks + services): recruiters and drives, applying and withdrawing, round results, offers and responses, guidance sessions, résumé review requests, job match decisions (a person decides, D192 rule 7); audited (D197) | B | done | Codex | 561 |
| NEX-593 | M67 write controls in the Placement & careers screens (applying with a résumé NEX-602, D206), i18n, guides (D197) | C | done | Gemini | 592, 530 |
| NEX-594 | M68 writes (mocks + services): internships, logbook weeks (L2 outbox), approval and return, mentor-entered employer reviews (portal links deferred, D204), AI summary decisions (a person decides, D192 rule 7); audited (D197) | B | done | Codex | 562 |
| NEX-595 | M68 write controls in the Internships screens (offline L2 logbook), i18n, guides (D197) | C | done | Gemini | 594, 531 |
| NEX-596 | M69 writes (mocks + services): international profiles and visas (last 4; file uploads NEX-598, D205), exchange agreements and enrolments, credit transfer decisions, AI checklist decisions (a person decides, D192 rule 7); audited (D197) | B | done | Codex | 563 |
| NEX-597 | M69 write controls in the International & mobility screens (online only, L1; scans and transfer requests NEX-603, D207), i18n, guides (D197) | C | done | Gemini | 596, 532 |
| NEX-598 | M69 files (mocks + services): passport and visa scans, credit transfer requests with evidence, signed upload / open links (D126, D205; as NEX-580) | B | done | Codex | 596 |
| NEX-599 | M66 files (mocks + services): paper consent scans, signed upload / open links (D126, D206; as NEX-580) | B | done | Codex | 590 |
| NEX-600 | M67 files (mocks + services): learner résumé uploads and offer letters, signed upload / open links (D126, D206; as NEX-580) | B | done | Codex | 592 |
| NEX-601 | M66 paper-scan consent control (upload + record), i18n, guides (D206) | C | done | Gemini | 599, 591 |
| NEX-602 | M67 apply with a résumé and offer letter controls, i18n, guides (D206) | C | done | Gemini | 600, 593 |
| NEX-603 | M69 scan upload / open and credit transfer request controls, i18n, guides (D207) | C | done | Gemini | 598, 597 |
| NEX-604 | M70 writes (mocks + services): alumni and contact consent, events, funds and campaigns, offline gifts and refunds, AI segment and draft decisions — D208 rule 1 (M70 was built read-only) | B | done | Codex | 535 |
| NEX-605 | M70 write controls in the Alumni & fundraising screens, i18n, guides — split from NEX-604 (D197, D208 rule 1) | C | planned | → Codex (D201) | 604 |
| NEX-606 | Build: Stage 6 access goes real (permission catalogue, grants, entitlements through the fixture export, D196) — migration `0099`; no file overlap with NEX-604 / 605 | D | planned | → Gemini (D201) | 535 |
| NEX-607 | Build: DB + API (reads, writes) for M60 visitor passes, gate log (append-only, L3), gate restrictions — migration `0100` (D208 rules 2, 3; D209: one task per module) | D | planned | → Codex | 606 |
| NEX-608 | Build: M60 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-607 (D209) | D | withdrawn | — | 607 |
| NEX-609 | Build: DB + API (reads, writes) for M85 emergency events, broadcasts, muster rolls and reunifications (append-only, L3), crisis log, AI drafts — migration `0101` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 607 |
| NEX-610 | Build: M85 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-609 (D209) | D | withdrawn | — | 609 |
| NEX-611 | Build: DB + API (reads, writes, files) for M61 clinic visits, medication and doses, immunisations, allergies, health incidents (all text sealed `field_health`, audited reads, no AI) — migration `0102` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 609 |
| NEX-612 | Build: M61 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-611 (D209) | D | withdrawn | — | 611 |
| NEX-613 | Build: M61 files on the real backend: allergy emergency plans and immunisation evidence (D126 two-step signed upload / open; D208 rule 2) — merged into NEX-611 (D209) | D | withdrawn | — | 612 |
| NEX-614 | Build: DB + API (reads, writes) for M62 behaviour points (append-only), incidents, counselling, safeguarding cases and chronology (sealed `field_health`, audited reads), risk signals and the per-tenant switch (off by default, D203) — migration `0103` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 611 |
| NEX-615 | Build: M62 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-614 (D209) | D | withdrawn | — | 614 |
| NEX-616 | Build: DB + API (reads, writes) for M56 cards, wallets, append-only ledger (balance computed), top-ups (provider reference only), spending limits, access taps (L3) — migration `0104` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 614 |
| NEX-617 | Build: M56 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-616 (D209) | D | withdrawn | — | 616 |
| NEX-618 | Build: DB + API (reads, writes) for M54 menus, allergen tags, meal plans, pre-orders, POS sales (L3, wallet ledger), demand forecasts (AI) — migration `0105` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 616 |
| NEX-619 | Build: M54 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-618 (D209) | D | withdrawn | — | 618 |
| NEX-620 | Build: DB + API (reads, writes) for M55 catalogue, variants, stock, POS and online orders (wallet ledger), stock suggestions (AI) — migration `0106` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 618 |
| NEX-621 | Build: M55 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-620 (D209) | D | withdrawn | — | 620 |
| NEX-622 | Build: DB + API (reads, writes) for M52 routes, stops, vehicles, drivers, trips, vehicle positions (never a child), boarding scans (append-only, L3), delay alerts — migration `0107` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 620 |
| NEX-623 | Build: M52 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-622 (D209) | D | withdrawn | — | 622 |
| NEX-624 | Build: DB + API (reads, writes) for M53 blocks, rooms, allocations, roll calls and marks (append-only, L2), out-passes, mess, allocation suggestions (AI) — migration `0108` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 622 |
| NEX-625 | Build: M53 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-624 (D209) | D | withdrawn | — | 624 |
| NEX-626 | Build: DB + API (reads, writes) for M64 events, clubs, memberships, registrations and tickets, door check-ins (L2), house points (append-only), plan drafts (AI) — migration `0109` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 624 |
| NEX-627 | Build: M64 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-626 (D209) | D | withdrawn | — | 626 |
| NEX-628 | Build: DB + API (reads, writes) for M65 teams, squads, fixtures, results, match contributions (append-only), attendance (L2), fitness records (restricted) — migration `0110` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 626 |
| NEX-629 | Build: M65 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-628 (D209) | D | withdrawn | — | 628 |
| NEX-630 | Build: DB + API (reads, writes, files) for M66 trips and versions, risk assessments and AI drafts, guardian consent per version, payments, roll calls (append-only, L2) — migration `0111` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 628 |
| NEX-631 | Build: M66 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-630 (D209) | D | withdrawn | — | 630 |
| NEX-632 | Build: M66 files on the real backend: paper consent scans (D126 two-step signed upload / open; D208 rule 2) — merged into NEX-630 (D209) | D | withdrawn | — | 631 |
| NEX-633 | Build: DB + API (reads, writes, files) for M67 recruiters, drives, applications, offers, guidance, résumé reviews and job matches (AI, a person decides) — migration `0112` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 630 |
| NEX-634 | Build: M67 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-633 (D209) | D | withdrawn | — | 633 |
| NEX-635 | Build: M67 files on the real backend: résumés and offer letters (D126 two-step signed upload / open; D208 rule 2) — merged into NEX-633 (D209) | D | withdrawn | — | 634 |
| NEX-636 | Build: DB + API (reads, writes) for M68 internships, logbook weeks (L2), hours, employer reviews (mentor entry only, D204), logbook summaries (AI) — migration `0113` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 633 |
| NEX-637 | Build: M68 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-636 (D209) | D | withdrawn | — | 636 |
| NEX-638 | Build: DB + API (reads, writes, files) for M69 international profiles and visas (last 4 only), exchange agreements and enrolments, credit transfers, checklists (AI) — migration `0114` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 636 |
| NEX-639 | Build: M69 writes on the real backend (no migration; runs beside the next read task, D208 rule 2) — merged into NEX-638 (D209) | D | withdrawn | — | 638 |
| NEX-640 | Build: M69 files on the real backend: passport / visa scans and transfer evidence (D126 two-step signed upload / open; D208 rule 2) — merged into NEX-638 (D209) | D | withdrawn | — | 639 |
| NEX-641 | Build: DB + API (reads, writes) for M70 alumni (contact with consent), events, funds, campaigns, donations (provider reference only), donor segments and appeal drafts (AI) — migration `0115` (D208 rules 2, 3; D209: one task per module) | D | draft | — | 638, 604 |
| NEX-642 | Build: M70 writes on the real backend (no migration; the NEX-604 writes; D208 rule 2) — merged into NEX-641 (D209) | D | withdrawn | — | 641, 604 |
| NEX-643 | Stage 6 demo seed (part 1): seed plumbing (`stage6` in the fixture export, `seed/stage6.py`) + M60, M85, M61, M62, M56, M54, M55, M52 rows — runs beside NEX-624 onwards (D209) | D | draft | — | 622 |
| NEX-644 | Stage 6 demo seed (part 2): M53, M64, M65, M66, M67, M68, M69, M70 rows (D209) | D | draft | — | 643, 641 |
| NEX-645 | Stage 6 demo seed (part 3): M65, M66, M67, M68, M69, M70 rows — merged into NEX-644 (D209) | D | withdrawn | — | 644, 641 |
| NEX-646 | Stage 6 parity (part 1): routes and response models for M60, M85, M61, M62, M56, M54, M55, M52, mock vs real (as NEX-459 + D189; D209) | D | draft | — | 643 |
| NEX-647 | Stage 6 parity (part 2): routes and response models for M53, M64–M70, mock vs real (as NEX-459 + D189; D209) | D | draft | — | 646, 644 |
| NEX-648 | Stage 6 contract parity (part 2): M53, M64–M70 response models (as D189) — merged into NEX-647 (D209) | D | withdrawn | — | 647 |
| NEX-649 | Stage 6 screens on real data: real-mode spec (as NEX-460) | C | draft | — | 647, 605 |
| NEX-650 | Stage 6 harden & release: offline (L3 gate, muster, boarding, till, taps), i18n, WCAG 2.2 AA, AI evaluations, security review V-1…V-7 (sealed text list as D190), guides | D | draft | — | 649 |
