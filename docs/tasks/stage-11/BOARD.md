# Stage 11 — Tamil Nadu demo & UI at real size · task board

> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5). **SP** = security pass (D168).
> What the demo holds: [`DEMO-DATA.md`](DEMO-DATA.md). Rules: [`STANDARDS.md`](../../STANDARDS.md).

**Step:** in build; approved by the Owner on 2026-12-27 (D355).
**Goal:** ten fictional Tamil Nadu institutions of realistic size run on the Owner's PC, and every main screen is clear and quick with that data.
**Builder:** Claude, one task at a time (as D340) · **Tasks:** 37 (NEX-887–923)

## How this stage works
- The demo has its own database, `nexus_demo` (D356). Development, tests and the five small demo institutions do not change.
- Screens are the point, data is the means: each family of institutions ends with a review by the Owner. Its findings become tasks here.
- Matric is built in full first. Engineering and the academy are the full examples of their families; the rest are variations.
- Every module that fits an institution's type holds at least 24 months of data (Owner, 2026-12-27); see `DEMO-DATA.md`.
- No real person, institution, logo or phone number. No message, payment or call to an outside service leaves the PC.
- Search, filters and paging change released contracts of M02 and M13; approval of this board is the Owner's OK for that.

## Needed from the Owner

| What | Before |
|---|---|
| Check of the Matric draft: fees, exam names, medium, school day, Class 11–12 groups | NEX-894 |
| Check of the calendars and exam rules of CBSE, colleges, nursing and the academy | each task |
| OK of three planner choices: multi-wing school = one campus with four wings; polytechnic = diploma only; English first, Tamil one tap away | NEX-900, 904, 894 |
| Names and prices of the plans, who pays monthly or yearly, days until an invoice is due; until then the sample price list counts | NEX-925 |
| May learners see their own ranks and ask doubts (M40)? They have no right to it today | NEX-906 |

## Foundation

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-887 | Demo stack: database `nexus_demo`, keys that survive a restart, own start command — **SP** | done | Claude | — |
| NEX-888 | Generator: people, homes, dates that move with today; create, reset, save and restore — **SP** | done | Claude | 887 |
| NEX-889 | Demo accounts and sign-in: about six per institution — **SP** | done | Claude | 888 |

## Long lists

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-890 | Search, class and status filters, sorting for learners and people: contracts, backend, mocks — **SP** | done | Claude | 887 |
| NEX-891 | Learner list and one shared "find a person" field that load only what is shown | done | Claude | 890 |
| NEX-892 | The other screens load only the learners and people they show (47 modules) | done | Claude | 891 |
| NEX-893 | No list silently stops at 200 rows; accounts, families and consents are searched and paged on the server; long tables turn pages — **SP** | done | Claude | 890 |

## Schools

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-894 | Matric 1: classes, subjects, staff, learners and families — **SP** | done | Claude | 889 |
| NEX-895 | Matric 2: timetable, attendance, leave and cover | done | Claude | 894 |
| NEX-914 | Class pickers open on the running year; Timetable and Attendance load only what they show | done | Claude | 895 |
| NEX-896 | Matric 3: fees, payments and buses | done | Claude | 894 |
| NEX-915 | Fees and Transport show the newest first, a page at a time | done | Claude | 896 |
| NEX-916 | Staff names by profile: bus drivers, tutors and other staff show by name instead of "Staff member" — **SP** | done | Claude | 915 |
| NEX-897 | Matric 4: exams, marks, report cards, homework and notices | done | Claude | 895 |
| NEX-918 | Courses, homework, tests and live classes follow the place of the right — **SP** | done | Claude | 897 |
| NEX-917 | Exams, report cards, homework, notices and meetings show what matters first, a page at a time — **SP** | done | Claude | 897, 918 |
| NEX-910 | Matric 5a: staff year: HR and hiring, payroll, staff attendance, appraisal | done | Claude | 896 |
| NEX-920 | HR, payroll, staff time and appraisal show the newest first and only what is asked for — **SP** | done | Claude | 910 |
| NEX-919 | Matric 5b: money and things: accounts, stock, assets, purchasing, bookings and repairs | done | Claude | 910 |
| NEX-921 | Accounts, stock, purchasing and repairs show the newest first and what waits for a decision, a page at a time | done | Claude | 919 |
| NEX-911 | Matric 6: campus year: library, canteen, store, gate, health, wellbeing, events, sports, trips, drills — **SP** | done | Claude | 895 |
| NEX-922 | Canteen, gate, events, training and other campus screens show the newest first, a page at a time, with names — **SP** | done | Claude | 911 |
| NEX-912 | Matric 7: all other modules that fit, two year-ends with results and promotion, leavers and alumni, and a check that no module is empty — **SP** | done | Claude | 897, 911, 919 |
| NEX-898 | **Owner review of the Matric screens**; findings become UI tasks | done | Claude | 891–897, 910–912, 919–921 |
| NEX-899 | CBSE school | done | Claude | 912 |
| NEX-900 | Multi-wing school | done | Claude | 899 |
| NEX-901 | Nursery | done | Claude | 898 |

## Colleges and academy

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-902 | Engineering college, with two placement seasons, internships, alumni and **Owner review** | done | Claude | 898 |
| NEX-903 | Arts & science college | done | Claude | 902 |
| NEX-904 | Polytechnic | done | Claude | 902 |
| NEX-905 | Nursing & allied health college | done | Claude | 902 |
| NEX-906 | NEET / JEE / TNPSC academy, with **Owner review** | done | Claude | 898 |
| NEX-907 | University: the full-size test | done | Claude | 903 |

## Finish

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-913 | Self-hosted install: the key policy lacks `transit/hmac`, which anonymous surveys (M44) and credentials (M45) call (found in NEX-887) — **SP** | done | Claude | — |
| NEX-908 | Speed (the attendance figure of the dashboard counts every mark since the start: 2 s with 875,000 marks; with 3.2 million the figures of the dashboard take 10 s, at the university 24 s), the empty timetable of a student at the university (`m16/WeekTab.tsx` reads the subjects of all classes, and the list ends at 2,000 of 8,760) and clarity of the main screens in all ten, phone and desktop, English and Tamil | done | Claude | 899–907 |
| NEX-923 | Record a door tap: find the card by its last 4 digits (private search); the form offers the first 2,000 cards only (found in NEX-922) — **SP** | done | Claude | 922 |
| NEX-924 | Shop till: find the wallet by the last 4 digits of the card; the form offers the first 2,000 wallets only (found in NEX-923) — **SP** | done | Claude | 923 |
| NEX-909 | Harden and release checks — **SP** | done | Claude | 908 |

## Nexus Control: what the institutions pay us (planned on 2026-12-28, waits for the Owner's OK)

| ID | Title | Status | Owner | Depends on |
|---|---|---|---|---|
| NEX-925 | Own demo database for Nexus Control; the ten institutions as customers with contacts, contracts and plans — **SP** | draft, waits for the Owner's OK | — | 907 |
| NEX-926 | Two years of invoices, payments, late payers, credit notes, use and monthly figures | draft, waits for the Owner's OK | — | 925 |
| NEX-927 | Customers, Pricing, Billing, Usage and Analytics with this data: clear and quick, phone and desktop | draft | — | 926 |

## Risks
- **Volume on one PC:** two years are about 14 million attendance marks at one mark a day; the database container has 512 MB of memory. NEX-888 measures it with Matric and NEX-907 with the university before any limit is raised.
- **Work behind the screens:** NEX-890 to 893 touch many released modules. They land before the big institutions, in small merges.
- **Local rules:** fees, boards and exam rules here are drafts until the Owner has checked them.
