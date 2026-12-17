# Stage 5 — People, finance & operations · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5).
> D168: from NEX-375 on, one task per module (screens, writes, controls, text keys, guides; ≤ 120 lines); a split
> is noted in the row. NEX-374, NEX-423 and NEX-424 stay as planned.
> D170: in NEX-375–385 the dependency on the row before is order only: the planner drops it when the Files do not
> overlap any task in progress or in review, so Codex and Gemini build modules in parallel.

**Step:** release review — every task done, waiting for the Owner (`STAGE-5-RELEASE.md`); build (frozen D173, 2026-12-09; design D140; `docs/PLAN.md` → Stage 5) · **Modules:** M47–M51, M57–M59, M63, M71, M72, M87–M90 ·
**Module list and order:** approved by the Owner 2026-12-06 (D141).

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-349 | Contracts (M47): positions, staff employment records, onboarding tasks | B | done | Gemini | 146 |
| NEX-388 | Contracts (M47): job posts, applicants, AI CV screening (a person decides), interviews, offers — split from NEX-349 | B | done | Gemini | 349 |
| NEX-350 | Contracts (M49): shifts, staff clock events (L2), attendance days, leave types and policies, balances, staff leave requests | B | done | Codex | 349 |
| NEX-351 | Contracts (M48): country rule packs, salary structures, pay runs, payslips | B | done | Codex | 349, 350 |
| NEX-389 | Contracts (M48): statutory filings, bank files, AI anomaly flags (a person decides) — split from NEX-351 | B | done | Codex | 351 |
| NEX-352 | Contracts (M50): goals, observations, appraisal cycles and reviews, PD courses, certifications, AI summaries | B | done | Gemini | 349 |
| NEX-353 | Contracts (M51): cover requests from staff absence, cover proposals with reasons, cover log, fairness rules | B | done | Gemini | 350 |
| NEX-354 | Contracts (M57): stores, stock items and movements (L2), stock levels, assets, tags, depreciation | B | done | Gemini | 146 |
| NEX-390 | Contracts (M57): stock counts, asset audits, AI reorder suggestions (a person decides) — split from NEX-354 | B | done | Gemini | 354 |
| NEX-355 | Contracts (M58): vendors, requisitions, quotes, AI quote comparison (a person decides) | B | done | Codex | 354 |
| NEX-393 | Contracts (M58): purchase orders, goods receipts (M57 receipts), vendor invoices and 3-way match — split from NEX-355 | B | done | Codex | 355 |
| NEX-356 | Contracts (M59): space bookings, maintenance tickets (L2), preventive maintenance plans, AI triage | B | done | Gemini | 354 |
| NEX-357 | Contracts (M89): lab and workshop safety logs, risk checks, equipment calibration | B | done | Codex | 354, 356 |
| NEX-394 | Contracts (M89): practical, clinical and flight-hour sign-off — split from NEX-357 | B | done | Codex | 357 |
| NEX-358 | Contracts (M63): service catalogue, requests, complaints and grievances (anonymous option, routed around the named person), SLA | B | done | Codex | 146 |
| NEX-359 | Contracts (M87): aid programmes, sponsors, applications, means tests | B | done | Codex | 146 |
| NEX-391 | Contracts (M87): awards, renewals, disbursements (M18 award credits), sponsor reports, AI eligibility matching (a person decides) — split from NEX-359 | B | done | Gemini | 359 |
| NEX-360 | Contracts (M88): statutory return packs, return runs, validation issues, submissions | B | done | Gemini | 146 |
| NEX-392 | Contracts (M88): append-only archive records and versions (WORM; retention from M06) — split from NEX-360 | B | done | Gemini | 146 |
| NEX-361 | Contracts (M90): boards and committees, meetings, agendas, resolutions, minutes, AI minutes summaries (a person decides) | B | done | Gemini | 349 |
| NEX-395 | Contracts (M90): policy library, policy versions, mandatory acknowledgements — split from NEX-361 | B | done | Gemini | 361 |
| NEX-362 | Contracts (M71): research projects, grants and budget lines | B | done | Codex | 349 |
| NEX-396 | Contracts (M71): publications, ethics approvals — split from NEX-362 | B | done | Codex | 362 |
| NEX-363 | Contracts (M72): accreditation frameworks, criteria, evidence links, self-study reports (AI drafts reviewed) | B | done | Gemini | 361 |
| NEX-364 | Stage 5 access (mock only, D75): permission codes, roles, menu, module entitlements in `fixtures/stage5-access.ts` | B | done | Codex | 349–363, 388 |
| NEX-365 | Fixtures (M47): positions, staff employment, onboarding, recruitment for the 5 demo tenants — split D148 | B | done | Gemini | 349, 388, 364 |
| NEX-397 | Fixtures (M49, M48): shifts, clock events, attendance, leave; rule packs, salary structures, pay runs, payslips, filings — split from NEX-365 | B | done | Codex | 350, 351, 365 |
| NEX-398 | Fixtures (M50, M51): goals, observations, appraisals, PD, certifications, AI summaries; cover requests, proposals, log, fairness — split from NEX-365 | B | done | Gemini | 352, 353, 397 |
| NEX-366 | Fixtures (M57): stores, stock, movements, levels, assets, depreciation, counts, audits, reorder — split D149 | B | done | Codex | 354, 390, 364, 365 |
| NEX-399 | Fixtures (M63): service catalogue, requests, complaints, grievances, events, AI triage — split from NEX-366 | B | done | Gemini | 358, 364, 365 |
| NEX-400 | Fixtures (M58): vendors, requisitions, quotes, comparison, purchase orders, receipts, invoices, 3-way match — split from NEX-366 | B | done | Gemini | 355, 393, 366 |
| NEX-401 | Fixtures (M59, M89): bookings, maintenance tickets and plans, AI triage; lab safety, risk checks, calibration, practical sign-off — split from NEX-366 | B | done | Gemini | 356, 357, 394, 366 |
| NEX-367 | Fixtures (M87): sponsors, programmes, applications, means tests, awards, renewals, disbursements, sponsor reports, AI matching — split D150 | B | done | Gemini | 359, 391, 364, 365 |
| NEX-402 | Fixtures (M88): statutory return packs, runs, issues; archive records and versions — split from NEX-367 | B | done | Gemini | 360, 392, 364, 365 |
| NEX-403 | Fixtures (M90): boards, meetings, agendas, resolutions, minutes, AI summaries; policies, versions, acknowledgements — split from NEX-367 | B | done | Gemini | 361, 395, 364, 365 |
| NEX-404 | Fixtures (M71, M72): research projects, grants, budget lines, publications, ethics; accreditation frameworks, criteria, evidence, self-study — split from NEX-367 | B | done | Gemini | 362, 396, 363, 364, 365 |
| NEX-368 | MSW read handlers + services (M47): positions, staff employment, onboarding, recruitment; Stage 5 access in the mock db — split D152 | B | done | Gemini | 364, 365 |
| NEX-405 | MSW read handlers + services (M49): shifts, clock events, attendance days, leave types, policies, balances, leave requests — split from NEX-368 | B | done | Gemini | 368, 397 |
| NEX-406 | MSW read handlers + services (M48): rule packs, salary structures, pay runs, payslips (own only for staff), filings, bank files, anomaly flags — split from NEX-368 | B | done | Gemini | 405, 397 |
| NEX-407 | MSW read handlers + services (M50): cycles, goals, observations, appraisals, PD, certifications, AI suggestions (own scope for teachers) — split from NEX-368, D153 | B | done | Gemini | 406, 398 |
| NEX-408 | MSW read handlers + services (M51): cover requests, assignments; proposals, fairness rules, loads for cover managers — split from NEX-407, D153 | B | done | Gemini | 407, 398 |
| NEX-369 | MSW read handlers + services (M57): stores, stock, movements, levels, assets, depreciation, counts, audits, reorder — split D154 | B | done | Gemini | 408, 366 |
| NEX-409 | MSW read handlers + services (M58): vendors, requisitions, quotes, comparison, purchase orders, receipts, invoices, 3-way match — split from NEX-369 | B | done | Gemini | 369, 400 |
| NEX-410 | MSW read handlers + services (M59, M89): bookings, maintenance, AI triage; lab safety, risk checks, calibration, sign-off — split from NEX-369 | B | done | Gemini | 409, 401 |
| NEX-411 | MSW read handlers + services (M63): service catalogue, requests, complaints and grievances (own / anonymous scope), AI triage — split from NEX-369 | B | done | Gemini | 410, 399 |
| NEX-370 | MSW read handlers + services (M87): sponsors, programmes, applications (own scope), means tests, awards, renewals, disbursements, sponsor reports, AI eligibility matches — split D158 | B | done | Gemini | 411, 367 |
| NEX-412 | MSW read handlers + services (M88): return packs, runs, validation issues, submissions; archive records and versions — split from NEX-370 | B | done | Gemini | 370, 402 |
| NEX-413 | MSW read handlers + services (M90): boards, meetings, agendas, resolutions, minutes, AI summaries; policies, versions, acknowledgements — split from NEX-370 | B | done | Gemini | 412, 403 |
| NEX-414 | MSW read handlers + services (M71, M72): research projects, grants, budget lines, publications, ethics; accreditation frameworks, criteria, evidence, self-study — split from NEX-370 | B | done | Gemini | 413, 404 |
| NEX-371 | M47 HR & recruitment screens (read): staff, positions, onboarding, recruitment, CV screening suggestions (a person decides) — split D161 | C | done | Gemini | 368 |
| NEX-415 | M47 recruitment writes (mocks + services): applicant stage, CV screening decision (a person decides), offer send / response / withdraw — split D162 | B | done | Gemini | 368, 414 |
| NEX-416 | M47 staff and hiring writes (mocks + services): onboarding done, position and employment status, job post publish / close, interview outcome — split D162 | B | done | Gemini | 415 |
| NEX-417 | M47 recruitment write controls in the HR & recruitment screens (job posts, stage moves, CV decisions, offers, interview outcome), i18n, guides — split D162, D163 | C | done | Gemini | 371, 416 |
| NEX-418 | M47 staff write controls (onboarding done, position status, employment status), i18n, guides — split D163 | C | done | Gemini | 417 |
| NEX-372 | M49 staff attendance & leave screens (read): shifts, attendance days, clock events, leave balances and requests — split D164 | C | done | Gemini | 405, 418 |
| NEX-419 | M49 writes (mocks + services): clock in / out with the L2 offline queue (`clientId` dedupe), leave apply / cancel / approve / reject — split D164 | B | done | Gemini | 405, 372 |
| NEX-420 | M49 write controls: clock in / out (offline L2 queue), leave apply / cancel / decide, i18n, guides — split D164 | C | done | Gemini | 419 |
| NEX-373 | M48 payroll screens (read, online only): pay runs, payslips (own for staff), filings, bank files, AI flags — split D165 | C | done | Gemini | 406, 420 |
| NEX-421 | M48 writes (mocks + services): pay run calculate / approve / pay / cancel, payslip publish, AI flag decide, payslip file link — split D165 | B | done | Claude | 406, 373 |
| NEX-422 | M48 write controls in the Payroll screens, i18n, guides — split D165 | C | done | Gemini | 373, 421 |
| NEX-374 | M50 appraisal & development screens (read): cycles, goals, observations, reviews, PD, certifications, AI suggestions — split D166 | C | done | Codex | 407, 422 |
| NEX-423 | M50 writes (mocks + services): goals, observations record / share / acknowledge, self / manager review, sign-off, AI suggestion decide — split D166 | B | done | Codex | 407, 374 |
| NEX-424 | M50 write controls in the Appraisal screens, i18n, guides — split D166 | C | done | Codex | 374, 423 |
| NEX-375 | M51 writes (mocks + services): accept / override proposals, assign, notify, cancel, mark done (L2) — split D168 (read / write), D170 dep on 424 dropped | B | done | Gemini | 408 |
| NEX-425 | M51 Substitute & cover screens (read + write controls), i18n, guides — split from NEX-375 (D168) | C | done | Codex | 375 |
| NEX-376 | M57 Inventory & assets screens (read) — split D168 (read / write; writes with offline L2 stock counts follow), D170 dep on 375 dropped | C | done | Gemini | 369 |
| NEX-377 | M58 Procurement & vendors screens (read) — split D168 (read / write), dep on 376 kept (same modules.ts, i18n, guides) | C | done | Gemini | 409, 376 |
| NEX-378 | M59 Facilities & bookings screens (read) — split D168 (read / write), dep on 377 kept (same modules.ts, i18n, guides) | C | done | Codex | 410, 377 |
| NEX-426 | M89 writes (mocks + services): record practical entry, sign off (L2), reject — split from NEX-379 (D168, read / write), D170 no dep on 378 (no file overlap) | B | done | Gemini | 410 |
| NEX-379 | M89 Laboratory, workshop & equipment screens (read + write controls) — writes split to NEX-426 (D168), dep on 378 kept (same modules.ts, i18n, guides) | C | done | Codex | 378, 426 |
| NEX-427 | M63 writes (mocks + services): raise (L2; grievance online only), comment, assign, status, AI decision — split from NEX-380 (D168, read / write), D170 no dep on 379 (no file overlap) | B | done | Gemini | 411 |
| NEX-380 | M63 Grievances & service desk screens (read + write controls) — writes split to NEX-427 (D168) | C | done | Codex | 411, 379, 427 |
| NEX-428 | M87 writes (mocks + services): apply, submit, withdraw, review, decide, AI match decision (online only) — split from NEX-381 (D168, read / write), D170 no dep on 380 (no file overlap) | B | done | Gemini | 370 |
| NEX-381 | M87 Scholarships, financial aid & sponsorships (screens) — writes split to NEX-428 (D168) | C | done | Codex | 370, 428, 380 |
| NEX-429 | M88 writes (mocks + services): statutory return runs (create, validate, submit, outcome), archive legal hold (online only) — split from NEX-382 (D168, read / write), D170 no dep on 381 (no file overlap) | B | done | Gemini | 412 |
| NEX-382 | M88 Digital archive, retention & statutory returns (screens) — writes split to NEX-429 (D168), dep on 381 kept (same modules.ts, i18n, guides) | C | done | Codex | 412, 429, 381 |
| NEX-430 | M90 writes (mocks + services): meetings, resolutions, minutes approval, AI summary decision (online only); policy approval; acknowledgement (L2) — split from NEX-383 (D168, read / write), dep on 429 (same handlers/index.ts), D170 no dep on 382 | B | done | Gemini | 413, 429 |
| NEX-383 | M90 Governance, boards & policies (screens) — writes split to NEX-430 (D168), dep on 382 kept (same modules.ts, i18n, guides) | C | done | Codex | 413, 430, 382 |
| NEX-431 | M71 writes (mocks + services): projects, grant applications and outcomes, ethics submission and decision (online only) — split from NEX-384 (D168, read / write), dep on 430 (same handlers/index.ts), D170 no dep on 383; D172 to Codex (Gemini's work in progress on its branch) | B | done | Codex | 414, 430 |
| NEX-384 | M71 Research & grants (HE) (screens) — writes split to NEX-431 (D168), dep on 383 kept (same modules.ts, i18n, guides) | C | done | Codex | 414, 431, 383 |
| NEX-432 | M72 writes (mocks + services): evidence links and review, self-study sections and approval (online only) — split from NEX-385 (D168, read / write), dep on 431 (same handlers/index.ts), D170 no dep on 384; D172 to Codex | B | done | Codex | 414, 431 |
| NEX-385 | M72 Accreditation & inspection (screens + write controls, i18n, guides) — writes split to NEX-432 (D168) | C | done | Codex | 414, 432, 384 |
| NEX-386 | Stage 5 review build: walkthrough per persona × institution type, Playwright smoke | C | done | Codex | 371–385 |
| NEX-387 | Stage 5 freeze (planner + Owner); build tasks planned at the freeze (D173) | — | done | Claude | 386 |
| NEX-433 | M57 writes (mocks + services): stock movements (L2), stock counts and count lines (L2), reorder decisions, asset status — D173 rule 1 | B | done | Codex | 387 |
| NEX-434 | M57 write controls in the Inventory & assets screens, i18n, guides — split from NEX-433 (D168) | C | done | Codex | 433 |
| NEX-435 | M58 requisition writes (mocks + services): requisitions (raise, submit, cancel, approve, reject), vendor quotes, AI comparison decision — D173 rule 1; orders split to NEX-462 (D168) | B | done | Codex | 433 |
| NEX-462 | M58 order writes (mocks + services): purchase orders (raise, issue, cancel), goods receipts (M57 receipt movements), vendor invoices and 3-way match, invoice decision — split from NEX-435 (D168) | B | done | Codex | 435 |
| NEX-436 | M58 requisition write controls (raise, submit, cancel, decide, quotes, AI comparison decision) in the Procurement & vendors screens, i18n, guides — split from NEX-435 (D168); orders and invoices split to NEX-463 | C | done | Codex | 462, 434 |
| NEX-463 | M58 order and invoice write controls (raise order from a chosen quote, issue, cancel, goods receipt, invoice record and decision), i18n, guides — split from NEX-436 (D168), dep on 436 (same files, i18n, guides) | C | done | Codex | 436 |
| NEX-437 | M59 writes (mocks + services): bookings (clash check, approve, cancel), maintenance tickets (raise L2, assign, status), AI triage decision — D173 rule 1 | B | done | Codex | 462 |
| NEX-438 | M59 write controls in the Facilities & bookings screens, i18n, guides — split from NEX-437 (D168), dep on 463 (same i18n, guides) | C | done | Claude (D174) | 437, 463 |
| NEX-439 | Build: Stage 5 access goes real + DB + API for M47 staff records (positions, employment, onboarding) — migrations `0072`, `0073`; no file overlap with NEX-463 | D | done | Claude (D174) | 387 |
| NEX-440 | Build: DB + read API for M47 recruitment: job posts, applicants (retain-until), CV screening suggestions, interviews (sealed notes), offers — migration `0074`; writes split to NEX-464 (D168) | D | done | Claude (D174) | 439 |
| NEX-464 | Build: M47 recruitment writes on the real backend (publish / close, stage moves, screening decision, offers, interview outcome) — split from NEX-440 (D168) | D | done | Claude (D174) | 440 |
| NEX-441 | Build: DB + read API for M49 shifts, assignments, clock events, attendance days, leave types, policies, balances, requests (reasons sealed `field_health`, D175) — migration `0075`; writes split to NEX-465 (D168) | D | done | Claude (D174) | 440 |
| NEX-465 | Build: M49 writes on the real backend (clock in / out L2, leave apply, cancel, decision with balances) — split from NEX-441 (D168) | D | done | Claude (D174) | 441 |
| NEX-442 | Build: DB + read API for M48 rule packs, salary structures, pay runs, payslips (own published only for staff; signed file link) — migration `0076`; pay run writes split to NEX-466 (D176) | D | done | Claude (D174) | 465 |
| NEX-443 | Build: DB + API for M48 statutory filings, bank payment files, AI anomaly flags (reads; a person decides a flag, note sealed) — migration `0077`; no download route in the mock (D176) | D | done | Claude (D174) | 442 |
| NEX-466 | Build: M48 pay run writes on the real backend (calculate, approve with the critical-flag block, pay, cancel, publish payslips) — split from NEX-442 (D176) | D | done | Gemini (Owner's request) | 443 |
| NEX-444 | Build: DB + read API for M50 cycles, goals, observations, reviews, PD, certifications, AI suggestions (comments and AI text sealed, D177) — migration `0078`; writes split to NEX-467 (D168) | D | done | Codex | 443 |
| NEX-467 | Build: M50 writes on the real backend (goal create / status, observation record / share / acknowledge, self review, manager review, sign-off, AI suggestion decision) — split from NEX-444 (D168); replay bound to the person (D178) | D | done | Codex | 444 |
| NEX-445 | Build: DB + read API for M51 cover requests, proposals, assignments, fairness rules, loads computed on read (D179) — migration `0079`; writes split to NEX-468 (D168) | D | done | Codex | 467 |
| NEX-468 | Build: M51 writes on the real backend (accept / override proposals, manual assign, notify, cancel, mark done L2) — split from NEX-445 (D168) | D | done | Codex | 445 |
| NEX-446 | Build: DB + read API for M57 stores, stock items, movements, levels, assets; depreciation computed on read (D180) — migration `0080`; counts, audits and reorder split to NEX-469, writes to NEX-470 (D168) | D | done | Codex | 468, 434 |
| NEX-469 | Build: DB + read API for M57 stock counts, count lines, asset audits, audit lines, reorder suggestions — migration `0081`; split from NEX-446 (D180) | D | done | Codex | 446 |
| NEX-470 | Build: M57 writes on the real backend (stock movements L2, counts and count lines L2, count status with corrections, reorder decisions, asset status) — split from NEX-446 (D180) | D | done | Codex | 469 |
| NEX-447 | Build: DB + read API for M58 vendors, requisitions, vendor quotes, AI quote comparisons — migration `0082`; orders split to NEX-471, writes to NEX-472 / NEX-473 (D181) | D | done | Codex | 470, 436 |
| NEX-471 | Build: DB + read API for M58 purchase orders, goods receipts, vendor invoices, three-way matches — migration `0083`; split from NEX-447 (D181); match rows stored at invoice time (D182) | D | done | Codex | 447 |
| NEX-474 | Docs: split `API.md` and `DATABASE.md` into one file per module in group folders; the two become indexes (D183) | D | done | Codex | 471 |
| NEX-472 | Build: M58 requisition writes on the real backend (raise, submit, cancel, decide, vendor quotes, AI comparison decision) — split from NEX-447 (D181) | D | done | Codex | 471, 474 |
| NEX-473 | Build: M58 order writes on the real backend (raise from a quote, issue, cancel, goods receipts as M57 receipt movements, invoices, 3-way match, invoice decision) — split from NEX-447 (D181) | D | done | Codex | 472 |
| NEX-448 | Build: DB + read API for M59 bookings, maintenance tickets, plans, AI triages — migration `0084`; writes split to NEX-475 / NEX-476 (D184) | D | done | Codex | 473, 438 |
| NEX-475 | Build: M59 booking writes on the real backend (request with clash and timetable check, decision, cancel) — split from NEX-448 (D184) | D | done | Codex | 448 |
| NEX-476 | Build: M59 maintenance writes on the real backend (ticket raise L2, status moves, AI triage decision) — split from NEX-448 (D184) | D | done | Codex | 475 |
| NEX-449 | Build: DB + read API for M89 lab safety log entries, risk checks, equipment calibrations — migration `0085`; practical sign-off split to NEX-477 / NEX-478 (D185) | D | done | Codex | 476 |
| NEX-477 | Build: DB + read API for M89 practical competencies and log entries; progress computed on read — migration `0086`; split from NEX-449 (D185) | D | done | Codex | 449 |
| NEX-478 | Build: M89 practical writes on the real backend (record L2, sign off L2, reject) — split from NEX-449 (D185) | D | done | Codex | 477 |
| NEX-450 | Build: DB + read API for M63 catalogue, requests, events, AI suggestions (subject, body, event and draft text sealed; named-person hiding) — migration `0087`; writes split to NEX-479 / NEX-480 (D185) | D | done | Codex | 478 |
| NEX-479 | Build: M63 raise and comment writes on the real backend (L2 requests, online grievances, anonymous without trace) — split from NEX-450 (D185) | D | done | Codex | 450 |
| NEX-480 | Build: M63 assign, status and AI suggestion decision writes on the real backend — split from NEX-450 (D185) | D | done | Codex | 479 |
| NEX-451 | Build: DB + read API for M87 sponsors, programmes, applications, means tests (statement and income sealed) — migration `0088`; awards split to NEX-481, writes to NEX-482 (D185) | D | done | Codex → Claude | 480 |
| NEX-481 | Build: DB + read API for M87 awards, renewal checks, disbursements, sponsor reports, AI eligibility matches (reasons sealed) — migration `0089`; split from NEX-451 (D185) | D | done | Gemini → Claude | 451 |
| NEX-482 | Build: M87 writes on the real backend (apply, submit, withdraw, review, decide, AI match decision) — split from NEX-451 (D185) | D | done | Gemini → Claude | 481 |
| NEX-452 | Build: DB + read API for M88 statutory return packs (global), runs, issues — migration `0090`; archive split to NEX-483, writes to NEX-484 (D185) | D | done | Gemini → Claude | 482 |
| NEX-483 | Build: DB + read API for M88 archive records and WORM versions (database-enforced) — migration `0091`; split from NEX-452 (D185) | D | done | Gemini | 452 |
| NEX-484 | Build: M88 writes on the real backend (return run start, validate, submit, outcome; archive legal hold) — split from NEX-452 (D185) | D | done | Claude | 483 |
| NEX-453 | Build: DB + read API for M90 bodies, meetings, resolutions, minutes, AI summaries — migration `0092`; policies split to NEX-485, writes to NEX-486 (D185, D186) | D | done | Claude | 484 |
| NEX-486 | Build: M90 governance writes on the real backend (meetings, resolutions, minutes approval, AI summary decision) — split from NEX-453 (D185); before NEX-485 (D186) | D | done | Claude | 453 |
| NEX-485 | Build: DB + API for M90 policies, versions, acknowledgements: reads, version approval with supersede, acknowledgement L2 — migration `0093`; split from NEX-453 (D185); NEX-487 merged in (D186) | D | done | Claude | 486 |
| NEX-487 | M90 policy writes — merged into NEX-485 (D186) | D | withdrawn | — | — |
| NEX-454 | Build: DB + read API for M71 research projects, grants, budget lines — migration `0094`; outputs split to NEX-488, writes to NEX-489 (D185) | D | done | Claude | 485 |
| NEX-488 | Build: DB + read API for M71 publications and ethics approvals — migration `0095`; split from NEX-454 (D185) | D | done | Claude | 454 |
| NEX-489 | Build: M71 writes on the real backend (projects, grants, ethics submission and decision) — split from NEX-454 (D185) | D | done | Claude | 488 |
| NEX-455 | Build: DB + API for M72 frameworks (global or tenant), criteria, evidence links, self-study reports, and the five writes (evidence link and review, sections, section review, report status) — migration `0096`; NEX-490 merged in (D186) | D | done | Claude | 489 |
| NEX-490 | M72 writes — merged into NEX-455 (D186) | D | withdrawn | — | — |
| NEX-456 | Stage 5 demo seed (part 1): seed plumbing + M47–M51 rows from the fixtures — no file overlap with NEX-475–489 (D185) | D | done | Codex | 439–445, 464–468 |
| NEX-457 | Stage 5 demo seed (part 2): M57–M59, M89, M63 rows | D | done | Claude | 456, 446–450, 469–471, 477 |
| NEX-458 | Stage 5 demo seed (part 3): M87, M88, M90, M71, M72 rows | D | done | Claude | 457, 451–455, 481, 483, 485, 488 |
| NEX-459 | Stage 5 route parity: every Stage 5 mock route served by the real backend (D178 / D185 differences listed) | D | done | Claude | 458 |
| NEX-491 | Stage 5 contract parity (part 1): M47–M51 response models (D189) | D | done | Claude | 459 |
| NEX-492 | Stage 5 contract parity (part 2): M57–M59, M63, M71, M72, M87–M90 response models (D189) | D | done | Claude | 491 |
| NEX-460 | Stage 5 screens on real data: real-mode spec | C | done | Claude | 459, 492 |
| NEX-493 | Seal M49 leave decision notes under `field_health` (V-2, D190); `0097` | D | done | Claude | 460 |
| NEX-494 | Seal M87 aid decision, end, renewal and reversal notes (V-2, D190); `0098` | D | done | Claude | 493 |
| NEX-461 | Stage 5 harden & release: offline, i18n, WCAG 2.2 AA, AI evaluations, security review V-1…V-7, guides | D | done | Claude | 460, 493, 494 |
