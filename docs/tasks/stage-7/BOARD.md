# Stage 7 — Enterprise & ecosystem · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). D168 sizes apply: one
> module per task, ≤ 120 lines; a split is noted in the row.

**Step:** released 2026-12-23 (D308; frozen D284; `docs/PLAN.md` → Stage 7) · **Modules:** M73–M82 ·
**Module list and order:** approved by the Owner as proposed in D216 (D224, 2026-12-21): M73, M74, M82, M75, M76, M78, M77, M79, M80, M81. NEX-658–684 may now be planned.
> D217 (2026-12-21): NEX-685–710 are **estimated** build-step rows for the Owner's count and planning; they are
> re-planned at the freeze (NEX-684) and may be merged, split or withdrawn then (as D208 / D209). Total: 55 tasks.
> D218 (2026-12-21): NEX-711–737 are the Stage 6 completion backlog (section at the end, 27 rows). Total: 82 tasks.
> D284 (2026-12-23): Stage 7 is frozen. NEX-685–710 are the build step with migrations from `0133`; NEX-783 is added.

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-656 | Contracts (M73): group KPIs (aggregates only, small counts suppressed), shared catalogues and adoption, inherited settings (locked / default) and overrides, franchise agreements and royalty statements, cross-campus comparison suggestions (AI, a person decides) | B | done | Claude | 146 |
| NEX-657 | Contracts (M74): datasets (sealed fields never listed), report definitions (run with the viewer's permissions), runs and exports (D126 files), schedules (staff recipients only), dashboards and embeds, natural-language report drafts (AI, a person runs them) | B | done | Claude | 656 |
| NEX-658 | Contracts (M82): service status and incidents, certifications, sub-processors, data-residency report per tenant (no tenant data on public pages) | B | done | Codex | 146 |
| NEX-659 | Contracts (M75): API clients and scopes (deny by default, secrets only in OpenBao), webhooks (signed) and deliveries, integration connections (provider key + external ids, D140 rule 1), sync jobs, LTI / OneRoster mappings, mapping suggestions (AI) | B | done | Claude | 657 |
| NEX-660 | Contracts (M76): extensions and versions (signed), declared permissions, institution approval and installs, themes and language packs, review process | B | done | Codex | 659 |
| NEX-661 | Contracts (M78): sites, pages and blocks, admissions landing pages (M08 enquiries), SEO, languages, publishing; page and copy drafts (AI, a person publishes) | B | done | Codex | 146 |
| NEX-662 | Contracts (M77): app profiles (brand from M02 theme), build requests and builds, store listings, signing-key references (OpenBao), release tracks | B | done | Codex | 661 |
| NEX-663 | Contracts (M79): Edge nodes, enrolment, health, sync state and conflicts (append-only records stay append-only), modules served offline (L3) | B | done | Codex | 659 |
| NEX-664 | Contracts (M80): devices (provider-neutral), device identity, readings, access hardware events (L3), energy meters; biometric templates never leave the device; energy suggestions (AI) | B | done | Codex | 663 |
| NEX-665 | Contracts (M81): energy, water, waste and travel records, emission factors, carbon reports per period; report drafts (AI, a person approves) | B | done | Codex | 664 |
| NEX-666 | Stage 7 access (mock only): permission catalogue, roles and entitlements for M73–M82 (`fixtures/stage7-access.ts`) | B | done | Codex | 665, 740 (message files) |
| NEX-667 | Fixtures (M73): group & franchise for the Riverside group — split from "Stage 7 fixtures (part 1)" (D231) | B | done | Codex | 666 |
| NEX-745 | Fixtures (M74): datasets, report definitions, runs, schedules, dashboards for the 5 demo tenants — split (D231) | B | done | Codex | 667 |
| NEX-746 | Fixtures (M82): status, incidents, certifications, sub-processors, residency reports — split (D231) | B | done | Codex | 745 |
| NEX-668 | Fixtures (M75): API clients, webhooks, connections, sync jobs, mappings — split from "Stage 7 fixtures (part 2)" (D232) — **SP** | B | done | Codex | 746 |
| NEX-747 | Fixtures (M76): extensions, versions, approvals, installs, themes, language packs, reviews — split (D232) | B | done | Codex | 668 |
| NEX-748 | Fixtures (M78): sites, pages, blocks, landing pages, SEO, page drafts — split (D232) — **SP** | B | done | Claude | 747 |
| NEX-749 | Fixtures (M77): app profiles, builds, store listings, release tracks — split (D232) | B | done | Claude | 748 |
| NEX-669 | Fixtures (M79): Edge nodes, enrolments, health, sync conflicts — split from "Stage 7 fixtures (part 3)" (D236) — **SP** | B | done | Claude | 749 |
| NEX-752 | Fixtures (M80): devices, identities, readings, access events, meters, suggestions — split (D236) — **SP** | B | done | Claude | 669 |
| NEX-753 | Fixtures (M81): resource records, factors, carbon reports, report drafts — split (D236) — **SP** | B | done | Claude | 752 |
| NEX-670 | MSW read handlers + services (M73); Stage 7 access in the mock database — split from "part 1" (D238) — **SP** | B | done | Claude | 667 |
| NEX-755 | MSW read handlers + services (M74): reports and dashboards — split (D238) — **SP** | B | done | Claude | 745, 670 |
| NEX-756 | MSW read handlers + services (M82): trust centre — split (D238) — **SP** | B | done | Claude | 746, 755 |
| NEX-671 | MSW read handlers + services (M75): integrations hub and public API — split from "part 2" (D241) — **SP** | B | done | Claude | 668, 756 |
| NEX-758 | MSW read handlers + services (M76): marketplace — split (D241) — **SP** | B | done | Claude | 747, 671 |
| NEX-759 | MSW read handlers + services (M78): website builder — split (D241) — **SP** | B | done | Claude | 748, 758 |
| NEX-760 | MSW read handlers + services (M77): white-label apps — split (D241) — **SP** | B | done | Claude | 749, 759 |
| NEX-672 | MSW read handlers + services (M79): Edge nodes — split from "part 3" (D245) — **SP** | B | done | Claude | 753, 760 |
| NEX-761 | MSW read handlers + services (M80): smart campus devices — split (D245) — **SP** | B | done | Claude | 672 |
| NEX-762 | MSW read handlers + services (M81): sustainability — split (D245) — **SP** | B | done | Claude | 761 |
| NEX-673 | Screens (M73): group & franchise console, read only (D248) — **SP** | C | done | Claude | 670 |
| NEX-763 | Mock writes + screens (M73): shared catalogue, AI comparison decisions (D259) — **SP** | C | done | Claude | 673 |
| NEX-773 | Mock writes + screens (M73): group settings and overrides (D260) — **SP** | C | done | Claude | 763 |
| NEX-774 | Mock writes + screens (M73): royalty statements, append-only (D261) — **SP** | C | done | Claude | 763 |
| NEX-674 | Screens (M74): reports, dashboards, runs, schedules, AI drafts, read only (D249) — **SP** | C | done | Claude | 755 |
| NEX-764 | Mock writes + screens (M74): AI draft decisions, pause and resume schedules (D262) — **SP** | C | done | Claude | 674 |
| NEX-775 | Result rows contract, run a report on screen, dashboard results as tables (M74) (D263) — **SP** | C | done | Claude | 764 |
| NEX-776 | Export a report to a file, export right and audit (M74) (D264) — **SP** | C | done | Claude | 775 |
| NEX-777 | Make, edit and delete one's own reports (M74) (D265) — **SP** | C | done | Claude | 776 |
| NEX-778 | Share reports with roles; make and edit schedules (M74) — split (D265) — **SP** | C | done | Claude | 777 |
| NEX-779 | Make and edit dashboards, share them, charts on tiles (M74) — split (D265, D267) — **SP** | C | done | Claude | 777 |
| NEX-780 | Choose the websites that may embed a dashboard (M74) — split from NEX-779 (D267, D268) — **SP** | C | done | Claude | 779 |
| NEX-675 | Screens (M82): public trust page, in-app trust centre, residency report — **SP** | C | done | Claude | 756 |
| NEX-765 | Trust centre upkeep (M82): status, incidents and certificates edited by platform staff in the control app; report downloads; take `m82.status.manage` from tenant roles (D250) — **SP** | C | done | Claude | 675 |
| NEX-676 | Screens (M75): integrations hub, API clients, webhooks, read only (D252) — **SP** | C | done | Claude | 671 |
| NEX-766 | Integrations actions (M75): make, rotate, pause and revoke API clients and webhooks with a one-time secret (D252, D270) — **SP** | C | done | Claude | 676 |
| NEX-781 | Integrations actions (M75): add and disconnect services, decide on suggested matches — split from NEX-766 (D270, D271) — **SP** | C | done | Claude | 766 |
| NEX-677 | Screens (M76): marketplace, installs and reviews, read only (D253) — **SP** | C | done | Claude | 758 |
| NEX-767 | Marketplace actions (M76): ask for, approve with chosen rights, install and remove (D253) — **SP** | C | done | Claude | 677 |
| NEX-678 | Screens (M78): website builder, read only (D254) — **SP** | C | done | Claude | 759 |
| NEX-768 | Website publishing (M78): publish and take down pages, put the site online, its address, decide on AI drafts (D254, D273) — **SP** | C | done | Claude | 678 |
| NEX-782 | Write web pages (M78): new page, edit its blocks and search text, throw a draft away; split from NEX-768 (D273, D274) — **SP** | C | done | Claude | 768 |
| NEX-679 | Screens (M77): white-label app profiles, builds and store pages, read only (D255) — **SP** | C | done | Claude | 760 |
| NEX-769 | Mobile app actions (M77): edit profiles and store pages, ask for builds, send releases, rotate keys (D255) — **SP** | C | done | Claude | 679 |
| NEX-680 | Screens (M79): Edge node console, read only (D256) — **SP** | C | done | Claude | 672 |
| NEX-770 | Edge node actions (M79): add and retire servers, decide joining requests with a second person, settle conflicts (D256) — **SP** | C | done | Claude | 680 |
| NEX-681 | Screens (M80): devices, readings, door events, energy ideas, read only (D257) — **SP** | C | done | Claude | 761 |
| NEX-771 | Smart campus actions (M80): add and retire devices, withdraw certificates, decide energy ideas (D257) — **SP** | C | done | Claude | 681 |
| NEX-682 | Screens (M81): sustainability and carbon reports, read only (D258) — **SP** | C | done | Claude | 762 |
| NEX-772 | Sustainability actions (M81): enter usage, own factors, make, approve and withdraw reports, decide AI texts (D258) — **SP** | C | done | Claude | 682 |
| NEX-683 | Stage 7 review build + walkthrough (per persona × institution type, feedback sheet) | D | done | Claude | 673–682, 763–782 |
| NEX-684 | Stage 7 freeze: contracts and screens frozen, build tasks planned | D | done | Claude | 683 |
| NEX-685 | Build: Stage 7 access real — permission catalogue, grants and entitlements for M73–M82 through the fixture export — migration `0133` | D | done | Claude | 656–684 |
| NEX-686 | Build: DB + API (reads, writes) for M73 group KPIs (aggregates, small cells suppressed), shared catalogues, inherited settings and overrides, franchise agreements, royalty statements, comparison suggestions (AI) — migration `0134` | D | done | Claude | 685 |
| NEX-687 | Build: DB + API (reads, writes) for M74 datasets, report definitions, runs, schedules, dashboards, NL report drafts (AI) — migration `0135` | D | done | Claude | 686 |
| NEX-688 | Build: M74 report engine — query runner under the viewer's permissions and row filters (no sealed columns), CSV / XLSX / PDF exports (D126 files), schedule worker, audited runs | D | done | Claude | 687 |
| NEX-689 | Build: DB + API (reads, writes) for M82 status and incidents, certifications, sub-processors, per-tenant residency reports; public trust page without tenant data — migration `0136` | D | done | Claude | 687 |
| NEX-690 | Build: DB + API (reads, writes) for M75 API clients and scopes, webhook subscriptions and deliveries, integration connections, sync jobs, mapping suggestions (AI) — migration `0137` | D | done | Claude | 689 |
| NEX-691 | Build: M75 public API gateway — OAuth client credentials per tenant (secrets in OpenBao, shown once), deny-by-default scopes, per-tenant rate limits, versioned OpenAPI and generated SDKs | D | done | Claude | 690 |
| NEX-692 | Build: M75 webhook delivery worker (signed payloads, retries, dead letters) and provider-neutral connector framework | D | done | Claude | 691 |
| NEX-693 | Build: M75 LTI 1.3 Advantage and OneRoster 1.2 endpoints (E-8), mapped to existing courses, rosters and grades | D | done | Claude | 692 |
| NEX-694 | Build: DB + API (reads, writes) for M76 extensions and versions, declared permissions, approvals and installs, themes and language packs, reviews — migration `0138` | D | done | Claude | 693 |
| NEX-695 | Build: M76 extension signing (Stage 2 signing service), sandboxed runtime without sealed data or secrets, install and remove | D | done | Claude | 694 |
| NEX-696 | Build: DB + API (reads, writes) for M78 sites, pages and blocks, landing pages, SEO, languages, publishing, page and copy drafts (AI) — migration `0139` | D | done | Claude | 694 |
| NEX-697 | Build: M78 public site rendering (server-rendered, SEO, en / hi / ta), admissions landing forms into M08 enquiries | D | done | Claude | 696 |
| NEX-698 | Build: DB + API (reads, writes) for M77 app profiles, build requests and builds, store listings, signing-key references, release tracks — migration `0140` | D | done | Claude | 696 |
| NEX-699 | Build: M77 app build pipeline from the PWA (branded from M02 / M78, signing keys in OpenBao); store submission stays with a person | D | done | Claude | 698 |
| NEX-700 | Build: DB + API (reads, writes) for M79 Edge nodes, enrolment, health, sync state and conflicts — migration `0141` | D | done | Claude | 698 |
| NEX-701 | Build: M79 Edge node package (M84 install, Compose) and sync hub — L3 for days, encrypted at rest, append-only records kept through sync | D | done | Claude | 700 |
| NEX-702 | Build: DB + API (reads, writes) for M80 devices, identities, readings, access events (L3), energy meters, energy suggestions (AI) | D | done | Claude | 700 |
| NEX-703 | Build: M80 device gateway — provider-neutral ingestion, device identity, access events under M60 gate rules; biometric templates never leave the device; M52 vehicle positions (the vehicle, never a person; D218, D284) | D | done | Claude | 702 |
| NEX-704 | Build: DB + API (reads, writes) for M81 energy, water, waste and travel records, emission factors, carbon reports, report drafts (AI) — migration `0143` | D | done | Claude | 702 |
| NEX-705 | Stage 7 demo seed (part 1): seed plumbing (`stage7`) + M73, M74, M82, M75, M76 rows | D | done | Claude | 694 |
| NEX-706 | Stage 7 demo seed (part 2): M78, M77, M79, M80, M81 rows | D | withdrawn (D306: in NEX-705) | — | 705, 704 |
| NEX-707 | Stage 7 parity (part 1): routes and response models for M73, M74, M82, M75, M76, mock vs real | D | withdrawn (D306: in NEX-705) | — | 705 |
| NEX-708 | Stage 7 parity (part 2): routes and response models for M78, M77, M79, M80, M81, mock vs real | D | withdrawn (D306: in NEX-705) | — | 707, 706 |
| NEX-709 | Stage 7 screens on real data: real-mode spec | D | done | Claude | 705 |
| NEX-783 | Build (M60): remove closed visitor passes and their photos after the retention time (from NEX-730, D284) — **SP** | D | done | Claude | 730 |
| NEX-784 | Build (M02): built-in roles of real institutions — one exported list of rights, used by provisioning and brought up to date at every upgrade (found in NEX-685 / 737, D285) — **SP** | D | done | Claude | 685 |
| NEX-785 | Compose install runs the install agent (`nexus-agent loop`) with its own folder: licence and update checks, backups on disk (found in NEX-737, D285) — **SP** | D | done | Claude | 737 |
| NEX-710 | Stage 7 harden & release: offline (L3 Edge, devices), i18n, WCAG 2.2 AA, AI evaluations, security review V-1…V-7 (API scopes, extensions, BI exports), Compose / Helm install, guides | D | done | Claude | 709, 783 |

## Stage 6 completion (D218)

> D218 (2026-12-21): `draft` rows for the Stage 6 workflows that its build tasks left out of scope (NEX-607–641
> "Out of scope"). Each lane D row amends its own Stage 6 contract, mock, route and tests (D208 is lifted for exactly
> that row) and takes the next free migration number when merged; the Stage 7 build rows' numbers (`0120`–`0130`) are
> renumbered at the freeze (NEX-684). Rows marked **SP** carry a Claude security pass. They do not wait for Stage 7.
> Deferred, not rows: M52 driver app and vehicle positions (→ M80 device gateway, NEX-703, re-planned at the freeze);
> M67 recruiter access and the M68 employer portal (D204); online donations and real SMS / push / email / payment
> providers (when the Owner supplies an account, D216 rule 6); live AI generation (D213 item 6).

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-711 | Build (M85): send broadcasts through M07 `dispatch` (dev log channel until a provider is connected; emergency ignores quiet hours; delivery counts from the M07 delivery log, no longer 0) — **SP** | D | done | Codex | — |
| NEX-712 | Build (M85): start and end an emergency offline (L3 outbox, `clientId` / `deviceId`, same-staff-same-device replay as NEX-654) + screen change — **SP** | D | done | Codex | 711, 713, 717 |
| NEX-713 | Build (M53): M60 gate marks an out-pass `out` / `returned` (append-only gate entry), `overdue` sweep job, warden and guardian notice through M07 — **SP** | D | done | Codex | 711 |
| NEX-714 | Screens (M53): out-pass gate status and overdue list | C | done | Codex | 713 |
| NEX-715 | Build (M62): escalate a behaviour incident into a safeguarding case (restricted role, audited, link kept) — **SP** | D | done | Codex | 712 (migration) |
| NEX-738 | Build (M62): PIA file upload (D126 flow, replaces the opaque id of D203) — split from NEX-715 (D220) — **SP** | D | done | Codex | 715 (migration) |
| NEX-716 | Screens (M62): escalate action on an incident — split (D225) | C | done | Gemini | 715 |
| NEX-740 | Screens (M62): PIA file upload on the risk-signal switch — split from NEX-716 (D225) | C | done | Gemini | 738, 716 |
| NEX-717 | Build (M61): create and end medication orders, medication consent upload (D126 flow), audited; no AI (V-2) — **SP** | D | done | Codex | 713 |
| NEX-718 | Screens (M61): order write hooks and the "End order" action — split (D222) | C | done | Gemini | 717 |
| NEX-739 | Screens (M61): new medication order form with consent upload — split from NEX-718 (D222) | C | done | Gemini | 718 |
| NEX-719 | Build (M56): issue and replace cards (last 4 only), audited — split (D227); blocking exists (NEX-616) — migration `0125` (D228) — **SP** | D | done | Codex | 738 (migration) |
| NEX-741 | Build (M56): open wallets for new people (single and bulk from M02), audited — split from NEX-719 (D227) — migration `0126` (D228) — **SP** | D | done | Codex | 719 (migration) |
| NEX-720 | Screens (M56): issue card and replace a lost / blocked card — split: wallet opening is NEX-742 (D229) | C | done | Gemini | 719 |
| NEX-742 | Screens (M56): open wallet and bulk open — split from NEX-720 (D229) | C | done | Gemini | 741, 720 |
| NEX-721 | Build (M55): guardian spending limits enforced on till sales and online orders (`ledger.py`) — split: stock movements are NEX-743 (D229) — **SP** | D | done | Claude | 719 |
| NEX-743 | Build (M55/M57): link shop variants to their M57 store (`stockStoreId`) — migration `0127` — split (D230) — **SP** | D | done | Codex | 721 |
| NEX-744 | Build (M55/M57): M57 stock movements from till sales, returns and order collection — split from NEX-743 (D230) — **SP** | D | done | Codex | 743 (migration) |
| NEX-722 | Screens (M55): limit refusal messages, stock after sale | C | done | Gemini | 721 |
| NEX-723 | Build (M54): pre-order collection at the till, spending limits through the shared check (NEX-721) — split: refunds and voids are NEX-751 (D234) — **SP** | D | done | Claude | 721 |
| NEX-751 | Build (M54): sale refunds and voids as append-only entries — migration `0128` — split from NEX-723 (D234) — **SP** | D | done | Claude | 723 (migration) |
| NEX-724 | Screens (M54): collect a pre-order at the till, limit messages — split: refund / void is NEX-754 (D236) | C | done | Claude | 723, 727 (message files) |
| NEX-754 | Screens (M54): refund items of a sale or void it — split from NEX-724 (D236) | C | done | Claude | 751, 724 |
| NEX-725 | Build (M66): refund wallet payments of a cancelled trip as append-only entries, audited — migration `0129` — **SP** | D | done | Claude | 751 (migration) |
| NEX-726 | Build (M66): share the M61 medical summary with the authorised trip leader for the trip's dates only (`medicalNoteShared` + consent, restricted fields, audited) — **SP** | D | done | Codex | 717 |
| NEX-727 | Screens (M66): leader's medical summary view — split: the refund action is NEX-750 (D233) — **SP** | C | done | Gemini | 726 |
| NEX-750 | Screens (M66): refund action — split from NEX-727 (D233) | C | done | Claude | 725, 727, 754 (message files) |
| NEX-728 | Build (M52): start and end trips offline (L3 outbox, replay) and delay alerts to guardians through M07 (count from the delivery log) — **SP** | D | done | Claude | 711 |
| NEX-729 | Screens (M52): offline trip start / end, delay alert status — merged into NEX-728 (D279) | C | withdrawn | — | 728 |
| NEX-730 | Build (M60): visitor photo upload (D126 flow, retention as the pass) and printable badge view data — **SP** | D | done | Claude | — |
| NEX-731 | Screens (M60): photo capture / upload and badge print — merged into NEX-730 (D279) | C | withdrawn | — | 730 |
| NEX-732 | Build (M67): enforce the drive's programme rule on apply (server-side refusal) + screen message; other rules shown as not checked by the system (D251) — **SP** | D | done | Claude | — |
| NEX-733 | Build (M68): logbook hour totals per internship (approved entries only) + screen total | D | done | Claude | 727 (message files) |
| NEX-734 | Build (M70): send appeals through M07 to consenting alumni only; M19 ledger reversal entry for a recorded refund — **SP** | D | done | Claude | 711 |
| NEX-735 | Screens (M69, M70): M69 shows cached records offline (L1); M70 offline level matches the catalogue (L0) | C | done | Gemini | — |
| NEX-736 | E2E: run time and load waits (D213 item 11), the two 10 s heading waits | D | done | Claude | — |
| NEX-737 | Stage 6 completion harden: parity for changed routes, guides, hi / ta texts, i18n, V-1…V-7 on the SP rows, Compose upgrade test through the new migrations | D | done | Claude | 711–736 |
| NEX-757 | Fix: hostel gate test leaves guardian links behind, which makes other database tests fail now and then | D | done | Claude | 713 |
