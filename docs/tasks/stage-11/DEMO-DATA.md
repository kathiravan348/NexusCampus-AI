# Stage 11 — What the demo holds

All names, people, fees and places of work are fictional. Towns are real; institution names are chosen in each task and
checked so that they match no real institution. Numbers are targets; a generated institution may differ by 2%.

## The ten institutions

| # | Institution, town | Type | Learners | Guardians | Teaching / support | Sections |
|---|---|---|---|---|---|---|
| 1 | Nursery, Erode | EY | 110 | 200 | 7 / 5 | 5 |
| 2 | Matric school, Madurai | K12 | 1,600 | 2,800 | 75 / 35 | 44 |
| 3 | CBSE school, Coimbatore | K12 | 2,400 | 4,200 | 110 / 45 | 64 |
| 4 | Multi-wing school, Chennai | K12 | 5,800 | 10,000 | 250 / 90 | 145 |
| 5 | Polytechnic, Hosur | HE | 850 | 850 | 50 / 25 | 22 |
| 6 | Arts & science college, Tirunelveli | HE | 3,000 | 3,000 | 150 / 55 | 75 |
| 7 | Engineering college, Coimbatore | HE | 3,600 | 3,600 | 230 / 85 | 90 |
| 8 | Nursing & allied health college, Salem | HE | 650 | 650 | 75 / 50 | 18 |
| 9 | NEET / JEE / TNPSC academy, Chennai | TP | 2,000 | 2,000 | 80 / 50 | 50 |
| 10 | University, Chennai (one campus, four faculties) | HE | 12,000 | 12,000 | 750 / 400 | 300 |
| | **Together** | | **32,010** | **39,300** | **1,777 / 840** | **813** |

Nursing is listed under VOC in `REQUIREMENTS.md` §3; here it is a degree college, so HE (planner's choice, checked in NEX-905).

## What each one shows
Every institution: learners, guardians, staff, timetable, attendance, leave, fees in INR, marks, notices. On top:

| Institution | Its own part |
|---|---|
| Nursery | Daily diary, pickup, milestones; no marks |
| Matric | State Board, Class 10 and 12 board focus, Tamil and English medium, buses |
| CBSE | CBSE subjects and grading, clubs, labs, buses |
| Multi-wing | Nursery, primary, secondary and senior wings, one office view, a large bus fleet |
| Polytechnic | Diploma branches, workshops, internships |
| Arts & science | UG and PG, semesters, credits, two shifts |
| Engineering | Departments, labs, hostel, placements |
| Nursing | Clinical postings (places and dates only, never patients), practical sign-off, hostel |
| Academy | Batches, mock tests, ranks, doubts; adult learners for TNPSC |
| University | Engineering, arts & science, management and health sciences |

## Rules for the data
- **Same every time:** a fixed seed number gives the same people and results on each run.
- **Dates move with today:** a reset sets the year to start on the first of the month six months earlier, so today is mid-term,
  and no holiday falls within seven days of it. The two years before it are generated in the same way. Schools work Monday to Saturday. On a Sunday the demo is closed, as in life.
- **History (Owner, 2026-12-27):** at least the last 24 months in every institution. They touch three academic years, so there are two
  finished year-ends with results, promotion and leavers, and this year up to today. Attendance is one mark a day in the first version.
- **Leavers and alumni:** the learners who left at the two year-ends stay as former learners with their marks, fees and certificates, on top
  of the active numbers above. Five older batches are alumni records only (name, batch, course, work), so M70 is not thin: events,
  donations and campaigns across the 24 months.
- **Placements (M67) and internships (M68):** in the colleges and the university two seasons, the first finished and the second in
  progress: recruiters, drives, applications, interviews, offers, refusals and learners not yet placed. Recruiters are invented companies.
- **Things that need more than a year:** library loans and renewals, staff who join and leave, yearly appraisals, asset wear, statutory
  returns, accreditation evidence, scholarship renewals, fee dues carried forward, and comparisons with last year.
- **All modules that fit:** `MODULES.md` says which types a module serves; a nursery has no placements. Each such module has records
  across the 24 months. Modules that need an outside service or device (live classes, gateways, sensors, cameras) show their lists,
  settings and history, not a live connection.
- **Not perfect on purpose:** about 12% of invoices late, 6% of learners below 75% attendance, teachers on leave without
  cover, a late bus, leave requests waiting, a few missing papers.
- **Local:** Tamil names in English letters for most and in Tamil script for some; mostly initials, few surnames; INR; UPI, cash and bank.
- **Safe:** emails end in `.example.edu` or `.test`; phones start with `+910`, which no Indian line has; no ID numbers;
  no SMS, email, payment or AI provider is configured.

## Matric school in detail (draft for the Owner)

| Area | Proposal |
|---|---|
| Classes | LKG, UKG: 2 sections each · Classes 1–10: 3 each · Classes 11–12: 5 each = 44 |
| Learners | KG 4 × 30 = 120 · Classes 1–10 30 × 36 = 1,080 · Classes 11–12 10 × 40 = 400 → 1,600 |
| Families | About 1,400 homes, 2,800 guardians, about 200 younger brothers and sisters |
| Medium | English; in Classes 6–10 one section of three is Tamil medium |
| Subjects to Class 10 | Tamil, English, Mathematics, Science, Social Science |
| Classes 11–12, each year | Biology-Mathematics 2, Computer Science 2, Commerce 1 |
| School day | 9:00 to 16:00, 8 periods, Monday to Friday; Saturday until 12:15; kindergarten Monday to Friday until 13:45 |
| Exams | Three unit tests (50 marks, 10% each), quarterly and half-yearly (20% each), annual (30%); grades A1 to E, pass mark 35%; none in the kindergarten |
| Fees | Three terms, INR 20,000 to 45,000 a year by class, bus fee apart — **placeholder amounts** |
| Buses | 6 buses, about 270 learners |
| Support staff (35) | Office 6, accounts 3, labs and library 4, transport 12, housekeeping and security 5, nurse 1, counsellor 1, canteen 3 |
| Staff changes | 12 posts change hands in 24 months: 8 teachers at a year-end, 4 others also at the start of a term; one teacher is on notice, two posts are open |
| Pay | By job, INR 11,000 to 72,000 a month, 6% more each year — **placeholder amounts**; provident fund, state insurance and professional tax by example rules that no expert has checked |
| Stores | 5 stores, 35 items, about 2,500 movements; a count at the end of each term; every delivery belongs to an order |
| Purchases | 18 invented firms, about 145 requests with two or three offers each, and one purchase at every step today — **placeholder prices** |
| Equipment | 200 things from the building to the microscope, with yearly wear and a yearly walk to check them |
| Repairs and rooms | About 190 repairs, 15 regular services, about 390 rooms booked after lessons |
| Accounts | 35 accounts, about 1,200 entries from fees, pay, purchases and bills; financial years April to March, two of them closed; an income of about INR 4 crore a year — **an example, not checked by an accountant** |
| Campus | 370 books in 1,100 copies and 12,700 loans, 65,000 canteen sales by card, 2,200 visitors, 1,500 visits to the sick room, 9 clubs, 6 teams, 13 events and 7 trips a year, 4 drills a year — **placeholder prices, invented texts** |
| Learning | 210 courses with lessons, homework and discussions, short online tests with 65 invented questions, progress and extra practice, 5 surveys, portfolios, awards, support plans |
| Office and care | Admissions of two years, 2 year-ends with a decision for each learner, about 400 leavers and 2,000 older alumni with gifts and events, scholarships, help requests, consents, meetings, policies, a quality review, website, room sensors, energy and carbon |
| Rough size, 24 months | 875,000 attendance marks, 9,600 school and 1,600 bus invoices, 6,600 bus trips, 117,000 marks, 13,300 report cards, 28,600 pieces of homework, about 400 leavers |

**Switched off in the Matric school:** M34 proctored exams, M40 test preparation, M41 packs, M42 terms and credits, M43 course store, M53 hostel,
M67 placements, M68 internships, M69 international, M71 research, M73 group office, and M75, M76, M77, M79 and M92, which need another system,
a device or a camera. **Empty until used:** M10 devices, M11 AI requests, M28 own home pages, M82 trust page (copied from Nexus Control), M83 keys, M84.
**Without files:** minutes, policy texts, sent returns, archive, uploaded papers, photos and recordings have no file, so those lists stay empty.
**Placeholders no expert has checked:** the quality framework, yearly returns, emission factors, questions, risk scores ("demo-1"), support plans.

## The other institutions in short
Each is told with the same generators: what is not named here is as in the Matric school, in the size of the institution.

| Institution | What is its own |
|---|---|
| **Siruvani Kuyil Senior Secondary School** (`cbse`) | LKG, UKG 3 × 30 · Classes 1–10 5 × 38 · Classes 11–12 4 × 40 (maths, biology, commerce, humanities) = 2,400 · Hindi, Informatics, History, Political Science, Geography · two periodic tests (10% each), Term 1 (25%), Term 2 (20%), annual (35%), A1 to E, pass 33% · INR 48,000 to 96,000 a year · 8 buses — **placeholders** |
| **Kadal Thendral Integrated School** (`wings`) | Lessons and exams as in the CBSE school · LKG, UKG 8 × 30 · Classes 1–5 11 × 40 · Classes 6–10 11 × 42 · Classes 11–12 9 × 45 = 5,800 in 144 classes · nursery, primary, secondary and senior wing on one campus · 249 teachers, 90 others · 18 buses |
| **Manjal Mottu Nursery** (`nursery`) | Play group 1, LKG 2, UKG 2 groups of 22 = 110 · 7 teachers, 5 others · diary, pickup, milestones, portfolios · INR 28,000 to 32,000 a year · no learner account · off: marks, exams, courses, library, buses, canteen, cards, shop, clubs, sports, counselling, alumni, aid, governance, sensors |
| **Anaimalai Thendral College of Engineering** (`engineering`) | Eight B.E./B.Tech. and two M.E. courses, 90 classes = 3,540 · 240 teachers, 99 others · tests 10% each, two semester exams 35% each, O to RA, pass 50% · credits, electives, theses · hostel with 900 beds · 19 firms, two placement seasons · internships · 10 buses — **placeholders** |
| **Porunai Nila Arts and Science College** (`arts`) | 75 classes of 40 = 3,000 in two shifts: 8:30 to 13:00 and 13:30 to 17:55, six days · shift II has its own teachers · 162 teachers, 54 others · 10 firms · 5 buses |
| **Thenpennai Chudar Polytechnic College** (`polytechnic`) | Six diplomas over three years, 21 classes of 40 = 840 · seven workshops and laboratories · 61 teachers, 30 others · 8 firms, apprenticeship in year 3 · small hostel · 3 buses |
| **Servarayan Nila College of Nursing and Allied Health Sciences** (`nursing`) | B.Sc. Nursing, Physiotherapy, Laboratory, Radiology: 18 classes = 652 · 49 teachers, 45 others · postings in hospitals, no patient named · hostel for half of them · 4 buses |
| **Kalangarai Ilakku Academy** (`academy`) | NEET, JEE, TNPSC: 50 batches of 40 = 2,000, day and evening · six mock series with ranks and percentiles, 4 marks right, 1 off for wrong; TNPSC 1.5 and none · doubts, weak topics, monthly reports to parents · 94 teachers, 36 others · INR 12,000 to 115,000 a year · off: buses, canteen, cards, shop, sports, trips, aid — **placeholders** |
| **Palar Thendral University** (`university`) | Four faculties, 30 courses, 304 classes = 11,992 · 710 teachers, 387 others · exams, credits and placements as in the engineering college · 41 research projects with grants, papers and ethics approvals · hostel with ten blocks for a third of the students · 14 buses — **placeholders** |

**Accounts:** principal, office, accountant, class teacher, a parent of two learners, a Class 12 learner.

**Screens to review with the Owner (NEX-898):** home of each account · learner list and profile · roll call on a phone ·
timetable · cover for an absent teacher · fee dues and a payment · bus list · marks entry · report card · notices.
For each: is the next step clear, is anything cut off or slow, does it read well in Tamil, does it work at 360 px?

## Nexus Control (plan, NEX-925 and 926; waits for the Owner's OK)
What the institutions pay for NexusCampus. The prices are those of the sample price list, **not checked by the Owner**.

| Customer | Learners | Plan | INR a learner a month | Pays by | INR a year without GST |
|---|---|---|---|---|---|
| Nursery | 110 | Starter | 29 | month | 38,280 |
| Matric school | 1,600 | Standard | 49 | year | 9,40,800 |
| CBSE school | 2,400 | Standard | 49 | year | 14,11,200 |
| Multi-wing school | 5,800 | Enterprise | 79 | year | 54,98,400 |
| Polytechnic | 840 | Standard | 49 | month | 4,93,920 |
| Arts & science college | 3,000 | Standard | 49 | year | 17,64,000 |
| Engineering college | 3,540 | Standard + AI Plus | 58 | year | 24,63,840 |
| Nursing college | 652 | Standard | 49 | month | 3,83,376 |
| Academy | 2,000 | Standard + AI Plus | 58 | month | 13,92,000 |
| University | 11,992 | Enterprise | 79 | year | 1,13,68,416 |
| **Together** | 31,934 | | | | **2,57,54,232** |
