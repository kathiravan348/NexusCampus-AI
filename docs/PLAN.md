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

**Current: no stage in build. Stage 11 is planned and waits for the Owner's approval (D355).** The ten stages are released: 1 on 2026-11-21, 2 on 2026-11-23, 3 on 2026-11-26,
4 on 2026-12-06, 5 on 2026-12-17, 6 on 2026-12-21, 7 on 2026-12-23, 8 on 2026-12-25, 9 on 2026-12-26 and 10 on 2026-12-27 (D353). Open items
are in `docs/review/OWNER-CHECKLIST.md`.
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

## Next stage
How to add a module or a stage: `docs/STANDARDS.md` §14. **Approved by the Owner on 2026-12-24 (D310).** The order follows the shortlist in `docs/ENHANCEMENTS.md`.

| Stage | Name | Modules | Exit: what is true after it |
|---|---|---|---|
| 8 | Real records & papers | M01, M02, M09, M12–M23, M47, M54, M74, M86, P15 | A new institution starts empty, imports or enters its people, runs attendance, fees, marks and results, prints its papers and closes the year. Released |
| 9 | Connected campus | M17, M25, M52, M60, M64–M66, M75, M80 | Bus attendance by crew, teacher or student leader, long trips, gate attendance, plug-in connectors and a live bus map work with real learners. Released |
| 10 | Dashboards & cameras | M25–M28, M74, cameras (new, planned as M92) | Each role has a useful home page and trends; people chosen by the admin can view cameras. Released |
| 11 | Tamil Nadu demo & UI at real size | M02, M13 and the lists of the other modules; demo data | Ten fictional Tamil Nadu institutions of real size run on the Owner's PC and the main screens are clear and quick with them. Planned, not approved |

The Stage 9 and 10 lists are checked again when each stage opens, because Stage 8 may change what they need. Task files are written two ahead.

## Demo tenants (mock and seed)
*Little Steps* (EY), *Riverside School* (K12, under the 2-campus *Riverside Education Group*, GRP), *Northbridge
University* (HE), *Apex Coaching* (TP), *Harmony Music Academy* (SK). All fictional; Riverside runs in Hindi and Apex in
Tamil (D42); the Group exercises inherited and locked themes and text overrides.
