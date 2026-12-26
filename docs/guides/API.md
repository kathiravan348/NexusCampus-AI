# API

In prototype mode (`VITE_DATA_MODE=mock`), MSW serves `/api/v1/*` using request headers `X-Nexus-Tenant`, `X-Nexus-User`, and optional `X-Nexus-Scenario` (`empty`, `error`, `slow`, `offline`). Lists return `{ items, total, page, pageSize }` (D15); errors return `{ error: { code, message, details? } }`.

## Platform

| Module | Name | File |
|---|---|---|
| M01 | Institution setup | [m01.md](api/platform/m01.md) |
| M02 | Users & access / SCIM 2.0 | [m02.md](api/platform/m02.md) |
| M03 | Theme studio | [m03.md](api/platform/m03.md) |
| M04 | Text & language studio | [m04.md](api/platform/m04.md) |
| M05 | Plan & usage | [m05.md](api/platform/m05.md) |
| M06 | Audit & privacy | [m06.md](api/platform/m06.md) |
| M07 | Notifications | [m07.md](api/platform/m07.md) |
| M08 | Forms and fields | [m08.md](api/platform/m08.md) |
| M09 | Import & migration | [m09.md](api/platform/m09.md) |
| M10 | Sync centre | [m10.md](api/platform/m10.md) |
| M11 | Nexus Assist | [m11.md](api/platform/m11.md) |
| M83 | Data vault & access | [m83.md](api/platform/m83.md) |
| — | Sign-in and sessions | [sign-in.md](api/platform/sign-in.md) |

## Control

| Module | Name | File |
|---|---|---|
| M84 | Install & updates | [m84.md](api/control/m84.md) |
| — | Nexus Control | [nexus-control.md](api/control/nexus-control.md) |

## Core

| Module | Name | File |
|---|---|---|
| M12 | Staff admissions / Admissions enquiry forms | [m12.md](api/core/m12.md) |
| M13 | Learner records | [m13.md](api/core/m13.md) |
| M14 | Families and guardians | [m14.md](api/core/m14.md) |
| M15 | Academic structure | [m15.md](api/core/m15.md) |
| M16 | Timetable & scheduling | [m16.md](api/core/m16.md) |
| M17 | Attendance | [m17.md](api/core/m17.md) |
| M18 | Fees & payments | [m18.md](api/core/m18.md) |
| M20 | Assessment & gradebook | [m20.md](api/core/m20.md) |
| M21 | Exams | [m21.md](api/core/m21.md) |
| M22 | Report cards | [m22.md](api/core/m22.md) |
| M23 | Issued documents | [m23.md](api/core/m23.md) |
| M24 | Communication | [m24.md](api/core/m24.md) |
| M25–M28 | Portal homes and dashboards | [m25-m28.md](api/core/m25-m28.md) |
| M86 | Year-end rollover | [m86.md](api/core/m86.md) |

## Teaching

| Module | Name | File |
|---|---|---|
| M29 | Curriculum & lesson planning | [m29.md](api/teaching/m29.md) |
| M30 | Courses & discussions | [m30.md](api/teaching/m30.md) |
| M31 | Content studio | [m31.md](api/teaching/m31.md) |
| M32 | Assignments | [m32.md](api/teaching/m32.md) |
| M33 | Online tests | [m33.md](api/teaching/m33.md) |
| M34 | Proctoring | [m34.md](api/teaching/m34.md) |
| M35 | AI tutor and learning paths | [m35.md](api/teaching/m35.md) |
| M36 | Live classes | [m36.md](api/teaching/m36.md) |
| M37 | Early years diary | [m37.md](api/teaching/m37.md) |
| M38 | Inclusion support | [m38.md](api/teaching/m38.md) |
| M39 | Library | [m39.md](api/teaching/m39.md) |
| M40 | Coaching & test prep | [m40.md](api/teaching/m40.md) |
| M41 | Courses, sessions & packages | [m41.md](api/teaching/m41.md) |
| M42 | Higher-ed academics | [m42.md](api/teaching/m42.md) |
| M43 | Online academy store | [m43.md](api/teaching/m43.md) |
| M44 | Surveys & feedback | [m44.md](api/teaching/m44.md) |
| M45 | Credentials & badges | [m45.md](api/teaching/m45.md) |
| M46 | Learning analytics & early warning | [m46.md](api/teaching/m46.md) |
| M91 | Media, portfolios & learning evidence | [m91.md](api/teaching/m91.md) |

## People Ops

| Module | Name | File |
|---|---|---|
| M47 | HR & recruitment | [m47.md](api/people-ops/m47.md) |
| M48 | Payroll | [m48.md](api/people-ops/m48.md) |
| M49 | Staff attendance & leave | [m49.md](api/people-ops/m49.md) |
| M50 | Appraisal & development | [m50.md](api/people-ops/m50.md) |
| M51 | Substitute & cover | [m51.md](api/people-ops/m51.md) |
| M57 | Inventory & assets | [m57.md](api/people-ops/m57.md) |
| M58 | Procurement & vendors | [m58.md](api/people-ops/m58.md) |
| M59 | Facilities & bookings | [m59.md](api/people-ops/m59.md) |
| M63 | Service desk & grievances | [m63.md](api/people-ops/m63.md) |
| M71 | Research & grants | [m71.md](api/people-ops/m71.md) |
| M72 | Accreditation & inspection | [m72.md](api/people-ops/m72.md) |
| M87 | Scholarships & aid | [m87.md](api/people-ops/m87.md) |
| M88 | Archive & statutory returns | [m88.md](api/people-ops/m88.md) |
| M89 | Labs, workshops & equipment | [m89.md](api/people-ops/m89.md) |
| M90 | Governance & policies | [m90.md](api/people-ops/m90.md) |

## Campus life

| Module | Name | File |
|---|---|---|
| M52 | Transport | [m52.md](api/campus-life/m52.md) |
| M53 | Hostel & boarding | [m53.md](api/campus-life/m53.md) |
| M54 | Canteen & meal plans | [m54.md](api/campus-life/m54.md) |
| M55 | Campus store | [m55.md](api/campus-life/m55.md) |
| M56 | Campus card & wallet | [m56.md](api/campus-life/m56.md) |
| M60 | Visitors & gate | [m60.md](api/campus-life/m60.md) |
| M61 | Health centre | [m61.md](api/campus-life/m61.md) |
| M62 | Wellbeing & safeguarding | [m62.md](api/campus-life/m62.md) |
| M64 | Events & clubs | [m64.md](api/campus-life/m64.md) |
| M65 | Sports & athletics | [m65.md](api/campus-life/m65.md) |
| M66 | Trips & consent | [m66.md](api/campus-life/m66.md) |
| M67 | Placement & careers | [m67.md](api/campus-life/m67.md) |
| M68 | Internships & apprenticeships | [m68.md](api/campus-life/m68.md) |
| M69 | International & mobility | [m69.md](api/campus-life/m69.md) |
| M70 | Alumni & fundraising | [m70.md](api/campus-life/m70.md) |
| M85 | Emergency & safety | [m85.md](api/campus-life/m85.md) |

## Enterprise & ecosystem

| Module | Name | File |
|---|---|---|
| M73 | Group & franchise console | [m73.md](api/enterprise/m73.md) |
| M74 | BI & reporting | [m74.md](api/enterprise/m74.md) |
| M82 | Trust centre | [m82.md](api/enterprise/m82.md) |
| M75 | Integrations hub | [m75.md](api/enterprise/m75.md) |
| M76 | Marketplace and extensions | [m76.md](api/enterprise/m76.md) |
| M77 | White-label mobile apps | [m77.md](api/enterprise/m77.md) |
| M78 | Website builder | [m78.md](api/enterprise/m78.md) |
| M79 | Edge node (campus servers) | [m79.md](api/enterprise/m79.md) |
| M80 | Smart campus and devices | [m80.md](api/enterprise/m80.md) |
| M81 | Sustainability | [m81.md](api/enterprise/m81.md) |
| M92 | Cameras | [m92.md](api/enterprise/m92.md) |
