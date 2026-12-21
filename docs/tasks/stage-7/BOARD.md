# Stage 7 — Enterprise & ecosystem · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). D168 sizes apply: one
> module per task, ≤ 120 lines; a split is noted in the row.

**Step:** design (D216; `docs/PLAN.md` → Stage 7) · **Modules:** M73–M82 ·
**Module list and order:** proposed in D216, waiting for the Owner's OK. NEX-656 and NEX-657 do not depend on it.

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-656 | Contracts (M73): group KPIs (aggregates only, small counts suppressed), shared catalogues and adoption, inherited settings (locked / default) and overrides, franchise agreements and royalty statements, cross-campus comparison suggestions (AI, a person decides) | B | planned | → Codex | 146 |
| NEX-657 | Contracts (M74): datasets (sealed fields never listed), report definitions (run with the viewer's permissions), runs and exports (D126 files), schedules (staff recipients only), dashboards and embeds, natural-language report drafts (AI, a person runs them) | B | planned | → Codex | 656 |
| NEX-658 | Contracts (M82): service status and incidents, certifications, sub-processors, data-residency report per tenant (no tenant data on public pages) | B | draft | — | 146 |
| NEX-659 | Contracts (M75): API clients and scopes (deny by default, secrets only in OpenBao), webhooks (signed) and deliveries, integration connections (provider key + external ids, D140 rule 1), sync jobs, LTI / OneRoster mappings, mapping suggestions (AI) | B | draft | — | 657 |
| NEX-660 | Contracts (M76): extensions and versions (signed), declared permissions, institution approval and installs, themes and language packs, review process | B | draft | — | 659 |
| NEX-661 | Contracts (M78): sites, pages and blocks, admissions landing pages (M08 enquiries), SEO, languages, publishing; page and copy drafts (AI, a person publishes) | B | draft | — | 146 |
| NEX-662 | Contracts (M77): app profiles (brand from M02 theme), build requests and builds, store listings, signing-key references (OpenBao), release tracks | B | draft | — | 661 |
| NEX-663 | Contracts (M79): Edge nodes, enrolment, health, sync state and conflicts (append-only records stay append-only), modules served offline (L3) | B | draft | — | 659 |
| NEX-664 | Contracts (M80): devices (provider-neutral), device identity, readings, access hardware events (L3), energy meters; biometric templates never leave the device; energy suggestions (AI) | B | draft | — | 663 |
| NEX-665 | Contracts (M81): energy, water, waste and travel records, emission factors, carbon reports per period; report drafts (AI, a person approves) | B | draft | — | 664 |
| NEX-666 | Stage 7 access (mock only): permission catalogue, roles and entitlements for M73–M82 (`fixtures/stage7-access.ts`) | B | draft | — | 665 |
| NEX-667 | Stage 7 fixtures (part 1): M73, M74, M82 for the 5 demo tenants and the Group | B | draft | — | 666 |
| NEX-668 | Stage 7 fixtures (part 2): M75, M76, M78, M77 | B | draft | — | 667 |
| NEX-669 | Stage 7 fixtures (part 3): M79, M80, M81 | B | draft | — | 668 |
| NEX-670 | MSW handlers + services (part 1): M73, M74, M82 | B | draft | — | 667 |
| NEX-671 | MSW handlers + services (part 2): M75, M76, M78, M77 | B | draft | — | 668, 670 |
| NEX-672 | MSW handlers + services (part 3): M79, M80, M81 | B | draft | — | 669, 671 |
| NEX-673 | Screens (M73): group & franchise console | C | draft | — | 670 |
| NEX-674 | Screens (M74): report builder, runs, schedules, dashboards | C | draft | — | 670 |
| NEX-675 | Screens (M82): trust centre (public status and admin residency report) | C | draft | — | 670 |
| NEX-676 | Screens (M75): integrations hub, API clients, webhooks | C | draft | — | 671 |
| NEX-677 | Screens (M76): marketplace, installs and approvals | C | draft | — | 671 |
| NEX-678 | Screens (M78): website builder | C | draft | — | 671 |
| NEX-679 | Screens (M77): white-label app profiles and builds | C | draft | — | 671 |
| NEX-680 | Screens (M79): Edge node console (L3) | C | draft | — | 672 |
| NEX-681 | Screens (M80): devices, readings, access events (L3) | C | draft | — | 672 |
| NEX-682 | Screens (M81): sustainability and ESG reports | C | draft | — | 672 |
| NEX-683 | Stage 7 review build + walkthrough (per persona × institution type, feedback sheet) | D | draft | — | 673–682 |
| NEX-684 | Stage 7 freeze: contracts and screens frozen, build tasks planned | D | draft | — | 683 |
