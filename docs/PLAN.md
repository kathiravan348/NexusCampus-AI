# NexusCampus — Plan (7 stages)

> What to build and in which order. Requirements: `docs/REQUIREMENTS.md`. Modules per stage: `docs/MODULES.md`.
> Stages may be added later (D18); module and task IDs never change.

## Stages
| Stage | Name | Modules | Exit: what is true after it |
|---|---|---|---|
| **1** | **Platform foundation** | M01–M07, M10, M11, M83 | Any institution type can be set up in any locale with its own theme, fonts and texts; users, roles, SSO, audit, entitlements, notifications, offline kit, AI gateway and the data vault with institution-approved access grants work for real |
| 2 | Nexus Control & delivery | P01–P18, M84 | We can sell and run both models: SaaS subscribers (provision, bill, meter, sandboxes, support) and self-hosted licence customers (licence, install, update, extensions, portability, support) — without access to their data |
| 3 | Core institution operations | M08, M09, M12–M28, M86 | A play school, a school, a college, a coaching centre and a skill institute import their data, add custom fields and approval workflows, and run admissions → records → timetable → attendance → fees → assessment → reports → communication → portals → year-end rollover |
| 4 | Teaching & learning | M29–M46, M91 | Curriculum, LMS, content, homework, tests, AI tutor, early years, portfolios, library, test prep, courses, higher-ed credits, credentials, early warning |
| 5 | People, finance & operations | M47–M51, M57–M59, M63, M71, M72, M87–M90 | HR, payroll, staff attendance, appraisal, cover, inventory, procurement, facilities, labs/workshops, service desk, scholarships/aid, statutory returns & archive, governance/policies, research, accreditation |
| 6 | Campus life & services | M52–M56, M60–M62, M64–M70, M85 | Transport, hostel, canteen, store, wallet, gate, emergency & crisis (L3), health, wellbeing, events, sports, trips, placement, internships, international, alumni |
| 7 | Enterprise & ecosystem | M73–M82 | Groups/franchises, BI, integrations and public API, marketplace, white-label apps, website builder, Edge node, IoT, ESG, trust centre; certifications |

**Current: no stage in build; Stage 7 released 2026-12-23 (D308), `docs/tasks/stage-7/BOARD.md`.** Stage 1 released 2026-11-21 (D54), Stage 2 released 2026-11-23 (D70), Stage 3 released 2026-11-26 (D86), Stage 4 released 2026-12-06 (D139), Stage 5 released 2026-12-17 (D191), Stage 6 released 2026-12-21 (D215). Do not build modules of a later stage.
Why Control is Stage 2: the first paying customer (SaaS or self-hosted) needs provisioning, billing or licensing,
updates and support before any school module ships to them.

## How every stage runs (same loop, NOVA style)
1. **Design** — planner writes the stage's contracts and task files; Owner approves the module list.
2. **Prototype** — contracts + mocks + screens (frontend only). Owner reviews a clickable build per persona,
   institution type and delivery model.
3. **Freeze** — feedback applied; screens and contracts frozen for the stage (decision entry).
4. **Build** — backend behind the frozen contracts; screens switched from mock to real one at a time.
5. **Harden & release** — offline tests (per module level), i18n (pseudo-locale + RTL), WCAG 2.2 AA, security review,
   no-access checks (V-1…V-7), install test on Compose and Helm, performance budget, AI evaluations; guides updated.

AI features are built **inside** the stage of their module (behind the per-tenant switch), not as a later add-on.
Offline levels and the self-hosted install are part of each module's acceptance from Stage 3 on.

## Stage 1 — Platform foundation (detail)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Repo | 001 monorepo · 002 theme engine · 003 i18n engine · 004 Storybook | Tooling, tokens, text system, Storybook with theme/locale/RTL toggles |
| 2. UI library | 005 ui-core basics + forms · 006 ui-core data table, shell, overlays | Components, all text via keys, RTL-safe |
| 3. Offline kit | 007 offline package (store, outbox, sync status) | L1/L2 building blocks with tests |
| 4. Data layer | 008 contracts: platform core + tenancy + calendar · 028 contracts: identity (Person/RoleProfile, User, Session/SSO, roles) · 009 contracts: studio, entitlements, audit/compliance · 027 contracts: notifications, sync, AI, vault & grants · 010 mock fixtures (5 demo tenants, incl. 2-campus Group & Arabic RTL) · 031 ops fixtures · 029 MSW handlers · 011 services (offline-aware) | Demo tenants served through MSW |
| 5. Screens | 012 app shell · 030 PWA · 013 institution setup · 014 theme studio · 015 text & language studio · 016 users, roles, permissions · 017 audit + consent · 018 plans & usage · 019 sync centre · 020 Assist + AI settings · 023 data vault & access grants · 024 notifications engine | All Stage 1 screens clickable |
| 6. Review | 032 startup & test timings · 021 review build + walkthrough + Playwright smoke/languages/offline check · 022 freeze | Measured start/test timings, frozen Stage 1 scope |
| 7. Build | 041 last-synced fix · 042 backend skeleton · 043 region + RLS schema · 044 audit core · 045 identity (Keycloak) · 046 RBAC + entitlements · 047 M01 API · 048 M02 API · 049 SSO + SCIM · 050 vault + keys · 051 provider access · 052 M06 API · 053 M03 API · 054 M04 API · 055 M05 API · 056 notifications engine · 057 sync API · 058 AI gateway · 059 contract parity · 060–063 switch screens to real · 064 images + Compose install · 065 harden | Stage 1 real, packaged as images that run in a SaaS cell and as a self-hosted Compose install |

Demo tenants (mock and seed): *Little Steps* (EY), *Riverside School* (K12, under 2-campus *Riverside Education Group*, GRP),
*Northbridge University* (HE), *Apex Coaching* (TP), *Harmony Music Academy* (SK). All fictional; Riverside runs in Hindi and Apex
in Tamil (D42); the Group exercises inherited/locked themes and text overrides.

## Stage 3 — Core institution operations (detail, D71)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Contracts | 146 academic structure (M15) · 147 fields, forms, workflows, numbering (M08) · 148 learners & families (M13, M14) · 149 admissions & import (M12, M09) · 150 timetable & attendance (M16, M17) · 151 fees & accounting (M18, M19) · 152 assessment, exams, reports, documents (M20–M23) · 153 communication, portals, dashboards, rollover (M24–M28, M86) | Strict shapes for every Stage 3 module, neutral across institution types |
| 2. Data layer | 154–155 fixtures for the 5 demo tenants and the Group · 156–159 MSW handlers + services | Demo institutions with classes, learners, families, timetables, fees and marks served through MSW |
| 3. Screens | 160–178: one task per module (M15, M08, M09, M13+M14, M12, M16, M17, M18, M19, M20, M21, M22, M23, M24, M25, M26, M27, M28, M86) with its offline level and its AI helper mocked behind M11 | Every Stage 3 screen clickable in demo mode, per persona and institution type |
| 4. Review | 179 review build + walkthrough · 181 menu audience · 182 review fixes · 180 freeze (D78) | Frozen Stage 3 scope; build tasks planned at the freeze |
| 5. Build | 183 M15, 200 M08, 184–185, 187–191 DB + API per module group (one migration chain, in order) · 186 public enquiry form (demo data first, D79) · 192 portal homes and dashboards API · 193–194 rollover write flow · 195 demo seed · 196 contract parity · 197–198 screens switched to real | Stage 3 runs on the real backend, one module at a time |
| 6. Harden & release | 199 offline, i18n, WCAG 2.2 AA, security review, install test, guides | Stage 3 released |

## Stage 4 — Teaching & learning (detail, D87)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Contracts | 210 outcomes, syllabus, lesson plans (M29) · 211 course spaces (M30) · 212 content (M31) · 213 assignments (M32) · 247 question bank and tests (M33) · 256 negative marking (M33) · 214 mastery and tutor (M35) · 248 early warning (M46) · 215 proctoring (M34) · 249 live classes (M36) · 216 early years (M37) · 250 inclusion (M38) · 251 media and portfolios (M91) · 217 library (M39) · 252 surveys (M44) · 253 credentials (M45) · 218 test prep (M40) · 254 session courses (M41) · 219 higher-ed (M42) · 255 store (M43) | Strict shapes for every Stage 4 module, tagged to M29 outcomes and plugged into M30 course spaces |
| 2. Data layer | 259 Stage 4 access (mock only) · 220, 221, 257, 258 fixtures for the 5 demo tenants and the Group · 222–225 MSW handlers + services | Demo courses, content, homework, tests, diaries, library and credentials served through MSW |
| 3. Screens | 226–244: one task per module (M29, M30, M31, M32, M33, M34, M35, M36, M37, M38, M91, M46, M39, M40, M41, M42, M43, M44, M45) with its offline level and its AI helper mocked behind M11 | Every Stage 4 screen clickable in demo mode, per persona and institution type |
| 4. Review | 245 review build + walkthrough · 246 freeze | Frozen Stage 4 scope; build tasks planned at the freeze |
| 5. Build, harden & release | 280–304 (D96, D98, D100): DB + API per module group, M39–M45 writes (D94, D95), seed, parity, real data, harden & release; provider adapters when the Owner supplies accounts | Stage 4 released |

## Stage 5 — People, finance & operations (detail, D140)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Contracts | 349 staff records and 388 recruitment (M47) · 350 staff attendance and leave (M49) · 351 payroll (M48) · 352 appraisal and development (M50) · 353 substitute and cover (M51) · 354 inventory and assets (M57) · 355 procurement and vendors (M58) · 356 facilities and bookings (M59) · 357 labs, workshops and equipment (M89) · 358 service desk and grievances (M63) · 359 scholarships and aid (M87) · 360 archive and statutory returns (M88) · 361 governance and policies (M90) · 362 research and grants (M71) · 363 accreditation (M72) | Strict shapes for every Stage 5 module, keyed to staff records (M47) and stock and assets (M57) |
| 2. Data layer | 364 Stage 5 access (mock only) · 365–367 fixtures for the 5 demo tenants and the Group · 368–370 MSW handlers + services | Demo staff, pay, leave, stock, tickets, aid, returns and boards served through MSW |
| 3. Screens | 371–385: one task per module (M47, M49, M48, M50, M51, M57, M58, M59, M89, M63, M87, M88, M90, M71, M72) with its offline level and its AI helper mocked behind M11 | Every Stage 5 screen clickable in demo mode, per persona and institution type |
| 4. Review | 386 review build + walkthrough · 387 freeze | Frozen Stage 5 scope; build tasks planned at the freeze |
| 5. Build, harden & release | 433–461 (D173): M57–M59 writes and controls, DB + API per module (Stage 5 access real in 439), sealed free text from the start, seed, parity, real data, harden & release; provider adapters when the Owner supplies accounts | Stage 5 released |

## Stage 6 — Campus life & services (detail, D192)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Contracts | 495 visitors and gate (M60) · 496 emergency and crisis (M85) · 497 health centre (M61) · 498 wellbeing, behaviour and safeguarding (M62) · 499 campus card and wallet (M56) · 500 canteen and meal plans (M54) · 501 campus store (M55) · 502 transport (M52) · 503 hostel and boarding (M53) · 504 events, clubs and activities (M64) · 505 sports (M65) · 506 trips and consent (M66) · 507 placement and careers (M67) · 508 internships (M68) · 509 international and mobility (M69) · 510 alumni and fundraising (M70) | Strict shapes for every Stage 6 module, keyed to the gate and emergency records (M60, M85), restricted care records (M61, M62) and the wallet ledger (M56) |
| 2. Data layer | 511 Stage 6 access (mock only) · 512–514 fixtures for the 5 demo tenants and the Group · 515–517 MSW handlers + services | Demo gates, drills, clinic visits, wallets, meals, routes, rooms, events, trips and placements served through MSW |
| 3. Screens | 518–533: one task per module (M60, M85, M61, M62, M56, M54, M55, M52, M53, M64, M65, M66, M67, M68, M69, M70) with its offline level and its AI helper mocked behind M11 | Every Stage 6 screen clickable in demo mode, per persona and institution type |
| 4. Review | 534 review build + walkthrough · 535 freeze | Frozen Stage 6 scope; build tasks planned at the freeze |
| 5. Build, harden & release | 604–650 (D208): M70 writes and controls (604, 605), Stage 6 access real (606, `0099`), one DB + API task per module with its reads, writes and files (`0100`–`0115`, D209); sealed health, safeguarding and note text from the start; append-only safety records in the database; seed and parity in two parts each (D209), real data, harden & release; provider adapters when the Owner supplies accounts | Stage 6 released |

## Stage 7 — Enterprise & ecosystem (detail, D216)
| Step | Tasks | What exists after |
|---|---|---|
| 1. Contracts | 656 group & franchise console (M73) · 657 BI & reporting (M74) · 658 trust centre (M82) · 659 integrations hub & public API (M75) · 660 marketplace & extension SDK (M76) · 661 website builder (M78) · 662 white-label apps (M77) · 663 Edge node (M79) · 664 smart campus & IoT (M80) · 665 sustainability & ESG (M81) | Strict shapes for every Stage 7 module: group aggregates, reports under the viewer's permissions, API clients and webhooks, signed extensions, Edge sync |
| 2. Data layer | 666 Stage 7 access (mock only) · 667–669 fixtures for the 5 demo tenants and the Group · 670–672 MSW handlers + services | Demo KPIs, reports, API clients, extensions, sites, app builds, Edge nodes, devices and carbon reports served through MSW |
| 3. Screens | 673–682: one task per module (M73, M74, M82, M75, M76, M78, M77, M79, M80, M81) with its offline level and its AI helper mocked behind M11 | Every Stage 7 screen clickable in demo mode, per persona and institution type |
| 4. Review | 683 review build + walkthrough · 684 freeze | Frozen Stage 7 scope; build tasks planned at the freeze |
| 5. Build, harden & release | 685–710 and 783 (D284, migrations from `0133`; DB + API per module, warehouse under the viewer's permissions, public API and webhooks, extension signing, Edge sync, provider adapters when the Owner supplies accounts, seed, parity, real data, release) | Stage 7 released |

## Stage 2 — Nexus Control & delivery (outline; detail at Stage 1 freeze)
Prototype `apps/control`: accounts → plans and quotes → SaaS provisioning → billing and metering → licence files →
fleet registry → releases and channels → extensions → sandboxes/staging (P17) → tenant portability/migrations (P18) →
support desk → access broker (with the M83 approval loop in the institution app) → partners → analytics. Build: control
backend (own DB, own staff SSO), signing service for licences and releases, M84 install agent, Compose + Helm packaging,
air-gapped bundle, tenant export/import (DM-8).
