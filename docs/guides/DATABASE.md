# Database

PostgreSQL 16 with pgvector (D47). Migrations are hand-written Alembic files in `backend/migrations/versions/`;
`backend/tests/db/test_migrations.py` proves the SQLAlchemy models equal the migrated schema.

Migrations: product `0155_first_calendar`, Nexus Control `c0022_public_trust`.

## Platform

| Module | Name | File |
|---|---|---|
| — | Audit and events | [audit-events.md](database/platform/audit-events.md) |
| — | Demo data | [demo-data.md](database/platform/demo-data.md) |
| — | Local demo of Tamil Nadu institutions | [local-demo.md](database/platform/local-demo.md) |
| M73–M82 | Stage 7 access | [stage7-access.md](database/platform/stage7-access.md) |
| M01 | Tables / Tenant freeze | [m01.md](database/platform/m01.md) |
| M02 | Identity | [m02.md](database/platform/m02.md) |
| M03 | Themes and fonts | [m03.md](database/platform/m03.md) |
| M04 | Text overrides | [m04.md](database/platform/m04.md) |
| M05 | Plans and usage | [m05.md](database/platform/m05.md) |
| M06 | Privacy | [m06.md](database/platform/m06.md) |
| M07 | Notifications | [m07.md](database/platform/m07.md) |
| M08 | Forms and fields | [m08.md](database/platform/m08.md) |
| M09 | Import jobs | [m09.md](database/platform/m09.md) |
| M10 | Sync | [m10.md](database/platform/m10.md) |
| M11 | AI | [m11.md](database/platform/m11.md) |
| M83 | Keys and field encryption / Provider access | [m83.md](database/platform/m83.md) |
| — | Object storage | [object-storage.md](database/platform/object-storage.md) |
| — | Permissions and module switches | [permissions.md](database/platform/permissions.md) |
| — | Roles and tenant isolation | [roles.md](database/platform/roles.md) |

## Control

| Module | Name | File |
|---|---|---|
| M84 | Install agent | [m84.md](database/control/m84.md) |
| — | Nexus Control | [nexus-control.md](database/control/nexus-control.md) |

## Core

| Module | Name | File |
|---|---|---|
| M12 | Staff admissions | [m12.md](database/core/m12.md) |
| M13 | Learner records | [m13.md](database/core/m13.md) |
| M14 | Families and guardians | [m14.md](database/core/m14.md) |
| M15 | Academic structure | [m15.md](database/core/m15.md) |
| M16 | Timetable | [m16.md](database/core/m16.md) |
| M17 | Attendance | [m17.md](database/core/m17.md) |
| M18 | Fees and payments | [m18.md](database/core/m18.md) |
| M19 | Accounting | [m19.md](database/core/m19.md) |
| M20 | Gradebook | [m20.md](database/core/m20.md) |
| M21 | Exams | [m21.md](database/core/m21.md) |
| M22–M23 | Report cards and issued documents | [m22-m23.md](database/core/m22-m23.md) |
| M24 | Communication | [m24.md](database/core/m24.md) |
| M28 | My numbers on the home page | [m28.md](database/core/m28.md) |
| M86 | Year-end rollover | [m86.md](database/core/m86.md) |

## Teaching

| Module | Name | File |
|---|---|---|
| M29 | Curriculum and lesson planning | [m29.md](database/teaching/m29.md) |
| M30 | Courses and discussions | [m30.md](database/teaching/m30.md) |
| M31 | Content studio | [m31.md](database/teaching/m31.md) |
| M32 | Assignments | [m32.md](database/teaching/m32.md) |
| M33 | Online tests | [m33.md](database/teaching/m33.md) |
| M34 | Proctoring | [m34.md](database/teaching/m34.md) |
| M35 | AI tutor and learning paths | [m35.md](database/teaching/m35.md) |
| M36 | Live classes | [m36.md](database/teaching/m36.md) |
| M37 | Early years | [m37.md](database/teaching/m37.md) |
| M38 | Inclusion | [m38.md](database/teaching/m38.md) |
| M39 | Library | [m39.md](database/teaching/m39.md) |
| M40 | Coaching and test prep | [m40.md](database/teaching/m40.md) |
| M41 | Courses, sessions and packages | [m41.md](database/teaching/m41.md) |
| M42 | Higher-ed academics | [m42.md](database/teaching/m42.md) |
| M43 | Online academy store | [m43.md](database/teaching/m43.md) |
| M44 | Surveys and feedback | [m44.md](database/teaching/m44.md) |
| M45 | Credentials and badges | [m45.md](database/teaching/m45.md) |
| M46 | Early warning | [m46.md](database/teaching/m46.md) |
| M91 | Media and portfolios | [m91.md](database/teaching/m91.md) |

## People Ops

| Module | Name | File |
|---|---|---|
| M47 | HR staff records / HR recruitment | [m47.md](database/people-ops/m47.md) |
| M48 | Payroll / Payroll outputs | [m48.md](database/people-ops/m48.md) |
| M49 | Staff attendance & leave | [m49.md](database/people-ops/m49.md) |
| M50 | Appraisal and professional development | [m50.md](database/people-ops/m50.md) |
| M51 | Substitute and cover | [m51.md](database/people-ops/m51.md) |
| M57 | Inventory and assets | [m57.md](database/people-ops/m57.md) |
| M58 | Vendors, requisitions, quotes and quote comparisons / Purchase orders, receipts, invoices and three-way matches | [m58.md](database/people-ops/m58.md) |
| M59 | Facilities and bookings | [m59.md](database/people-ops/m59.md) |
| M63 | Service desk and grievances | [m63.md](database/people-ops/m63.md) |
| M71 | Research and grants | [m71.md](database/people-ops/m71.md) |
| M72 | Accreditation | [m72.md](database/people-ops/m72.md) |
| M87 | Scholarships and aid | [m87.md](database/people-ops/m87.md) |
| M88 | Archive and statutory returns | [m88.md](database/people-ops/m88.md) |
| M89 | Labs, workshops and equipment | [m89.md](database/people-ops/m89.md) |
| M90 | Governance | [m90.md](database/people-ops/m90.md) |

## Campus life

| Module | Name | File |
|---|---|---|
| M52–M56, M60–M62, M64–M70, M85 | Stage 6 access | [access.md](database/campus-life/access.md) |
| M60 | Visitors and gate | [m60.md](database/campus-life/m60.md) |
| M85 | Emergency and safety | [m85.md](database/campus-life/m85.md) |
| M54 | Canteen and meal plans | [m54.md](database/campus-life/m54.md) |
| M55 | Campus shop | [m55.md](database/campus-life/m55.md) |
| M56 | Campus cards and wallets | [m56.md](database/campus-life/m56.md) |
| M52 | Transport | [m52.md](database/campus-life/m52.md) |
| M53 | Hostel & boarding | [m53.md](database/campus-life/m53.md) |
| M64 | Events & clubs | [m64.md](database/campus-life/m64.md) |
| M65 | Sports & athletics | [m65.md](database/campus-life/m65.md) |
| M66 | Trips & consent | [m66.md](database/campus-life/m66.md) |
| M67 | Placement & careers | [m67.md](database/campus-life/m67.md) |
| M68 | Internships & apprenticeships | [m68.md](database/campus-life/m68.md) |
| M69 | International & mobility | [m69.md](database/campus-life/m69.md) |
| M70 | Alumni & fundraising | [m70.md](database/campus-life/m70.md) |
| M61 | Health centre | [m61.md](database/campus-life/m61.md) |
| M62 | Wellbeing & safeguarding | [m62.md](database/campus-life/m62.md) |

## Enterprise & ecosystem

| Module | Name | File |
|---|---|---|
| M73 | Group & franchise console | [m73.md](database/enterprise/m73.md) |
| M74 | BI & reporting | [m74.md](database/enterprise/m74.md) |
| M82 | Trust centre | [m82.md](database/enterprise/m82.md) |
| M75 | Integrations hub | [m75.md](database/enterprise/m75.md) |
| M76 | Marketplace and extensions | [m76.md](database/enterprise/m76.md) |
| M77 | White-label mobile apps | [m77.md](database/enterprise/m77.md) |
| M78 | Website builder | [m78.md](database/enterprise/m78.md) |
| M79 | Edge node (campus servers) | [m79.md](database/enterprise/m79.md) |
| M80 | Smart campus and devices | [m80.md](database/enterprise/m80.md) |
| M81 | Sustainability | [m81.md](database/enterprise/m81.md) |
| M92 | Cameras | [m92.md](database/enterprise/m92.md) |
