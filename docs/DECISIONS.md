# NexusCampus — Decisions log

> New decisions go here, newest last, one short entry each. Rules that stay in force are in
> [`STANDARDS.md`](STANDARDS.md), with their D numbers. The full text of D1–D308 is in git:
> `git show docs-archive-stage7:docs/DECISIONS.md`.

| # | Date | Decision | Why |
|---|---|---|---|
| D308 | 2026-12-23 | **Stage 7 released (Owner, release review):** Stage 7 — enterprise & ecosystem (M73–M82, with the Stage 6 completion of D218) is released on local `main`, with the results and limits in `review/STAGE-7-RELEASE.md` and `review/STAGE-7-SECURITY.md`. The Owner items there stay open and are not decided by this approval: how long bus positions, door events and gate restrictions are kept; the source of the emission factors; the native check of the Hindi and Tamil texts; real hardware; live AI, payment and message providers; Helm on a live cluster. New work needs a new task and the Owner's go-ahead | The Owner approved the release on 2026-12-23 |
| D309 | 2026-12-23 | **Records cleaned up after Stage 7 (Owner: "Yes, clean up").** Lasting rules moved to `docs/STANDARDS.md`. Finished task files and stage boards, stage feedback, the release reports of Stages 1–6 and old notes are removed; this log keeps only current entries. D and NEX numbers never change and are never reused; the next task is NEX-786. Everything removed is in git under the tag `docs-archive-stage7` | The records had grown to 5 MB that nobody needs for new work |
| D310 | 2026-12-24 | **Stages 8, 9 and 10 opened (Owner: "Approve all three").** Stage 8 Real records & papers (NEX-786–820), Stage 9 Connected campus (NEX-821–850), Stage 10 Dashboards & cameras (NEX-851–873), in that order, one stage in build at a time. The modules exist already, so each task adds one module's missing writes from input contract to screen, and the Owner tries the build in the middle of a stage too. Released read shapes stay; new writes are added input shapes (D96). A new right still needs the Owner's OK. Stages 9 and 10 are checked again when they open | A school cannot run on demo data: learners, families, staff, invoices, exams and report cards had no way to be created. Bus, gate and camera work needs those real records first |
| D311 | 2026-12-24 | **Owner decisions for Stages 9 and 10.** (1) A student may lead bus attendance on their own bus; the list counts only after staff on that bus confirm it. (2) Drivers, cleaners and teachers may take attendance on their bus. (3) A phone of the driver or other staff on the bus may send its position while the trip is running, next to a fitted tracker or a GPS company's feed; this widens D303 (7) when it is built. (4) An attendance reader may link a scan to a named person, with one in-charge person who can hand over or be replaced; ordinary door events still never say who (D257). (5) The admin decides who may watch classroom cameras and when; never parents, learners or support staff such as drivers and cleaners. (6) Trips (M66) are for every institution type | Answers of the Owner on 2026-12-24 while the ideas file was prepared |
| D312 | 2026-12-24 | **An invited account becomes active at its first sign-in with a verified email (NEX-786).** It is matched inside its own institution as before, by the pinned Keycloak subject or the verified email, and the change is audited as `m02.user.activated`. An unverified email, and a suspended or locked account, are still refused | Nothing ever made an invited account active, so nobody who was invited could sign in, not even the first administrator of a new installation. Demo accounts are already active, which hid it |
| D313 | 2026-12-24 | **Full checks once per 5 to 10 tasks (Owner).** Per task: format, lint, types and the tests of the touched modules, front and back. The full `review:check` and `backend-check` run on `main` after each batch and before anything is pushed or released. A red full check blocks the next batch. Changes the per-task part of D194 | Owner on 2026-12-24: the full checks take a lot of time |
| D314 | 2026-12-24 | **Nobody can give, take or define more than they hold (NEX-874).** A role is given only at a place the caller manages and only with rights the caller holds there; an account or a custom role changes only when the caller manages every place where it is used; single sign-on settings need the right at every institution of the tenant. Refusals are `403` | A campus administrator could become Owner of the whole institution. The same rule already holds for API clients (D270) |
| D315 | 2026-12-24 | **Open-source map (Owner).** The bus stop map (NEX-875) and the live bus map (NEX-847) use MapLibre with OpenStreetMap data, served from the installation itself, never from an outside map service. The map shows the OpenStreetMap credit. A paid map provider is not planned | The Owner chose open source over a paid provider. No fee per use, and bus and stop locations stay on the installation; the cost is that we host and update the map data |
| D316 | 2026-12-24 | **A severe allergy blocks a canteen sale for everyone (NEX-788).** Severe, anaphylaxis and any severity the system does not know: no override. Mild and moderate: only after the nurse or a guardian agreed, written as the sealed reason. Without a connection a learner can buy only items that list no allergens, because only the server knows the allergies | Until now a cashier could type any reason and sell to a learner with anaphylaxis, and an offline sale was not checked at all. An approval by the nurse in the app itself waits for exception requests, which Stage 8 leaves out |
| D317 | 2026-12-24 | **A new institution starts in setup, and going live is one way (NEX-792).** Until an administrator switches it live, no notification, notice, message or invoice of it reaches a guardian or learner; urgent ones are held too, and held messages are not sent later. Institutions from before are live. There is no way back to setup in the app | Test data must never reach a family, so the safe state is the default. A way back would hide from families what they already see |
| D318 | 2026-12-24 | **A guardian link gives access only from its first to its last day, and a court restriction only ends with a recorded lift (NEX-794).** One view answers who is a current guardian; every module reads it. An ended link is not reopened; staff add a new one. Lifting needs the restricted family right and the legal proof, and leaves a record that cannot be changed. Nobody links themselves to a learner. The same phone number or email never links anyone by itself | Several modules read guardian links without their dates, so ending one would not have stopped access. A restriction that an edit can remove protects nobody |
| D319 | 2026-12-25 | Results of a subject: weighted mean of percentages; drafts do not count; absent counts as 0; an unmarked paper is left out and marks the result incomplete; work due before the learner joined the class is left out (NEX-810). | One rule for the gradebook, class sheets and report cards. |
| D320 | 2026-12-25 | Class result sheets show the result of each subject; no total over subjects and no rank (NEX-811). | A total over subjects or a rank says little and can hurt. |
| D321 | 2026-12-25 | An exam is final (scheduled) only when every paper has active rooms and a seat for each learner, and no room or learner is needed twice, approved extra time included; one paper at a time uses a room; screens never say who has extra time (NEX-812). | A clash found on the exam day cannot be repaired. |
| D322 | 2026-12-25 | **Report cards are made from closed marks (NEX-813).** All counting assessments of the term (or year) must be moderated or published, and a learner with an unmarked paper waits: no half card. A changed result never changes a published card: a new draft is made, and publishing it marks the old one superseded. A changed approved card goes back to draft. | A family must be able to rely on the paper it holds, and staff must see what changed before it is replaced. |
| D323 | 2026-12-25 | **A certificate keeps the facts of its issue day (NEX-814).** Names, class, dates and amounts are stored encrypted with the document, and a reprint shows exactly those. A mistake is corrected by revoking it and issuing a new one. | The paper and the record must never disagree. |
| D324 | 2026-12-25 | **A year-end run is confirmed or undone only when nothing changed in between (NEX-815).** Learners who changed since the dry run block the confirmation until it is updated; later changes block the roll-back. | Skipping or overwriting learners without a word would lose records. |
| D325 | 2026-12-25 | **Unpaid fees always stay on the learner's account at year-end (NEX-816).** The start dialog says so; `carryForwardFees` stays in the API and is sent as `true`. | Invoices belong to the learner, not to a year; the old choice changed nothing. |
| D326 | 2026-12-25 | **An institution signs off its imports, training, first roll call and first billing (NEX-817).** Control gets, per tenant, counts and the last day of each step: never a name, a file or who signed. A server reports only for the customer Control has on record for it. | POLICY P15: source records stay on campus. |
| D327 | 2026-12-25 | **An empty installation can start a real institution (NEX-818).** Every release ships its plans. The modules a year needs, from admissions to year-end, are always on for each institution; other modules of the plan start off, except the profile's. Starter: everyday modules only; Standard: teaching and campus services too; Enterprise: all. A self-hosted site creates its institution with `nexus-first-institution`. Inviting a person now sends the e-mail to choose a password. | The first-year test showed that only demo data had plans and school modules. What each plan contains is a commercial choice the Owner can change in `provisioning/plans.py`. |
| D328 | 2026-12-25 | **Marks, exam and report lists show staff only the places of their own right (NEX-820).** M20–M23 lists follow group, institution, campus or class; a record elsewhere answers `404`. A new staff list of personal records uses `m15/places.py`. | A campus teacher could list the marks and report cards of another campus. M12, M13, M14, M17 and M18 followed in D329. |
| D329 | 2026-12-25 | **Admissions, learners, families, attendance, fees and people follow the place of the right (NEX-880, Owner).** As D328. Health flags, court notes, attendance notes and hidden details of minors follow the place of their own right. Colleagues stay visible to all staff with `m02.user.read`. A payment for learners at two places shows only to staff of both. | A campus teacher could list the learners and families of another campus. |
| D330 | 2026-12-25 | **Health, safeguarding, inclusion and early warning follow the place of the right (NEX-881, Owner).** As D328. A clinic visit or health incident shows at its campus and at the places of the learner. A behaviour incident of several learners names only those in reach. Staff keep the points they gave, the plans of their support team and the learners of their courses. A teacher whose role is for one class takes the roll of that class. | Staff at one campus could list the most private records of another campus. |
| D331 | 2026-12-25 | **Stage 8 released (Owner, release review):** Stage 8 — Real records & papers is released on local `main`, with the results and limits in `review/STAGE-8-RELEASE.md` and `review/STAGE-8-SECURITY.md`. The Owner items there stay open and are not decided by this approval: the staff lists of the other modules from Stages 4 to 7 by place; an invitation through a real mail server; the content of the plans; the native check of the Hindi and Tamil texts; the items left from Stage 7. | The Owner approved the release on 2026-12-25 |
| D332 | 2026-12-25 | Open Stage 9 with Codex planning, building, self-reviewing and merging locally. Proceed with the three listed duties, keeping rights sensitive and separate from duty assignments. Check both stacks on main every five tasks and at stage close. | Owner requested autonomous Stage 9 work and waived the five-hour reserve this session. |

## Requests
_(implementers note new dependencies or decision requests here; the planner moves them into the table)_

## Older numbers that code or guides still quote
These describe how something was built or who built it. The working rules among them are kept in `AGENTS.md`.

| # | About |
|---|---|
| D4 | Both agents may plan, review and build |
| D32 | Max 3 commits per task |
| D49 | Owner-away mode |
| D54 | Owner decisions |
| D55 | Stage 2 build starts before the freeze |
| D57 | Roles swapped (Owner) |
| D67 | Codex joins as a third agent (Owner) |
| D68 | Lead and backup lead; Gemini builds only (Owner) |
| D71 | Stage 3 opened (core institution operations: M08, M09, M12–M28, M86) |
| D76 | Stage 3 M86 rollover screen is read-only |
| D83 | Claude finishes Stage 3 alone while Codex and Gemini are at their weekly limits (Owner, 22:3x) |
| D86 | Stage 3 released (Owner, release review) |
| D102 | M37 / M38 build split (planner) |
| D112 | Write screens split one module per task (planner) |
| D118 | Builders check their own work; lighter models (Owner) |
| D131 | NEX-334 split (planner) |
| D139 | Stage 4 released (Owner, release review) |
| D143 | Weekly reserve for every agent (Owner) |
| D144 | Codex and Gemini are equal builders, in turns (Owner) |
| D146 | NEX-361 split (planner) |
| D153 | NEX-407 split (planner) |
| D167 | Local builds removed (Owner) |
| D168 | Bigger tasks, fewer Claude reviews (Owner) |
| D171 | Claude's weekly reserve is for the last two days (Owner) |
| D172 | Codex builds and self-reviews; Claude only plans (Owner) |
| D188 | Claude owns the rest of Stage 5: plans, builds, self-reviews and merges (Owner) |
| D191 | Stage 5 released (Owner, release review) |
| D215 | Stage 6 released (Owner, release review) |
| D231 | NEX-667 split (planner, D168 / D195 one module per task) |
| D237 | Claude plans, builds, self-reviews and merges; no Codex or Gemini work; the tick is stopped (Owner; in force, `AGENTS.md` §2) |

Only in git (agent roles, quotas, schedules, task splits, replaced choices): D6, D26, D27, D33, D34, D36, D65, D69, D72, D73, D74, D82, D88, D89, D90, D91, D92, D97, D101, D115, D116, D117, D119, D123, D124, D130, D141, D142, D145, D147, D148, D149, D150, D151, D152, D161, D169, D170, D186, D187, D193, D195, D198, D200, D201, D206, D207, D210, D217, D219, D220, D221, D222, D223, D224, D226, D232, D235, D249, D283.
