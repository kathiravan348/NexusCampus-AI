# Stage 4 — Teaching & learning · task board

> Read at the start of every session. Update status + owner BEFORE starting work.
> Statuses: draft · planned · in-progress · ready-for-review · in-review · changes-requested · done · withdrawn
> A task becomes `planned` only when the planner has written its file (in this folder) from `docs/templates/TASK.md`.
> Lanes: **A** UI/theme/text · **B** contracts/mocks · **C** screens · **D** backend / deploy.
> `draft` rows have no task file yet; the planner writes them 2 ahead (`AGENTS.md` §3.5).

**Step:** released 2026-12-06 (D139; frozen D96; design D87; `docs/PLAN.md` → Stage 4) · **Modules:** M29–M46, M91 ·
**Module list and order:** approved by the Owner 2026-11-26 (D88).

| ID | Title | Lane | Status | Owner | Depends on |
|---|---|---|---|---|---|
| NEX-210 | Contracts (M29): outcome frameworks, outcomes, CO–PO mapping, syllabus units, lesson plans, coverage | B | done | Claude | 146 |
| NEX-211 | Contracts (M30): course spaces, modules, items, progress, discussions | B | done | Claude | 146 |
| NEX-212 | Contracts (M31): content items, assets, lesson blocks, packages, accessibility checks, attempts | B | done | Claude | 146 |
| NEX-213 | Contracts (M32): assignments, submissions, feedback, AI marking suggestions, peer reviews, originality signals | B | done | Claude | 152, 211 |
| NEX-247 | Contracts (M33): question banks, items, online tests, attempts, responses, item statistics — split from NEX-213 | B | done | Claude | 210, 212 |
| NEX-214 | Contracts (M35): mastery, learning paths, tutor settings, tutor sessions and messages (AI-labelled, sources, consent) | B | done | Claude | 210, 211 |
| NEX-248 | Contracts (M46): engagement signals, risk scores with factors, interventions (human action) — split from NEX-214 | B | done | Claude | 213, 214, 247 |
| NEX-215 | Contracts (M34): proctoring settings, sessions, recordings, flags for human review (no emotion or biometric data) | B | done | Claude | 247 |
| NEX-249 | Contracts (M36): live sessions, joins, recordings, AI summaries and chapters — split from NEX-215 | B | done | Claude | 211 |
| NEX-216 | Contracts (M37): daily diary, observations, milestones, pickup checks, ratios, AI day summaries | B | done | Claude | 210, 214 |
| NEX-250 | Contracts (M38): support plans (IEP / ILP), goals, accommodations, interventions, progress (AI goal drafts need approval) — split from NEX-216 | B | done | Claude | 210 |
| NEX-251 | Contracts (M91): media items with consent state, portfolios, entries, portable exports — split from NEX-216 | B | done | Claude | 210, 216 |
| NEX-217 | Contracts (M39): catalogue records, copies, loans, holds, fines, AI recommendations (private reading history) | B | done | Claude | 151 |
| NEX-252 | Contracts (M44): surveys, questions, anonymity, responses, results, AI theme summaries — split from NEX-217 | B | done | Claude | 211 |
| NEX-253 | Contracts (M45): credential templates, issued credentials (Open Badges 3, W3C VC), verification, revocation — split from NEX-217 | B | done | Claude | 210 |
| NEX-218 | Contracts (M40): test series, ranks and percentiles, doubts and answers, weak-topic plans, parent reports | B | done | Claude | 214, 247 |
| NEX-254 | Contracts (M41): catalogue courses, session packs, purchases, sessions, bookings, level exams, practice feedback — split from NEX-218 | B | done | Claude | 146, 151 |
| NEX-219 | Contracts (M42): credit requirements, elective registration, degree audit, thesis supervision, AI path advice | B | done | Claude | 146 |
| NEX-255 | Contracts (M43): store products, bundles, coupons, orders, subscriptions, affiliates — split from NEX-219 | B | done | Claude | 211, 254 |
| NEX-256 | Contracts (M33): negative marking — item penalties, signed response and attempt scores (NEX-218 review follow-up) | B | done | Claude | 247, 218 |
| NEX-259 | Stage 4 access (mock only, D87): permission codes, system-role grants, module entitlements, en / hi / ta texts | B | done | Codex | 210–219, 247–256 |
| NEX-220 | Fixtures: M29, M30, M31 — outcomes, syllabus, lesson plans, course spaces, content for the 5 demo tenants and the Group | B | done | Gemini | 210–212, 259 |
| NEX-221 | Fixtures: M32, M33, M35, M46 — assignments, question banks and tests, mastery and tutor, early warning | B | done | Gemini | 213, 214, 247, 248, 256, 220 |
| NEX-257 | Fixtures: M34, M36 — proctoring, live classes, `live_session` course items | B | done | Gemini | 215, 249, 221 |
| NEX-260 | Fixtures: M37, M38, M91 — early years, inclusion, media and portfolios — split from NEX-257 | B | done | Codex | 216, 250, 251, 220 |
| NEX-258 | Fixtures: M39, M40, M41 — library, test prep, session courses | B | done | Codex | 217, 218, 254, 257 |
| NEX-263 | Fixtures: M42, M43 — higher-ed, store — split from NEX-258 | B | done | Gemini | 219, 255, 258 |
| NEX-265 | Fixtures: M44, M45 — surveys, credentials (also the NEX-260 deferred `assignment_submission` and `credential` portfolio entries) — split from NEX-263 | B | done | Gemini | 252, 253, 263 |
| NEX-222 | MSW handlers + services: M29, M30, M31; merge Stage 4 access into the mock database | B | done | Codex | 220, 259 |
| NEX-223 | MSW handlers + services: M32, M33 read (anonymous peer reviewers hidden from authors, NEX-213; learners never get `QuestionItem`; D91) | B | done | Codex | 221, 222 |
| NEX-262 | MSW handlers + services: M34, M35 — proctoring, mastery, paths and tutor (read) — split from NEX-223 | B | done | Gemini | 257, 223 |
| NEX-224 | MSW handlers + services: M36, M46 — live classes and early warning (read; risk scores never to families, A-3) | B | done | Gemini | 257, 221, 262 |
| NEX-264 | MSW handlers + services: M37, M38, M91 (adds the NEX-260 exports to `fixtures/index.ts`; merges `MEDIA_SHARING_CONSENTS` into consents) — split from NEX-224 | B | done | Gemini | 260, 224 |
| NEX-266 | MSW handlers + services: M39, M40, M41 — library (reading-history privacy, G-6), test prep, session courses (read) — split from NEX-225 | B | done | Gemini | 258, 264 |
| NEX-267 | MSW handlers + services: M42, M43 — higher-ed academics, academy store (read; affiliates manager-only) — split from NEX-225 | B | done | Codex | 263, 266 |
| NEX-225 | MSW handlers + services: M44, M45 — surveys (anonymity, suppression, faculty results A-4) and credentials (read + public verification) | B | done | Codex | 265, 267, 224 |
| NEX-226 | M29 Curriculum & lesson planning: outcomes, syllabus and coverage, draft lesson plans (offline L2 writes) | C | done | Gemini | 222 |
| NEX-261 | M29 lesson-plan workflow: submit, approve / return, delivered, coverage updates — split from NEX-226 | C | done | Codex | 226 |
| NEX-227 | M30 LMS classrooms & courses (read + discussion replies, offline L2) | C | done | Gemini | 222, 226, 261 |
| NEX-228 | M31 Content studio: library, item view, accessibility check, publish (offline L2) | C | done | Gemini | 222, 227 |
| NEX-268 | M31 lesson block editor: create / edit drafts, blocks, alt text and captions (AI drafts labelled) — split from NEX-228 | C | done | Codex | 228 |
| NEX-229 | M32 Homework & assignments (offline L2 submit) | C | done | Codex | 223, 228 |
| NEX-230 | M33 Online tests screens (read): list, test view, attempts, item statistics | C | done | Gemini | 223, 229 |
| NEX-269 | M33 test taking data: contracts, mocks, hooks (start, deliver, answer, submit; offline L2) — split from NEX-230 | B | done | Codex | 223 |
| NEX-270 | M33 learner test-taking screen + API guide for the NEX-269 endpoints | C | done | Codex | 230, 269 |
| NEX-271 | M34 proctoring data: staff flag review and identity decision (contracts, mocks, hooks) — split from NEX-231 | B | done | Codex | 223 |
| NEX-272 | M35 tutor settings write: staff configure a space's AI tutor (contracts, mocks, hook) — split from NEX-232 | B | done | Codex | 262 |
| NEX-273 | M36 live class data: schedule a session, publish its AI summary (contracts, mocks, hooks) — split from NEX-233 | B | done | Codex | 223 |
| NEX-274 | M37 diary capture data: record a day entry offline (contracts, mocks, hook) — split from NEX-234 | B | done | Codex | 264 |
| NEX-275 | M38 support records data: log a support session and goal progress (contracts, mocks, hooks) — split from NEX-235 | B | done | Codex | 264 |
| NEX-276 | M91 guardian media opt-out data: allow / opt out of media sharing (contracts, mocks, hook) — split from NEX-236 | B | done | Gemini | 264 |
| NEX-277 | M46 early-warning data: review a risk score, record an intervention (contracts, mocks, hooks) — split from NEX-237 | B | done | Codex | 224 |
| NEX-278 | M91 guardian media-consent read: a guardian reads their own child's answer (mock) — split from NEX-236 | B | done | Claude | 276 |
| NEX-279 | M37 / M38 mock dates follow the institution's time zone, not UTC (NEX-234 / NEX-235 review follow-up) | B | done | Claude | 234, 235 |
| NEX-231 | M34 Proctoring review screens: sessions, flags for human review, identity decision | C | done | Codex | 271, 230, 270 |
| NEX-232 | M35 AI tutor & learning paths screens: mastery, paths, tutor settings, session transcripts | C | done | Codex | 231, 272 |
| NEX-233 | M36 Live classes screens: sessions, schedule, joins, recordings, AI summary publish | C | done | Codex | 224, 232, 273 |
| NEX-234 | M37 early years diary screens: a child's day, record an entry offline (L2, mobile first) | C | done | Claude | 224, 233, 274 |
| NEX-235 | M38 inclusion screens: support plans, goals, accommodations, record a session and goal progress | C | done | Claude | 224, 234, 275 |
| NEX-236 | M91 Media, portfolios & learning evidence (portfolios, media library, guardian media opt-out) | C | done | Claude | 224, 235, 276, 278 |
| NEX-237 | M46 Learning analytics & early warning (reasons shown, human review, interventions) | C | done | Claude | 224, 236, 277 |
| NEX-238 | M39 Library: catalogue, copies, my library, circulation desk (read, D94) | C | done | Claude | 225, 237 |
| NEX-239 | M40 Coaching & test prep: series, ranks, doubts, weak-topic plans, parent reports (read, D94) | C | done | Claude | 225, 238 |
| NEX-240 | M41 Courses, sessions & packages: courses, packs, sessions, bookings, learner packs (read, D94) | C | done | Claude | 225, 239 |
| NEX-241 | M42 Higher-ed academics: requirements, elective registration, degree audits, theses, AI path advice (read, D94) | C | done | Claude | 225, 240 |
| NEX-242 | M43 Online academy store: products, coupons, orders, subscriptions, affiliates (read, D94) | C | done | Claude | 225, 241 |
| NEX-243 | M44 Surveys & feedback: surveys, suppressed results, AI theme summaries (staff read, D95) | C | done | Claude | 225, 242 |
| NEX-244 | M45 Credentials & badges: templates, issued, own and children's credentials, code check (read, D95) | C | done | Claude | 225, 243 |
| NEX-245 | Stage 4 review build: walkthrough per persona × institution type, Playwright smoke | C | done | Claude | 226–244 |
| NEX-246 | Stage 4 freeze (planner + Owner); build tasks planned at the freeze | — | done | Claude | 245 |
| NEX-280 | Build: Stage 4 access goes real + DB + API for M29 curriculum and lesson planning | D | done | Claude | 246 |
| NEX-281 | Build: DB + API for M30 course spaces, modules, items, progress, discussions | D | done | Claude | 280 |
| NEX-282 | Build: DB + API for M31 content items, assets, lesson blocks, accessibility checks, publish | D | done | Claude | 281 |
| NEX-283 | Build: DB + API for M32 assignments, submissions, feedback, AI marking suggestions, peer reviews | D | done | Claude | 282 |
| NEX-284 | Build: DB + API for M33 question banks, online tests, attempts, responses, item statistics (reads; D98) | D | done | Claude | 283 |
| NEX-304 | Build: M33 learner scores hidden until results are released — mock + real reads (D100) | D | done | Gemini | 284 |
| NEX-303 | Build: API for M33 learner attempts — start, delivery, answers, submit with auto-scoring and negative marking, offline replay (D98) | D | done | Claude | 284, 304 |
| NEX-285 | Build: DB + API for M34 proctoring settings, sessions, recordings, flags and identity decisions (no biometric data) | D | done | Claude | 284, 303 |
| NEX-286 | Build: DB + API for M35 mastery, learning paths, tutor settings and transcripts (reads + settings write; consent A-3) | D | done | Claude | 281, 285 |
| NEX-287 | Build: DB + API for M36 live classes, joins, recordings and AI summaries (demo provider) | D | done | Claude | 281, 286 |
| NEX-288 | Build: DB + API for M37 early years diary, observations, milestones, pickup checks, ratios, day summaries (D102) | D | done | Claude | 280, 287 |
| NEX-305 | Build: DB + API for M38 inclusion support plans, goals, accommodations, sessions and goal progress — split from NEX-288 (D102) | D | done | Claude | 280, 288 |
| NEX-306 | Fix: M29 delivery date follows the institution's date; date tests freeze the clock (D103) | D | done | Claude | 280, 279 |
| NEX-289 | Build: DB + API for M91 media, consent and portfolios (metadata; files in NEX-307, D105) | D | done | Claude | 288, 305, 290 |
| NEX-307 | Build: object storage foundation — SeaweedFS dev service, boto3 store, signed upload / fetch links (D126) | D | done | Codex | 289 |
| NEX-327 | Build: M91 media upload (two steps) and signed file fetch; migration `0061_media_files` (D126) | D | done | Codex | 307 |
| NEX-328 | Build: M31 content asset upload (two steps) and signed file fetch; migration `0062_content_asset_files` (D126, D127) | D | done | Codex | 327 |
| NEX-329 | M91 media upload contracts, mocks, services and browser photo-metadata stripping (frozen-contract change, D126, D127) | B | done | Gemini | 327 |
| NEX-330 | Build: M91 portfolio export files — ZIP of cleared entries, signed fetch; migration `0063`; PDF stays `queued` (D105, D127, D129) | D | done | Codex | 328 |
| NEX-331 | M31 content asset upload contracts, mocks and services (D127, D129) | B | done | Gemini | 328, 329 |
| NEX-332 | M91 media upload and file-open screens, en/hi/ta keys (D127, D129, D130) | B | done | Codex | 329 |
| NEX-333 | M91 portfolio export request and file-link contracts, mocks and services (D127, D129, D130) | B | done | Gemini | 330, 329 |
| NEX-334 | M31 content asset upload and file-open screens, en/hi/ta keys (D127, D130, D131) | C | done | Codex | 331, 332 |
| NEX-335 | M91 portfolio export request and download screens, en/hi/ta keys (D127, D129, D131) | C | done | Gemini | 332, 333, 334 |
| NEX-290 | Build: DB + API for M46 engagement signals, risk scores and interventions (never to families; D104) | D | done | Claude | 283, 284, 305 |
| NEX-291 | M39 circulation data: issue, return, renew loans, place and cancel holds (contracts, mocks, hooks; D94, D106) | B | done | Claude | 246 |
| NEX-308 | M40 doubts and plan sharing data: answer, verify, close doubts; share weak-topic plans (contracts, mocks, hooks; staff only, D106, D107) | B | done | Claude | 291 |
| NEX-309 | M41 bookings and purchases data: record pack purchases, book (offline) and cancel sessions (contracts, mocks, hooks; staff only, D106, D108) | B | done | Claude | 308 |
| NEX-292 | M42 registration decisions data: confirm, waitlist, reject electives; review AI path advice (contracts, mocks, hooks; staff only, D95, D109) | B | done | Claude | 309 |
| NEX-310 | M43 store writes data: publish and archive products and bundles, switch coupons, refund orders (contracts, mocks, hooks; staff only, demo provider, D95, D109, D110) — split from NEX-292 | B | done | Claude | 292 |
| NEX-311 | M44 answering surveys data: learners, families and staff answer (anonymity kept, offline L2; contracts, mocks, hooks; D95, D109, D111) — split from NEX-292 | B | done | Claude | 310 |
| NEX-312 | M45 credential writes data: issue, revoke, share credentials (contracts, mocks, hooks; D95, D109, D111) — split from NEX-292 | B | done | Claude | 311 |
| NEX-293 | Screens: M39 circulation desk writes — issue, return, renew, holds (D94, D112) | C | done | Claude | 291, 312 |
| NEX-313 | Screens: M40 doubts and plan sharing writes (D112) — split from NEX-293 | C | done | Claude | 308, 293 |
| NEX-314 | Screens: M41 purchases and bookings writes, offline booking (D112) — split from NEX-293 | C | done | Claude | 309, 313 |
| NEX-318 | i18n bundle: load languages on demand, keep descriptions out of the entry chunk (D113) | C | done | Codex | — |
| NEX-294 | Screens: M42 registrar decisions and path-advice review (D95, D112) | C | done | Claude | 292, 314 |
| NEX-315 | Screens: M43 store publish, archive, coupons, refunds (D112) — split from NEX-294 | C | done | Claude | 310, 294 |
| NEX-316 | Screens: M44 survey view and answering for learners, families and staff, offline (D112, D114) — split from NEX-294 | C | done | Claude | 311, 315 |
| NEX-317 | Screens: M45 issue, revoke, learner share / hide (D112) — split from NEX-294 | C | done | Gemini | 312, 316 |
| NEX-295 | Build: DB + API for M39 library: catalogue, copies, loans, holds, fines, suggestions (D116) | D | done | Codex | 291, 289, 280 |
| NEX-319 | Build: DB + API for M40 test prep: series, ranks, doubts, answers, weak-topic plans — split from NEX-295 (D116) | D | done | Codex | 295, 308 |
| NEX-296 | Build: DB + API for M41 session courses: catalogue, packs, purchases, sessions, bookings (D117) | D | done | Codex | 319, 309 |
| NEX-320 | Build: DB + API for M43 store, demo payment provider (D87 rule 1) — split from NEX-296 (D117) | D | done | Codex | 296, 310 |
| NEX-297 | Build: DB + API for M42 higher-ed: requirements, windows, electives, audits, theses, path advice (D119) | D | done | Codex | 320, 292 |
| NEX-321 | Build: DB + API for M44 surveys: surveys, questions, anonymous responses (offline answering) — split from NEX-297 (D119, D120) | D | done | Codex | 297, 311 |
| NEX-322 | Build: DB + API for M45 credentials: templates, issued credentials, hidden set, public check (reads) — split from NEX-297 (D119, D121) | D | done | Codex | 321, 312 |
| NEX-323 | Build: API for M45 credential writes: issue (OpenBao signing), revoke, share — split from NEX-322 (D121) | D | done | Codex | 322 |
| NEX-298 | Stage 4 demo seed (part 1): seed plumbing + M29–M33 rows from the fixtures (D122) | D | done | Codex | 280–284, 303, 323 |
| NEX-324 | Stage 4 demo seed (part 2): M34–M38, M46, M91 rows — split from NEX-298 (D122) | D | done | Codex | 298, 285–290, 305 |
| NEX-325 | Stage 4 demo seed (part 3): M39–M45 rows — split from NEX-298 (D122) | D | done | Codex | 324, 295–297, 319–323 |
| NEX-299 | Stage 4 contract parity (part 1): M29–M38, M46, M91 (D123) | D | done | Gemini | 298, 324 |
| NEX-326 | Stage 4 contract parity (part 2): M39–M45 — split from NEX-299 (D123) | D | done | Gemini | 299, 325 |
| NEX-300 | Stage 4 screens on real data (part 1): M29–M36 route parity and real-mode spec (D125) | C | done | Codex | 299 |
| NEX-301 | Stage 4 screens on real data (part 2): M37–M46, M91 route parity and real-mode spec (D125) | C | done | Codex | 299, 326, 300, 293, 294, 313–317 |
| NEX-336 | Build: seal M38 inclusion free text (`field_health`) + `nexus-seed --clear`; migration `0064` (D132, V-2) | D | done | Codex | 305, 324 |
| NEX-341 | Build: seal stored replay responses, purge expired idempotency keys; migration `0065` (D133, V-2) | D | done | Gemini | 336 |
| NEX-342 | Build: provision the `field_health` key at tenant creation and on the first M38 note write (D134, V-2) | D | done | Gemini | 341 |
| NEX-337 | Build: seal M37 early-years free text; migration `0066` (D132, V-2) | D | done | Gemini | 336, 341 |
| NEX-338 | Build: seal M35 tutor messages and M34 proctoring flag text; migration `0067` (D132, V-2) | D | done | Gemini | 337 |
| NEX-339 | Build: seal M30 discussion posts, M32 submission text, feedback and peer comments; migration `0068` (D132, V-2) | D | done | Gemini | 338 |
| NEX-340 | Build: seal M36 live summaries and M44 survey text answers; migration `0069` (D132, V-2) | D | done | Gemini | 339 |
| NEX-343 | Demo data: open surveys for learners, guardians and staff, a Harmony session to book, current into mid-2027 (D135) | B | done | Claude | — |
| NEX-344 | Build: self-hosted file storage — SeaweedFS in `deploy/compose`, signed links on the install's own address (D137) | D | done | Codex | — |
| NEX-345 | Build: seal M33 written answers, M40 doubts and report comments, M41 practice feedback; migration `0070` (D136, V-2) | D | done | Codex | — |
| NEX-346 | Build: seal M46 early-warning notes, M91 captions and reflections; migration `0071` (D136, V-2) | D | done | Gemini | 345 |
| NEX-347 | Demo seed: M41 level exams, practice recordings and practice feedback; current M46 risk scores (D136, D138) | D | done | Gemini | 345, 346 |
| NEX-348 | Build: Helm chart object-storage settings for an external S3-compatible store (D137) | D | done | Gemini | 344 |
| NEX-302 | Stage 4 harden & release: offline, i18n, WCAG 2.2 AA, AI evaluations, security review V-1…V-7, guides | D | done | Claude | 301, 335, 340, 341, 342, 343, 344–348 |
