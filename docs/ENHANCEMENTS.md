# Enhancement ideas by module

> Started 2026-12-23. An idea bank: priorities are recommendations. Only ideas named on the board of Stage 8, 9 or 10 are approved for delivery (D310).
> See the [module catalogue](MODULES.md), [policy and override model](POLICY-AND-OVERRIDES.md), [standards](STANDARDS.md), [user guide](guides/USER-GUIDE.md) and [API guide](guides/API.md).

## Start here: the shortlist

The rest of this file is an idea bank. These are the items to look at first, in the recommended order. Later steps need the real records from earlier ones.

| Step | What a school gets | Main ideas |
|---|---|---|
| 1. Real records | Staff who can sign in and work, learners, families, classes, and import from Excel or older software | M02-003, M02-005, M47-001, M13-001, M14-001, M15-001, M09-001 |
| 2. Daily work and papers | Attendance, fees and marks, with attendance cards, marksheets, report cards, receipts and an **Export** action | M17-001, M17-003, M18-001, M20-001, M22-001, M74-001 |
| 3. Bus, gate and journeys | Bus attendance by crew, teacher or student leader, long trips, gate attendance, then the live bus map | M52-001, M52-011, M52-012, M66-004 to M66-009, M60-002, M80-001, M80-002, M80-006, M52-002 |
| 4. Dashboards | A home page for each role, trends and "needs attention" lists | M28-001, M74-002 |
| 5. Cameras | Camera list, recorder health and controlled viewing | CAM-001 to CAM-003 |

**Safety first:** M54-003 (allergy block at the canteen till) must be in place before any school uses the till.

**Decided by the Owner on 2026-12-24:** classroom camera viewing, a driver's phone as a tracker, and attendance readers that name a person. See [Decisions](#decisions-kept-outside-routine-configuration).

## First acceptance test

**Can a new institution complete its first academic year from an empty installation?** Start with a provisioned tenant and its first authorised administrator. Use no demo records, direct database edits or developer intervention. Run the applicable steps for each institution profile, with optional modules disabled first, then enabled.

1. Create a campus, first academic year and calendar. Set up staff with a sign-in and a staff profile, permissions, programmes, subjects, classes and teaching assignments.
2. Admit a walk-in learner and import a second learner. Verify family links, enrolments and pickups. Retry an interrupted import without duplicating people or opening balances.
3. Publish the timetable, create a roll call, mark it offline and reconcile it. Issue an invoice, receive a payment and correct a mistake without altering a posted entry.
4. Conduct an assessment or examination, publish results, correct a mark and issue a replacement document. Verify what the learner and each guardian can see.
5. Rehearse the next year, resolve conflicts, confirm and verify balances and enrolments. Exercise rollback in a test installation. Check the audit trail, reports and pending work.

Record the first blocked step, affected role, missing operation and recovery path. Repeat for shared SaaS, dedicated SaaS and self-hosted installations, including a disconnected site where supported. Essential operations must work without AI or a configured outside provider.

## Find an enhancement

| Area | Modules |
|---|---|
| [1. Platform foundation](#1-platform-foundation) | M01–M11, M83 |
| [2. Nexus Control and delivery](#2-nexus-control-and-delivery) | P01–P18, M84 |
| [3. Core institution operations](#3-core-institution-operations) | M12–M28, M86 |
| [4. Teaching and learning](#4-teaching-and-learning) | M29–M46, M91 |
| [5. People, finance and operations](#5-people-finance-and-operations) | M47–M51, M57–M59, M63, M71–M72, M87–M90 |
| [6. Campus life and services](#6-campus-life-and-services) | M52–M56, M60–M62, M64–M70, M85 |
| [7. Enterprise and ecosystem](#7-enterprise-and-ecosystem) | M73–M82 |
| [Cross-cutting](#cross-cutting--across-modules) | Shared operations, policy, recovery, accessibility and governance |
| [Proposed module — Cameras](#proposed-module--cameras) | Cameras, approved as M92 (D346) |
| [Proposed module — Campus displays & bells](#proposed-module--campus-displays--bells) | Digital signage and bells, no ID assigned |
| [Proposed Control page — Module catalogue and details](#proposed-control-page--module-catalogue-and-details) | Versions, customer matrix, upgrades and special requests |

**Quick links** · [Imports](#m09--import--migration-toolkit) · [Attendance](#m17--attendance) · [Fees](#m18--fees--payments) · [Buses](#m52--transport) · [Gate](#m60--visitor--gate) · [Alumni](#m70--alumni--fundraising) · [Devices](#m80--smart-campus--iot)

[Version rules](#version-and-compatibility-rules) · [Disconnected installations](#self-hosted-and-disconnected-installations) · [Request lifecycle](#customer-request-lifecycle) · [Decisions](#decisions-kept-outside-routine-configuration) · [Exception workflow](POLICY-AND-OVERRIDES.md#3-exception-workflow)

### How to read the register

| Suggested priority | Main goal |
|---|---|
| P0 · Essential | Complete the first-year test with real records, sign-in, imports, admissions, classes, attendance, fees, examinations, rollover and the main exports. Close known safety gaps. |
| P1 · Operational | Make everyday work reliable with approvals, corrections, printing, search, recovery and reconciliation. Connect buses, gates and journeys. |
| P2 · Enterprise | Manage groups, extensions, customer requests and upgrades. Add local camera viewing. |
| P3 · Expansion | Evaluate advanced integrations, specialised automation, additional mobile platforms and optional device capabilities. Includes parked ideas. |

**Record format.** Each entry has a permanent idea ID, title, suggested priority, category and observable acceptance check. Keep IDs stable when regrouping. Give a new independent outcome its next unused ID. The shared, camera, display and catalogue prefixes are idea groups only. Cameras became M92 (D346); no other proposal has a module ID.

| Field | Default for every entry unless specified |
|---|---|
| Approval and current state | Proposed. Current coverage is unverified unless a released baseline is cited. Confirm the screen, API and real installation before scoping work. |
| Institution types and offline level | Inherit the [catalogue](MODULES.md) row for the heading. Control uses its listed delivery models. Cross-cutting items follow the invoking module. |
| Dependencies | The owning module, current role and scope, audit and entitlements, plus the modules named in the entry. Optional integrations disappear or explain what is unavailable when disabled. |
| Policy impact | Apply the corresponding [control map](POLICY-AND-OVERRIDES.md#2-module-by-module-control-map) row. Safeguards apply from first use regardless of priority. A proposed exception or new permission needs explicit approval before delivery. |
| Offline behaviour | Keep approvals, administration, file operations and payment processing online. Preserve documented offline capture such as manual receipts. Recheck access on sync, handle duplicate attempts once and retain conflicts for review. |
| Acceptance | Verify the stated result for an authorised role and refusal outside scope. Include recovery, audit and an offline check where relevant. Record any new dependency or unresolved decision against the ID. |

### Selected released baselines

These checks distinguish missing screens from missing operations. They cover the cited guides only.

| Example | Documented capability today | Gap to address |
|---|---|---|
| [M01 calendar](guides/api/platform/m01.md) | Existing calendars can be edited. | Provide first-year and calendar creation on an empty installation. |
| [M02 invites](guides/api/platform/m02.md) | An invite creates a new person and an account with a role. | It creates no staff profile, so actions that need one are refused. It cannot connect to an existing guardian. |
| [M09 imports](guides/api/platform/m09.md) | Registration records entity, filename and format with zero rows. | Read, validate, apply and reconcile actual rows. |
| [M12 admissions](guides/api/core/m12.md) | Staff and public enquiries can be created. Applications, offers and waitlist entries are listed. | Complete the application-to-enrolment workflow. |
| [M13 learner records](guides/api/core/m13.md) | Learner, enrolment and document routes are reads. | **ENH-M13-001** needs a screen and a new write. All institution types, online creation, M01/M02/M15, scoped permission and audit. |
| [M15 structure](guides/api/core/m15.md) | Staff can create class groups. | Supply programmes, levels, subjects and offerings needed to populate them. |
| [M17 attendance](guides/api/core/m17.md) | Staff can mark a roster in an existing session. | Create and manage sessions and leave requests. |
| [M52 transport](guides/api/campus-life/m52.md) | Trips can change status and boarding scans already work offline. | Create trips and add reconciliation. Preserve the existing scan flow. |
| [M54 canteen](guides/api/campus-life/m54.md) | A sale that matches an allergy is stopped, but any typed reason lets it through. Severity is not checked. | Block anaphylaxis and severe cases with no override. |
| [M66 trips](guides/api/campus-life/m66.md) | A trip has a leader, up to 20 staff and offline roll calls. Each has a typed place name and marks learners present, missing or with a guardian. | Add planned points, buses and groups, night checks and joining or leaving on the way. |
| [M86 rollover](guides/api/core/m86.md) | The API can create, adjust, confirm and reverse runs. The [screen](guides/USER-GUIDE.md#year-end-rollover) is read-only. | Expose those operations on screen and extend rehearsal coverage. |

### Rules for all proposals

- Use the [four controls and exception workflow](POLICY-AND-OVERRIDES.md). A setting can tighten a mandatory limit. It cannot weaken it. A decision, reason or proof about a person stays sealed on the installation.
- Reuse existing rights, data sources and shared services. Check permissions at the point of action, including bulk work, exports, device events and scheduled jobs. Keep historical corrections traceable.
- Treat named vendors and formats as examples to evaluate against customer demand. Use provider-neutral adapters. Activate only configured integrations and preserve a manual workflow.
- Prioritise AI where a measurable outcome improves, such as fewer mapping corrections or less time preparing a draft. Compare against the non-AI workflow, evaluate through M11 and retain human decisions. No AI on health or vault data.
- Changes to released contracts, screens, permissions or standards require an Owner-approved task. This register does not open a stage or amend those decisions.

## 1. Platform foundation

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-1--platform-foundation)

### M01 — Tenancy & institution setup

- **First calendar.** Create the first academic year, terms, holidays and calendar from scratch. Validate dates, overlaps, campus time zones and the first teaching day. (`ENH-M01-001` · P0 · Setup)
- **Teaching week.** Preview the first teaching week at each campus. Flag classes on holidays, terms with no teaching days and campuses using the wrong time zone. (`ENH-M01-002` · P0 · Setup)
- **Go-live rehearsal.** Add a guided go-live readiness checklist (campuses, calendar, roles, grading, notifications) and a setup-versus-live switch so test notices and invoices never reach families by mistake. (`ENH-M01-003` · P0 · Setup)
- **Calendar exceptions.** Apply campus holidays, sudden closures and timetable swaps to future sessions without overwriting completed rolls. Preview an Owner-approved date correction. Residency changes require an authorised P18 move. (`ENH-M01-004` · P1 · Workflow)

### M02 — Identity & access

- **Permission simulator.** Preview what a person can view, create, edit, approve, export and delete, which grant permits it and the effect of changing campus. Use fictional records. (`ENH-M02-001` · P1 · Policy)
- **Acting roles.** Time-limit delegation, audit both people and end access automatically. Prevent self-approval and elevation beyond either person's authority. Reserve vault powers for the authorised owner process. (`ENH-M02-002` · P1 · Policy)
- **Guardian invites.** Send expiring QR letters, SMS or email invitations in bulk. Connect each invite to the guardian already on record, so no second person is created. Do the same for learners the school gives an account, such as a student bus leader. Identify households that have not activated. (`ENH-M02-003` · P0 · Workflow)
- **Session controls.** Configure MFA and kiosk idle locks. On exit, identify lingering sessions, keys, delegation and pending approvals. (`ENH-M02-004` · P1 · Policy)
- **Staff sign-in.** When a staff member is added or invited, create or connect the staff profile together with the account. Without it, actions such as taking a payment are refused. List accounts that have a role but no profile. (`ENH-M02-005` · P0 · Setup)

### M03 — Theme studio

- **Theme preview.** Preview a theme on a narrow phone, a dark screen, an ID card and a black-and-white printout. Highlight unreadable text and cropped logos before publishing. (`ENH-M03-001` · P1 · Usability)
- **Institution assets.** Upload logos, seals, signatures and campus letterheads to private storage. Preview sign-in and print headers and restore earlier versions. (`ENH-M03-002` · P1 · Setup)
- **Group branding.** Permit a documented campus exemption from a group colour or crest lock. Keep contrast checks mandatory. (`ENH-M03-003` · P2 · Policy)

### M04 — Text & language studio

- **Translation checks.** Show changed phrases side by side in English, Hindi and Tamil. Flag untranslated placeholders and preview long labels on real forms with sample data. (`ENH-M04-001` · P1 · Usability)
- **Translator exchange.** Flag missing overrides in active languages. Import and export XLIFF, validate placeholders and require human review of AI drafts. (`ENH-M04-002` · P1 · Workflow)
- **Campus wording.** Allow a Group Admin to release a locked phrase for one campus with an approved regional wording requirement. (`ENH-M04-003` · P2 · Policy)

### M05 — Plans, entitlements & usage

- **Switch-off preview.** Before switching off a module, list the menus, scheduled reports and open work it would affect. Show who can finish or reassign that work. (`ENH-M05-001` · P1 · Policy)
- **Usage alerts.** Warn at configured thresholds for seats, storage, messages and AI credits. Test department or module caps within the tenant allowance. (`ENH-M05-002` · P1 · Workflow)
- **Version visibility.** Show institution admins the active version track of each enabled module, upcoming version sunset notices and (where Nexus Control allows and compatibility checks pass) an option to preview or move from the previous version (`N-1`) to the current version (`N`). (`ENH-M05-003` · P3 · Versions)

### M06 — Audit, privacy & consent

- **Consent choices.** Let a guardian review separate choices for photos, trips and communications. Show when a change takes effect and which future uses it affects. Keep past consent decisions auditable. (`ENH-M06-001` · P1 · Policy)
- **Data access requests.** Build a guided, redacted data-access pack across enabled modules for data subject requests, clearly listing records held under legal hold or statutory retention that cannot be erased yet. (`ENH-M06-002` · P1 · Policy)
- **Audit verification.** Schedule full-chain verification and export signed checkpoints for auditors. Preview retention purges and show holds. (`ENH-M06-003` · P2 · Policy)
- **Consent transition.** Prompt a review when consent authority changes, including the applicable age transition. Re-evaluate future uses, linked access and outstanding permissions. (`ENH-M06-004` · P1 · Policy)

### M07 — Notifications engine

- **Reachability.** Before sending, count households reachable in each language and flag those with no working channel. Give authorised staff a call list for urgent messages that failed on every permitted channel. (`ENH-M07-001` · P1 · Workflow)
- **Delivery preferences.** Let each household choose permitted channels, language and routine digest frequency. Configure fallback, check estimated credits before bulk sends and flag bounced contacts. (`ENH-M07-002` · P1 · Workflow)
- **Closure notices.** Queue ordinary closures for the next permitted time and show suppressed deliveries. Only verified emergencies bypass quiet hours under D218/D279. (`ENH-M07-003` · P1 · Policy)

### M08 — Forms, fields & workflow builder

- **Workflow rehearsal.** Test an approval chain with sample requests. Flag a missing approver, a loop or someone approving their own request. Let existing requests finish under the version they started with. (`ENH-M08-001` · P1 · Policy)
- **Form creation.** Build conditional forms with attachments, public or signed-in audiences, sealed sensitive fields and a preview of the next assigned number. (`ENH-M08-002` · P1 · Setup)
- **Approval routing.** Author multi-step chains with reminders and escalation. Reassign a stalled step to an eligible deputy with a recorded reason. Preserve mandatory steps, separation of duties and the original request version. (`ENH-M08-003` · P1 · Policy)

### M09 — Import & migration toolkit

- **File processing.** Extend registration to read and validate CSV or Excel rows on the installation before saving. Reuse mappings for learners, guardians, staff, classes, opening balances, past attendance and marks. (`ENH-M09-001` · P0 · Data)
- **Mapping and retry.** Match files by the old learner number. Preview new, changed, duplicate and invalid rows with reasons, including balances with no matching learner. Download rejected rows securely and retry just those rows. (`ENH-M09-002` · P0 · Data)
- **Photo matching.** Import a ZIP of photos by learner number. Show duplicate, missing and unmatched images before saving. (`ENH-M09-003` · P1 · Data)
- **Scheduled imports.** Read approved sources on a schedule, skip processed files and show the last successful run and rejected rows. (`ENH-M09-004` · P2 · Integration)
- **Migration reconciliation.** Compare class sizes and balances by class and currency with the old system. Open discrepancies and preview the first roll call and invoices before inviting families. (`ENH-M09-005` · P0 · Data)
- **Batch undo.** Preview what undoing a batch would affect. Preserve later edits and use reversals for money already posted. (`ENH-M09-006` · P1 · Recovery)
- **Import order.** Validate structure, classes, learners, guardians and opening balances in dependency order. Report references missing across files before applying any dependent batch. (`ENH-M09-007` · P0 · Data)
- **Mapping presets.** Offer customer-requested legacy formats such as Tally ledgers, OneRoster CSV and UDISE+ exports for review. (`ENH-M09-008` · P2 · Integration)
- **Duplicate resolution.** Use the shared merge and unmerge preview across imports, admissions and existing records. Route uncertain matches to a person. (`ENH-M09-009` · P1 · Data)

### M10 — Offline & sync centre

- **Offline preparation.** Let teachers download today's permitted class lists in one go and see which periods still need a connection. Show the oldest unsent change and where to retry it. (`ENH-M10-001` · P1 · Recovery)
- **Device wipe.** Complete a requested remote wipe when the device reconnects and show the time the device confirmed it. Warn admins about unsent work before they proceed. (`ENH-M10-002` · P1 · Recovery)
- **Low bandwidth.** Send safety, gate, bus and attendance updates before heavy media. Warn of low space, session expiry and the campus server's seven-day limit. (`ENH-M10-003` · P1 · Recovery)

### M11 — AI gateway & Nexus Assist

- **Grounded answers.** Let a teacher test Assist against approved course material with sample questions. Show the cited passage, flag stale sources and offer “Report an unsupported answer”. Keep human approval for consequential decisions. (`ENH-M11-001` · P3 · AI)
- **Model readiness.** Test configured cloud or local endpoints by capability tier, preview redaction and evaluate each feature before activation. (`ENH-M11-002` · P2 · AI)
- **Cost and quality.** Set daily user caps and examine anonymised unanswered-question trends without retaining identifying text. (`ENH-M11-003` · P2 · AI)
- **Action preview.** Show a dry-run preview of every record an assistant action (*Act*) would create or update, requiring explicit human confirmation before anything runs. (`ENH-M11-004` · P3 · AI)

### M83 — Data vault & access grants

- **Grant receipt.** Before approving a support request, show the exact screens, actions and expiry in the institution's time zone. Afterwards, give the institution a receipt comparing approved access with actual use. (`ENH-M83-001` · P1 · Policy)
- **Key readiness.** Rehearse BYOK/HYOK key rotation, test external key-service health and alert authorised owners on failure. (`ENH-M83-002` · P2 · Recovery)
- **Grant approval.** Allow two independent institution owners to be required for read-and-edit support grants. Preserve zero standing provider access and the separate V-5 rules. (`ENH-M83-003` · P2 · Policy)

## 2. Nexus Control and delivery

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-2--control-and-delivery)

P01–P18 use commercial and technical metadata only. Institution records stay on the installation, where M84 runs.

### P01 — Customer accounts & CRM

- **Renewal checks.** Show upcoming renewal dates alongside unresolved contract changes. Flag conflicting terms across campuses before an account manager prepares a renewal. (`ENH-P01-001` · P2 · Workflow)
- **Commercial records.** Create and update accounts, commercial contacts, opportunities and contracts. Trace trials, renewals, health shifts and escalations without institution records. (`ENH-P01-002` · P2 · Setup)
- **Modules and versions.** Show licensed and reported tracks, capability flags, pin expiry, attached extensions and report freshness on the account. Link to the catalogue. (`ENH-P01-003` · P2 · Versions)

### P02 — Plans, pricing & quotes

- **Quote comparison.** Compare two quotes line by line. Show what a trial costs after discounts expire and separate one-time setup from recurring charges. (`ENH-P02-001` · P2 · Workflow)
- **Quote calculator.** Model active-learner bands, campus minima, multi-year discounts, verified regional taxes, extension maintenance and supported Enterprise pins. Route discounts and terms above sales limits for approval. (`ENH-P02-002` · P2 · Workflow)

### P03 — Subscription billing

- **Draft billing.** Offer a draft invoice check before billing. Explain changes from last month by plan, usage, tax and credits, with each currency shown separately. (`ENH-P03-001` · P2 · Workflow)
- **Regional checkout.** Add hosted regional payment options where contracted, such as SEPA alongside INR methods. Validate invoice tax identifiers against the applicable rules. (`ENH-P03-002` · P2 · Integration)
- **Contract changes.** Preview pro-rata seat and module changes. Use credit notes for adjustments. Let billing leadership record a dunning pause, grace extension or goodwill credit with a reason. (`ENH-P03-003` · P2 · Workflow)

### P04 — Tenant provisioning

- **Provisioning recovery.** Preview the target region, institution type and enabled modules before creating a tenant. If setup stops, show which steps succeeded and resume without creating a second tenant. (`ENH-P04-001` · P2 · Recovery)
- **Trial conversion.** Convert a trial to a paid subscription without duplicating or reprovisioning the tenant. (`ENH-P04-002` · P2 · Workflow)
- **Offboarding checks.** Block a conflicting move or active grant, verify the key-destruction certificate and allow two authorised people to unfreeze a mistaken freeze only before destruction. (`ENH-P04-003` · P2 · Policy)

### P05 — Licence management

- **Renewal rehearsal.** Give customers an offline renewal rehearsal. Check whether the replacement licence suits the install and show any gap in coverage before activation. (`ENH-P05-001` · P2 · Versions)
- **Licence continuity.** Configure renewal reminders, a bounded admissions seat buffer and signed, short-term bridge licences with a clear end date. (`ENH-P05-002` · P2 · Workflow)
- **Offline entitlement.** Include permitted module behaviour tracks and capability flags in signed licences and entitlement manifests. Check local compatibility and distinguish licensed settings from the active configuration. (`ENH-P05-003` · P3 · Versions)

### P06 — Deployment registry & fleet health

- **Fleet status.** Separate expected silence on air-gapped installs from missed check-ins. Group new failures by release and region so support can spot a rollout problem. (`ENH-P06-001` · P2 · Recovery)
- **Installation warnings.** Surface early warnings from PII-free check-ins — low disk space, overdue backups, expiring signing certificates and growing outbox queues — before an install degrades. (`ENH-P06-002` · P2 · Recovery)

### P07 — Release management

- **Rollout blackout.** Let institutions declare exam and payroll blackout dates. Pause the next rollout group when health checks fail and show which installs can safely roll back. (`ENH-P07-001` · P2 · Versions)
- **Upgrade rehearsal.** List required migrations, supported source versions, skipped-release checks, extension results, unsent work and recovery choices per install. (`ENH-P07-002` · P2 · Versions)
- **Urgent release.** Require a Release Manager and Security Officer to approve a critical fix during a blackout or a faster rollout ring. Retain readiness checks and audit. (`ENH-P07-003` · P2 · Policy)
- **Supported tracks.** Apply the shared version rules below. Check cross-module compatibility across a single release train before accepting a pin, rollout or behaviour rollback. (`ENH-P07-004` · P3 · Versions)

### P08 — Customisation & extensions

- **Extension testing.** Test extensions against the next release using fictional records. Send each maintainer the failing compatibility check and affected version before rollout. (`ENH-P08-001` · P2 · Versions)
- **Package checks.** Automate manifest permission diffs and dependency vulnerability scans before signing customer extensions, and show which deployments still run deprecated extension versions. (`ENH-P08-002` · P2 · Versions)
- **Request assessment.** Use the catalogue request lifecycle. Choose settings, a reusable capability or a reviewed signed package with documented hooks and compatible versions. Record refusals and alternatives. (`ENH-P08-003` · P2 · Versions)

### P09 — Support desk & SLAs

- **Support diagnostics.** Suggest known fixes by product version and error code. Let customers preview and remove diagnostic details before sharing a scrubbed bundle. (`ENH-P09-001` · P2 · Recovery)
- **Customer support.** Let authorised admins file and follow tickets from their install with approved scrubbed bundles only. Track waiting time, link related tickets to incidents and display the last reported versions, flags and extensions. (`ENH-P09-002` · P2 · Workflow)

### P10 — Support access broker

- **Scoped requests.** Link each request to a support ticket. Offer a narrower scope where possible and close the session when the ticket closes or the institution revokes access. (`ENH-P10-001` · P2 · Policy)
- **Session expiry.** Track overdue break-glass post-incident reports with escalation reminders, and display an expiry countdown during active sessions so support wraps up cleanly before automatic revocation. (`ENH-P10-002` · P2 · Policy)

### P11 — Usage & metering

- **Metering reconciliation.** Explain differences between an install's usage totals and its invoice. Flag missing periods or repeated batches before billing, using counts only. (`ENH-P11-001` · P2 · Data)
- **Usage anomalies.** Break down usage into active, archived and trial counts (never names) and alert on sudden anomalies (such as runaway SMS or AI-credit loops) before invoicing. (`ENH-P11-002` · P2 · Data)

### P12 — Partners & resellers

- **Commission disputes.** Show the commission calculation for each eligible sale. Carry refunds into the next statement and provide a dispute window before settlement. (`ENH-P12-001` · P2 · Workflow)
- **Partner settlement.** Add duplicate deal-registration guards, registration expiry warnings and exportable commission settlement statements for accounts payable. (`ENH-P12-002` · P2 · Workflow)

### P13 — Provider staff & security

- **Role reviews.** Schedule reviews of privileged roles. Flag temporary assignments about to expire and approvals waiting on someone who has left the team. (`ENH-P13-001` · P2 · Policy)
- **Staff administration.** Manage provider roles and immediately disable departing staff. Require independent approval for privileged grants and evaluate hardware passkeys alongside existing MFA. (`ENH-P13-002` · P2 · Policy)

### P14 — Compliance & trust operations

- **Supplier changes.** When a sub-processor changes, identify affected regions and contracts. Track which institutions received the notice and which still need a follow-up. (`ENH-P14-001` · P2 · Policy)
- **Incident obligations.** Calculate deadlines only from a verified jurisdiction rule and the recorded triggering event. Track each affected account's notice and escalation status. (`ENH-P14-002` · P2 · Policy)
- **Trust reports.** Provide expiring, watermarked access under a verified confidentiality agreement without public links. (`ENH-P14-003` · P2 · Policy)

### P15 — Implementation projects

- **Launch checks.** Give the institution a launch checklist for imports, training, first roll call and first billing. Share completion counts and sign-off dates with Control while keeping source records on campus. (`ENH-P15-001` · P0 · Setup)
- **Implementation templates.** Provide reusable templates by institution type and delivery model (SaaS, self-hosted Compose/Kubernetes, air-gapped) and flag slipping migration or training tasks ahead of the planned term start. (`ENH-P15-002` · P2 · Setup)

### P16 — Business analytics

- **Revenue movements.** Explain monthly recurring revenue changes by new sales, upgrades, downgrades and cancellations. Compare equivalent cohorts in one currency at a time. (`ENH-P16-001` · P2 · Data)
- **Cohort comparisons.** Compare onboarding duration, support load, renewal rates and AI-credit adoption across institution types and delivery models using counts and revenue only. (`ENH-P16-002` · P2 · Data)

### P17 — Sandbox, demo & staging environments

- **Resettable demos.** Offer resettable demos for a school, university and training centre. Include fictional examples of offline attendance, a refund and a mid-term transfer, with external delivery disabled. (`ENH-P17-001` · P2 · Setup)
- **Prospect sandbox.** Provision a time-limited branded demo by language and institution type. Verify automatic teardown and disabled external delivery. (`ENH-P17-002` · P2 · Setup)
- **Upgrade staging.** Let institutions rehearse upgrades on an isolated, institution-controlled masked staging copy before their rollout ring opens. (`ENH-P17-003` · P2 · Versions)

### P18 — Tenant portability & migrations

- **Move rehearsal.** Rehearse a move using size and timing estimates. Have the destination verify record and file counts locally and report only totals before the institution signs off. (`ENH-P18-001` · P2 · Recovery)
- **Transfer and cutover.** Support chunked, checksum-verified resumable transfers for large encrypted exports, check destination storage and installed extensions before freezing the source, track DNS and sign-in cutover steps in one checklist and allow two-person approval to abort a move and unfreeze the source before cutover. (`ENH-P18-002` · P2 · Recovery)

### M84 — Install agent

- **Restore rehearsal.** Let local admins rehearse a restore in isolation, see the last successful recovery time and check free space before an offline update. Keep diagnostic review on the installation. (`ENH-M84-001` · P2 · Recovery)
- **Backup schedules.** Schedule encrypted local, S3-compatible or removable-media backups. Verify integrity, show the last restore result, key-service status and certificate expiry. (`ENH-M84-002` · P2 · Recovery)
- **Offline updates.** Verify an offline bundle locally, report compatibility and let the customer export a reviewed, metadata-only installation report. Preserve pull-only operation. (`ENH-M84-003` · P2 · Versions)

## 3. Core institution operations

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-3--core-operations)

### M12 — Admissions & enquiry CRM

- **Walk-in admission.** Record a walk-in without an online application or convert an enquiry into an application. Preserve the source, check duplicates and re-use the same verified information. (`ENH-M12-001` · P0 · Workflow)
- **Offers and waitlists.** Track enquiries through enrolment by source. Create waitlist entries, print offer letters and an admission register, and show seats tied up by expiring offers. (`ENH-M12-002` · P0 · Workflow)
- **Enrolment.** Turn an accepted offer into an enrolment once staff verify the learner, available seat, class and start date. Reuse verified documents. (`ENH-M12-003` · P0 · Workflow)
- **Admission cancellation.** Cancel an accepted or enrolled place through an authorised correction. Release exactly one seat, review related invoices, notify relevant desks and offer it to the next eligible applicant. (`ENH-M12-004` · P0 · Recovery)
- **Online applications.** Extend the public form with M08 fields, document upload, hosted application fees, interview booking and protected status tracking. Keep the public receipt private. (`ENH-M12-005` · P1 · Workflow)
- **Follow-up queue.** Flag duplicate enquiries and existing enrolled siblings before saving, and give each admissions counsellor a daily follow-up queue. (`ENH-M12-006` · P1 · Data)
- **Admissions exceptions.** Principal or Admissions Chair may approve a documented priority, offer extension, discretionary age or seat target exception or provisional missing document with a deadline. Enforce mandatory limits and retain waitlist history. (`ENH-M12-007` · P1 · Policy)

### M13 — Learner records (SIS)

- **Create a learner.** Create a learner without demo data, check for duplicates and assign a dated M15 enrolment. Confirm the learner appears on the correct first roll and only permitted staff can edit it. (`ENH-M13-001` · P0 · Workflow)
- **Learner records.** Print profile sheets and class lists, track missing documents and keep a dated verified name-change history without rewriting older issued documents. (`ENH-M13-002` · P1 · Usability)
- **Class or branch transfer.** Preview the effective timetable, first roll, services and fee difference. Preserve old marks and attendance. Require approval at each end of a branch move and protect tenant boundaries. (`ENH-M13-003` · P1 · Workflow)
- **Withdrawal and re-admission.** Pause or close an enrolment, record a return date and reactivate the same learner without duplicating identity, family links or historical balances. (`ENH-M13-004` · P1 · Workflow)
- **Exit clearance.** When a learner leaves, give each desk its own checklist for library loans, equipment, bus service, card access and balances due or refundable. Show who owns each open item and when services stop. Flag completed returns and refunds if the leaving date changes. (`ENH-M13-005` · P1 · Workflow)
- **Learner timeline.** Show permitted enrolments, transfers, attendance summaries, awards and clearances. Keep health and safeguarding details restricted. Preview bulk roll-number, house and stream changes. (`ENH-M13-006` · P1 · Data)
- **Document verification.** Upload documents, queue verification, seal rejection notes and alert on expiring identity or residency evidence. (`ENH-M13-007` · P1 · Workflow)
- **Clearance exceptions.** Allow Principal or Registrar review of a deferred clearance for a transfer certificate or a full-section move within binding limits. Record a waiver or due date. (`ENH-M13-008` · P1 · Policy)
- **Duplicate learner records.** Compare suspected duplicates from admission, import and re-admission. Use the shared merge and unmerge process to preserve school history, consent and account boundaries. (`ENH-M13-009` · P1 · Data)

### M14 — Families & guardians

- **Family setup.** Create families and authorised pickups, print contact lists and pickup cards, and flag missing emergency contacts. Ask staff to confirm sibling links. A shared phone number alone must never grant access. (`ENH-M14-001` · P0 · Workflow)
- **Contact review.** Let guardians reconfirm contact details each term. Route changes in pickup rights to staff review and show when temporary permissions expire. (`ENH-M14-002` · P1 · Policy)
- **Shared guardians.** Link a verified guardian across campuses with separately scoped academic, financial and pickup rights per child. Recheck at adulthood and when responsibility or campus changes. (`ENH-M14-003` · P1 · Policy)
- **Split households.** Support split households with separate sign-ins, independent notice delivery, split or primary-payer fee visibility and hidden contact details between households while strictly enforcing court restrictions. (`ENH-M14-004` · P1 · Policy)
- **Temporary pickup.** Review a dated collector, photo and identity instructions before M60 verification. Never waive court restrictions. A designated lead can record a formal change after verifying legal proof. (`ENH-M14-005` · P1 · Policy)

### M15 — Academic structure

- **Academic structure.** Create programmes, year levels and subjects. Copy a year's structure into a draft, then flag classes over capacity, subjects without teachers and learners with no class. (`ENH-M15-001` · P0 · Setup)
- **Subject offerings.** Create term offerings, assign qualified teachers and link them to classes and teaching groups. Flag missing cover, workload conflicts and duplicate assignments before timetable publication. (`ENH-M15-002` · P0 · Setup)
- **Reusable templates.** Start with an institution-type structure or an approved template. Copy levels and subjects into a draft without carrying over people, grades or stale dates. (`ENH-M15-003` · P0 · Setup)
- **Teaching groups.** Support split subject groups, language batches, streams and lab sub-batches across classes so timetable, attendance and gradebook reflect how secondary schools and universities actually group learners. (`ENH-M15-004` · P1 · Setup)

### M16 — Timetable & scheduling

- **Rooms and bells.** Create rooms and bell times. Print schedules by class, teacher and room. Open a clash to see free rooms with enough seats and suitable equipment. (`ENH-M16-001` · P0 · Setup)
- **Early closure.** Preview a one-day timetable for an early closure. Show affected lessons, cover duties and bus departures before notifying families. (`ENH-M16-002` · P1 · Workflow)
- **Timetable publication.** Create and publish a conflict-checked timetable. Cover rotating Week A/B or six-day cycles, double labs and part-time availability. Publish a non-personal read-only calendar feed. (`ENH-M16-003` · P0 · Workflow)
- **Daily changes.** Swap periods or move a room for one day and notify affected staff and learners. Require a reason for a discretionary load exception or deliberate co-teaching or shared-room slot. (`ENH-M16-004` · P1 · Workflow)
- **Timetable assistance.** Compare a proposed timetable against the same manual constraints and require human review before publication. (`ENH-M16-005` · P3 · AI)

### M17 — Attendance

- **Session lifecycle.** Create a dated class or subject session from a timetable or manually. Load the correct roster, mark, submit and lock it. Distinguish missing sessions from incomplete registers and escalate to the assigned teacher and coordinator. (`ENH-M17-001` · P0 · Workflow)
- **Leave and corrections.** Create learner leave requests. Let families request corrections for their own children, follow the decision and see the resulting mark. Retain prior marks and the reviewer’s decision. (`ENH-M17-002` · P1 · Workflow)
- **Registers.** Print monthly class registers, individual cards, shortage lists and attendance certificates with the selected period and filters. Export them to Excel and PDF. (`ENH-M17-003` · P0 · Usability)
- **Arrival discrepancies.** Set late, half-day and holiday rules. Compare bus, gate and class records. Flag a learner who boarded but never reached school or entered campus but missed class. A human mark takes precedence. (`ENH-M17-004` · P1 · Data)
- **Prolonged outages.** After several offline days, compare delayed and conflicting marks with submitted rolls. Append approved corrections, preserve capture times and prevent duplicate or premature absence notices. (`ENH-M17-005` · P1 · Recovery)
- **Exam eligibility.** Compute per-subject attendance percentages with early shortage warnings and audited condonation or medical-leave adjustments feeding exam eligibility checks. (`ENH-M17-006` · P1 · Data)
- **Excused absences.** Offer approved M66 trips, M65 fixtures or permitted absence flags as teacher-reviewed suggestions without clinical details. A copied earlier roll stays unconfirmed. (`ENH-M17-007` · P1 · Workflow)
- **Register exceptions.** Configure a lock window. Require Principal or Coordinator approval to reopen a session or suppress a routine notice for a named class and day. Keep the original register. (`ENH-M17-008` · P1 · Policy)

### M18 — Fees & payments

- **Fee setup.** Create fee heads, plans, instalments, concessions, invoices and refunds. Preview aid, deposits and the net amount before posting. Verify balances and issue a receipt without a payment provider. (`ENH-M18-001` · P0 · Workflow)
- **Receipt numbering.** Configure unique series by campus and financial year, preview the next number and reconcile offline receipts without reuse. Print receipts, fee cards, ageing and the day book. (`ENH-M18-002` · P1 · Usability)
- **Split payments.** Split a transfer across siblings' invoices in one currency. Confirm the split before posting and issue a receipt per child. Match bank statements to manual receipts without posting twice. (`ENH-M18-003` · P1 · Data)
- **Concurrent payments.** While awaiting online payment confirmation, show the reference and pause reminders. If an offline receipt arrives for an already paid invoice, track any credit or refund to that receipt. (`ENH-M18-004` · P1 · Recovery)
- **Disputes and chargebacks.** Track disputed payments, chargebacks and bounced cheques against the original receipt. Restore the correct amount due with linked entries and reconcile the outcome with M19. (`ENH-M18-005` · P1 · Recovery)
- **Unmatched deposits.** Hold unidentified bank deposits for review. Detect duplicate transfers and webhook retries, match the payer, allocate once and expose unresolved items at close. (`ENH-M18-006` · P1 · Data)
- **Billing runs.** Preview scheduled bulk invoices, late-fee grace and hardship instalments. Pause reminders while an agreed plan is current. (`ENH-M18-007` · P1 · Workflow)
- **Deposits and credits.** Track refundable deposits separately. Apply advance credit only after confirmation. Route concessions, waivers, write-offs and voids for approval and record reversals without editing posted amounts. (`ENH-M18-008` · P1 · Workflow)
- **Hosted payments.** Enable region-configured checkout and recurring mandates, including UPI, cards or netbanking where supported. Confirm payments through verified gateway events. (`ENH-M18-009` · P2 · Integration)
- **Regional invoicing.** Generate invoices and filing exports using the reviewed regional tax and e-invoice rules in effect on the invoice date. (`ENH-M18-010` · P2 · Integration)

### M19 — Accounting

- **Financial year.** Open a financial year with reconciled opening balances. Close, lock and carry forward by currency. Show unsettled items and verify closing totals against the next year's opening balances. (`ENH-M19-001` · P0 · Workflow)
- **Financial statements.** Produce the ledger, trial balance, income and expense statement and budget versus actuals. Trace a variance to its entries and list unmatched payments, refunds and reversals before closing a period. (`ENH-M19-002` · P1 · Data)
- **Draft journals.** Map confirmed fee receipts, payroll, approved vendor bills and donations to balanced draft journals for accountant review. Prevent duplicate posting. (`ENH-M19-003` · P1 · Workflow)
- **Bank reconciliation.** Import CSV, OFX or MT940 statements. Match transactions, flag unmatched entries and require separate sign-off before closing. (`ENH-M19-004` · P1 · Data)
- **Accountant handover.** Transfer open reconciliations, unreconciled items, close schedules and responsibility to a successor. End the predecessor’s access and preserve prior approvals. (`ENH-M19-005` · P1 · Workflow)
- **Budget control.** Track costs by campus, department and grant. Configure warnings or blocks, route permitted over-budget requests to Finance and require two independent approvals for a time-limited reopening. (`ENH-M19-006` · P1 · Policy)
- **Accounting exports.** Map reviewed totals to agreed ERP formats such as Tally, Xero, QuickBooks or Zoho and reconcile exported totals. (`ENH-M19-007` · P2 · Integration)

### M20 — Assessment & gradebook

- **Assessment setup.** Create assessments and grading schemes. Print blank mark sheets, completed marksheets and class result sheets. Preview the effect of changed weights and distinguish a zero from an absence, an unmarked paper or a test before enrolment. (`ENH-M20-001` · P0 · Workflow)
- **Mark entry.** Validate spreadsheet imports, bring in approved M32 and M33 marks once and support competency descriptors for non-numeric schemes. (`ENH-M20-002` · P1 · Data)
- **Moderation.** Preview scaling and grace marks. Require an Academic Head or Exam Controller to reopen a moderated or published assessment. Preserve original marks and decisions. (`ENH-M20-003` · P1 · Policy)
- **Cancelled question.** Withdraw a flawed question across all affected papers and M33 attempts. Preview denominator, grades and rankings, approve recalculation and identify documents to replace. (`ENH-M20-004` · P1 · Recovery)

### M21 — Exams (in person)

- **Exam setup.** Create exams and hall tickets. Print tickets, seating charts and exam attendance sheets. Check approved extra time against room availability, invigilator cover and the next paper before seating is final. (`ENH-M21-001` · P0 · Workflow)
- **Scheduling.** Detect subject clashes, assign invigilators without declared conflicts and use anonymous barcodes for blind marking. (`ENH-M21-002` · P1 · Workflow)
- **Supplementary exams.** Register eligible candidates for re-sits. Keep original and supplementary attempts, dates, marks and the rule selecting the final result. (`ENH-M21-003` · P1 · Workflow)
- **Provisional tickets.** Let a Principal or Exam Controller approve one provisional ticket for a permitted attendance or fee hold, a late re-evaluation or an extra seat within capacity. Keep the debt and all other restrictions intact. (`ENH-M21-004` · P1 · Policy)

### M22 — Report cards & transcripts

- **Result publication.** Generate report cards, progress reports and transcripts from marks. After re-evaluation, show which grades and documents would change. Let staff approve replacements and mark old copies as superseded. (`ENH-M22-001` · P0 · Workflow)
- **Pending results.** Withhold the affected subject or result while marks are pending, give an appropriate explanation and route it for completion. Release only after sign-off and notify the right recipients once. (`ENH-M22-002` · P1 · Workflow)
- **Report templates.** Configure board, IB, university and early-years layouts with marks, attendance, descriptors and reviewed remarks. Support multi-stage sign-off and scheduled batch release. (`ENH-M22-003` · P1 · Usability)
- **Report holds.** Permit a Principal or Registrar to release a result held under a discretionary institution rule where allowed. Preserve the reason, access scope and fee balance. (`ENH-M22-004` · P1 · Policy)
- **Narrative drafts.** Allow teachers to review, edit or discard proposed remarks before publication. Support fully manual remarks. (`ENH-M22-005` · P3 · AI)

### M23 — Documents & e-signature

- **Document issuance.** Issue bonafide, transfer, character, study and fee certificates plus learner and staff ID cards. Offer board templates with the institution's letterhead, logo, seal, signature and photo. (`ENH-M23-001` · P0 · Workflow)
- **Printing and verification.** Print in English, Hindi, Tamil or two languages side by side. Download a class as one PDF or ZIP. Let a QR check show whether a document is current, replaced or revoked without revealing private fields. (`ENH-M23-002` · P1 · Usability)
- **Document requests.** Let learners, guardians and eligible alumni request certificates, track approvals and pay any configured M18 fee. Mark replacements and duplicates with actual issue dates and separately verified effective dates. (`ENH-M23-003` · P1 · Workflow)
- **Multiple signatures.** Apply configured digital signature formats such as DSC or PAdES with authorised signatories and verifiable status. (`ENH-M23-004` · P2 · Integration)

### M24 — Communication hub

- **Notices and acknowledgement.** Create notices and meeting slots. Print circulars as PDFs and distinguish delivery, reading and acknowledgement. Send a shared notice once per guardian while keeping acknowledgements per child. (`ENH-M24-001` · P1 · Workflow)
- **Sibling meetings.** Offer back-to-back parent meetings for siblings with walking time between rooms. Let families release a slot and notify the next family waiting. (`ENH-M24-002` · P1 · Workflow)
- **Messaging rules.** Configure office hours and broadcast approval. Protect personal numbers, check file access and deliver approved versions through M07. (`ENH-M24-003` · P1 · Policy)
- **Multilingual notices.** Review translations in English, Hindi and Tamil before publishing the approved versions together. (`ENH-M24-004` · P3 · AI)

### M25 — Family portal & app

- **Family dashboard.** Let guardians download each child's papers, submit requests and track replies. Combine deadlines for siblings in one calendar with a clear child label on each item. (`ENH-M25-001` · P1 · Workflow)
- **Pickup change.** Offer “Pickup today instead of the bus” before a cut-off. Show “Waiting for school confirmation” until staff approve online. Send the change to transport and the gate for that trip only. (`ENH-M25-002` · P1 · Workflow)
- **Action needed.** Show pending consents, fees, notices and leave requests by child within current guardian permissions. (`ENH-M25-003` · P1 · Usability)
- **Digital pickup pass.** Verify a signed pass at M60 with staff confirmation. For a late M25 change require transport or front-office approval and confirmation from bus crew and gate for one trip only. (`ENH-M25-004` · P1 · Policy)

### M26 — Learner portal & app

- **Learner requests.** Let learners download their papers, request corrections and track replies. Put exams, submissions and room changes on a personal calendar with a list of changes since the last visit. (`ENH-M26-001` · P1 · Workflow)
- **Personal planner.** Combine homework, online tests, live classes, exams, library due dates and club or sports fixtures into one offline-readable “My week” planner alongside a digital learner ID card. (`ENH-M26-002` · P1 · Usability)

### M27 — Staff portal & app

- **Staff self-service.** Give staff one place to download their letters and payslips, submit requests and follow approvals. Start each teaching day with room changes, cover duties and unfinished registers. (`ENH-M27-001` · P1 · Workflow)
- **Teaching shortcuts.** Open the roll, plan or homework from today's assigned class. Use the shared inbox for pending leave, plans, out-passes, requisitions and marking. (`ENH-M27-002` · P1 · Usability)

### M28 — Dashboards & role homes

- **Role homes.** Add a module overview and role homes for principals, class teachers, accountants, transport heads and parents. Let each person open a “Needs attention” item, see why it appeared and go straight to the work. (`ENH-M28-001` · P1 · Usability)
- **Personal views.** Let each role pin widgets from enabled modules, save custom views and receive a scheduled plain-language morning or weekly summary (strictly within their permissions and never leaking restricted fields). (`ENH-M28-002` · P1 · Usability)

### M86 — Academic year rollover & promotion

- **Run controls.** Expose the existing dry run, decision changes, confirmation and rollback to authorised staff. Show the expected changes and the remaining 14-day rollback window. (`ENH-M86-001` · P0 · Workflow)
- **Whole-year rehearsal.** Preview placement, staffing, fees, arrears, credits, transport, hostel, timetable, unfinished exams and course archival. Flag unavailable optional modules, missing placements and capacity issues. Print promotion and detention lists from the dry run. (`ENH-M86-002` · P0 · Recovery)
- **Conditional promotion.** Allow an approved probationary placement pending supplementary results. Preserve the original decision and date for final review. (`ENH-M86-003` · P1 · Policy)
- **Alumni handover.** Show which graduates can be invited to M70 after confirmation. Withdraw pending invitations if a rollover is reversed and keep alumni contact consent separate. (`ENH-M86-004` · P1 · Workflow)

## 4. Teaching and learning

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-4--teaching-and-learning)

### M29 — Curriculum & lesson planning

- **Lesson coverage.** Print lesson plans and compare planned syllabus coverage with lessons actually taught. When a class is cancelled, show which topics need another slot before the exam. (`ENH-M29-001` · P1 · Usability)
- **Curriculum setup.** Author or import syllabus units and outcome frameworks, including IMS CASE where supported. Share approved lesson plans across classes or campuses and map assessments to programme outcomes. (`ENH-M29-002` · P1 · Setup)
- **Lesson review.** Configure department approval or direct teacher delivery for eligible courses. Test the review path and prevent self-approval. (`ENH-M29-003` · P1 · Policy)

### M30 — LMS classrooms & courses

- **Course spaces.** Create course spaces and see activity by lesson. Copy a course into a new term without old submissions or discussions. Preview it as a learner to catch locked resources. (`ENH-M30-001` · P1 · Workflow)
- **Course delivery.** Edit the outline, prerequisites, release dates and moderation rules. Permit a scoped instructor unlock for a transfer learner and keep unreleased lessons hidden. (`ENH-M30-002` · P1 · Workflow)
- **Roster updates.** Synchronise approved M15/M16 class membership and preserve submissions when enrolments change. (`ENH-M30-003` · P2 · Integration)

### M31 — Content authoring studio

- **Course packages.** Import SCORM packages and test completion, scoring and resume behaviour before publishing. Flag missing captions, broken links and large downloads, and offer a text alternative for slow connections. (`ENH-M31-001` · P2 · Integration)
- **Interactive content.** Author flashcards, maths, code and inline self-checks. Compare versions side by side before publishing. (`ENH-M31-002` · P1 · Usability)
- **Offline study.** Offer permitted study packs with download sizes, text alternatives and low-bandwidth media. (`ENH-M31-003` · P1 · Usability)
- **Accessible release.** Expedite urgent content only with equivalent accessible material and an assigned remediation deadline. Keep required accessibility checks. (`ENH-M31-004` · P1 · Policy)

### M32 — Homework & assignments

- **Assignment planning.** Create homework and filter by due, late and unmarked work. Show a learner's other deadlines before assigning a due date. Keep each resubmission alongside the feedback that prompted it. (`ENH-M32-001` · P1 · Workflow)
- **Submissions and marking.** Accept files, photographs and audio with metadata removed. Support blind marking, inline comments, paired peer review and side-by-side rubrics. (`ENH-M32-002` · P1 · Workflow)
- **Individual adjustments.** Apply approved M38 accommodations, deadline extensions and late-penalty waivers per learner. Preserve original submission times. (`ENH-M32-003` · P1 · Policy)
- **Originality review.** Let a teacher review flagged passages and the learner's explanation. A signal never sets a mark or penalty. (`ENH-M32-004` · P3 · AI)

### M33 — Question bank & online tests

- **Question creation.** Create questions and tests or import Excel and QTI files. Build paper sets with equivalent topic coverage and marks. Check for duplicate questions and missing answer keys before release. (`ENH-M33-001` · P1 · Workflow)
- **Marking workspace.** Support maths and diagrams, question-by-question manual marking, blind grading and recalculation after an M20 question withdrawal. (`ENH-M33-002` · P1 · Workflow)
- **Attempt recovery.** Apply approved extra time and let an invigilator extend or reopen a disrupted attempt with a reason. Preserve answers and attempt history. (`ENH-M33-003` · P1 · Recovery)

### M34 — Online proctoring

- **Exam rehearsal.** Let learners rehearse the device check before exam day. Distinguish connection failures from conduct flags and let learners explain an interruption to a human reviewer before a decision. (`ENH-M34-001` · P1 · Workflow)
- **Proctoring review.** Offer a low-bandwidth review queue. Respect approved assistive tools and breaks. Let the Exam Controller arrange an alternative exam for documented hardship. (`ENH-M34-002` · P1 · Policy)
- **Recording retention.** Enforce the approved appeal window and delete recordings when due unless held. Show authorised reviewers why a recording remains. (`ENH-M34-003` · P1 · Policy)

### M35 — AI tutor & learning paths

- **Guided practice.** Let a learner ask for one hint at a time, open the lesson behind it and try a similar question. Let teachers set where hints are allowed and provide practice material when AI is off. (`ENH-M35-001` · P3 · AI)
- **Learner chat.** Enforce age and consent rules, offer hint-only and home-language modes and show teachers only anonymous class-level misconception summaries. (`ENH-M35-002` · P3 · AI)

### M36 — Live classes

- **Conference attendance.** Connect Zoom, Meet and Teams where configured. Combine reconnects in the join report and show actual minutes present. Send unmatched names to the teacher for review before attendance changes. (`ENH-M36-001` · P3 · Integration)
- **Session hosting.** Evaluate self-hosted BigBlueButton or Jitsi alongside configured cloud providers. Generate recurring sessions from M16 and expire recordings under the approved schedule. (`ENH-M36-002` · P3 · Integration)
- **Transcript review.** Let hosts edit AI transcripts and chapters before publishing to the approved audience. (`ENH-M36-003` · P3 · AI)

### M37 — Early years

- **Daily handover.** Print a day sheet and development report. Show current child-to-staff ratios by room and preview the effect of the next staff break. Highlight diary entries still missing at handover. (`ENH-M37-001` · P1 · Usability)
- **Room diary.** Log meals, naps and activities in batches with per-child changes. Support nap reminders, milestone checklists linked to M91 and staff-reviewed summaries. (`ENH-M37-002` · P1 · Workflow)
- **Staffing and corrections.** Show actual staffing against internal and binding limits. Record, notify and escalate breaches. Permit only bounded internal-target changes and traceable corrections to older entries. (`ENH-M37-003` · P1 · Policy)

### M38 — Special education & inclusion

- **Exam readiness.** Print support plans for authorised team members and list reviews due. Give the assigned invigilator only the approved arrangements for that paper, such as large print or extra time, and track readiness. (`ENH-M38-001` · P1 · Usability)
- **Support planning.** Author plans, goals and accommodations with specialist review. Where permitted, offer guardian review and sign-off for their own child. (`ENH-M38-002` · P1 · Policy)
- **Temporary arrangements.** Allow an Inclusion Lead or Principal to authorise temporary adjustments pending evaluation. Show staff the arrangement in M20, M21 and M33 without clinical details. (`ENH-M38-003` · P1 · Workflow)
- **Goal suggestions.** Offer specialist-reviewed drafts using permitted, redacted inputs only. Keep sealed and clinical material out of model requests. (`ENH-M38-004` · P3 · AI)

### M39 — Library

- **Collection management.** Import by ISBN or Excel, print spine labels and overdue lists, and scan shelves to find misplaced copies. Offer a returned book to the next person in the queue with a collection deadline. (`ENH-M39-001` · P1 · Data)
- **Circulation.** Support handheld or webcam barcode scans for offline issue and return, class book boxes, acquisition requests and reading-level and language search. (`ENH-M39-002` · P1 · Workflow)
- **Loan policies.** Configure loans, renewals and fines. Audit Head Librarian exceptions for thesis loans, fine waivers or lost copies. Link eligible payments to M18/M56 receipts. (`ENH-M39-003` · P1 · Policy)

### M40 — Coaching & test prep

- **Test results.** Import OMR results and flag faint or multiple answers for a second check. Produce staff rank lists and private parent reports showing each learner's topic progress across comparable mock tests. (`ENH-M40-001` · P1 · Data)
- **Test series.** Create series on screen, compare pacing by question and maintain a personal revision notebook of missed questions. (`ENH-M40-002` · P1 · Setup)
- **Family access.** Subject to a D107 permission decision, allow scoped learner and guardian access for photo-based questions and permitted progress reports. (`ENH-M40-003` · P2 · Policy)

### M41 — Courses, sessions & packages

- **Package setup.** Create courses, session packs and sessions. Show places left and renewals due. For a missed class, offer make-ups with space before the pack expires and flag learners with no suitable date. (`ENH-M41-001` · P1 · Workflow)
- **Booking policies.** Configure cancellations, waitlists, trial conversion and slot offers. Let an Academy Manager approve illness credits, a pack extension, an extra trial or a place within safe capacity. (`ENH-M41-002` · P1 · Policy)
- **Self-booking.** Subject to D108 approval, verify learner or guardian access and remaining credits before reservation. (`ENH-M41-003` · P2 · Policy)
- **Instructor records.** Feed verified instructor session logs into M48 for payroll review and reconcile cancellations. (`ENH-M41-004` · P2 · Integration)
- **Practice feedback.** Accept authorised audio or video submissions and offer human-reviewed feedback, with an optional evaluated AI draft. (`ENH-M41-005` · P3 · AI)

### M42 — Higher-ed academics

- **Degree audit.** Add a printable degree audit and elective list. Let registrars try ranked choices against credits, seats and timetable clashes. When a place opens, show the next eligible learner and any clash with an existing booking. (`ENH-M42-001` · P1 · Usability)
- **Academic rules.** Create credit rules, registration windows and audits. Let a Dean or Registrar approve a documented load, prerequisite, late registration or course-substitution exception. (`ENH-M42-002` · P1 · Setup)
- **Elective registration.** Subject to D109 approval, let eligible students choose electives with live checks for prerequisites, incompatible sessions, seat limits and credits. (`ENH-M42-003` · P2 · Policy)
- **Thesis milestones.** Route each milestone for supervisor and authorised examiner sign-off with an auditable result. (`ENH-M42-004` · P1 · Workflow)

### M43 — Online academy store

- **Product fulfilment.** Create products and track sales and renewals. Link stock to available course seats, release expired checkout reservations and flag paid orders that still lack enrolment. (`ENH-M43-001` · P1 · Workflow)
- **Storefront.** Set up a public or learner storefront linked from M78, hosted payment, reviewed tax invoices, coupons, seat vouchers and self-service subscription renewal or cancellation. (`ENH-M43-002` · P2 · Integration)
- **Refunds.** Extend the current full demo refund flow only after a decision on D110. Preview partial or late goodwill refunds and document separately authorised complimentary enrolments. (`ENH-M43-003` · P2 · Policy)

### M44 — Surveys & feedback

- **Survey setup.** Create surveys and print result reports. Preview branching questions and translations. Withhold small anonymous groups and comparisons that could reveal one respondent. (`ENH-M44-001` · P1 · Policy)
- **Survey lifecycle.** Edit, open and close surveys. Schedule end-of-course feedback and remind only non-respondents using the separate answered marker. Never join it to answers. (`ENH-M44-002` · P1 · Workflow)
- **Trend comparisons.** Compare equivalent terms and suppress comparisons that could identify individuals. (`ENH-M44-003` · P1 · Data)

### M45 — Credentials & badges

- **Corrections.** Print certificates and let recipients request a name correction. Link a replacement to the old credential so someone checking an earlier copy knows it has been replaced. (`ENH-M45-001` · P1 · Workflow)
- **Credential templates.** Configure criteria and expiry, preview a graduating cohort and issue verified PDF credentials with QR checks in bulk. (`ENH-M45-002` · P1 · Setup)
- **Portable credentials.** Offer Open Badges 3.0 or W3C JSON-LD exports and recipient-controlled verification links with revocation checks. (`ENH-M45-003` · P2 · Integration)

### M46 — Learning analytics & early warning

- **Intervention follow-up.** Record a meeting summary, agreed actions, responsible staff and review date. At follow-up, show what changed since the meeting and let staff close a concern with a reason. (`ENH-M46-001` · P1 · Workflow)
- **Early warnings.** Use transparent attendance, missed work and grade triggers without AI. Compare cohorts and anonymised intervention outcomes without ranking individuals. (`ENH-M46-002` · P1 · Data)

### M91 — Media, portfolios & learning evidence

- **Portfolio book.** Make a portfolio book by term or milestone. Let learners choose evidence and add reflections. Recheck consent at export and tell staff which items need replacing before printing. (`ENH-M91-001` · P1 · Usability)
- **Evidence management.** Create portfolio entries on screen, upload event albums in bulk and tag learners under current consent. Preview archive rules for originals and recheck clearance at PDF generation. (`ENH-M91-002` · P1 · Workflow)

## 5. People, finance and operations

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-5--people-finance-and-operations)

### M47 — HR & recruitment

- **Staff records.** Create staff records and print staff lists, offers, appointment and experience letters. Flag expiring documents and show which new starters still need an account, equipment or timetable. (`ENH-M47-001` · P0 · Workflow)
- **Recruitment.** Create positions, job posts, public applications through M78, onboarding checklists and structured interview scorecards. Preserve restricted hiring data. (`ENH-M47-002` · P1 · Workflow)
- **Clearance checks.** Track renewal and expiry of required background and safeguarding checks. For a provisional start permit only explicitly authorised duties, with supervisor, expiry and enforced access limits. Exclude all uncleared duties. (`ENH-M47-003` · P1 · Policy)
- **Employee exit.** Coordinate M47–M51, M02 and M57. Assign a successor, hand over approvals and classes, recover assets, settle pay, revoke sessions and access on the effective date and flag outstanding steps. Access revocation must not wait for final settlement. (`ENH-M47-004` · P1 · Workflow)

### M48 — Payroll

- **Payroll checks.** Produce salary registers, department costs and PF, ESI and tax files where applicable. Compare the draft with last month and trace changes to approved working days, overtime and adjustments before sign-off. (`ENH-M48-001` · P1 · Usability)
- **Payroll setup.** Create structures and runs, staff tax declarations and expense claims. Reconcile verified visiting-faculty and hourly work from M16/M41 with M49 attendance. (`ENH-M48-002` · P1 · Workflow)
- **Settlement.** Route final pay, off-cycle changes and loss-of-pay adjustments to Finance. Resolve all critical flags before approval and pass a balanced draft journal to M19. (`ENH-M48-003` · P1 · Policy)
- **Bank files.** Separate preparation and approval of regional payment files such as NEFT, SEPA or ACH. Follow existing account masking and approved export limits. (`ENH-M48-004` · P2 · Integration)

### M49 — Staff attendance & leave

- **Shift processing.** Create shifts and leave types. Produce monthly muster rolls, leave cards and overtime summaries. Match arrivals to overnight shifts, holidays and approved leave before sending confirmed working days to payroll. (`ENH-M49-001` · P1 · Workflow)
- **Attendance policies.** Configure shift and leave rules, missed punches, field duties, compensatory leave, overlap calendars and restricted medical uploads. Review negative leave and cap exceptions with HR. (`ENH-M49-002` · P1 · Policy)
- **Location checks.** Allow an approved advisory or enforced check at clock-in, with a documented field-duty alternative. Never retain continuous person location. (`ENH-M49-003` · P2 · Policy)

### M50 — Appraisal & development

- **Appraisal evidence.** Print appraisal forms and carry agreed goals into the next review. Let staff attach evidence, request feedback and see which training or observation is still due. (`ENH-M50-001` · P1 · Usability)
- **Review cycles.** Create cycles, rubrics and courses. Allow scoped peer or 360-degree feedback and reassign conflicted reviewers. (`ENH-M50-002` · P1 · Setup)
- **Required training.** Track safeguarding, first aid, fire safety and privacy training with renewal alerts and departmental completion. Flag missing qualifications before reassignment. (`ENH-M50-003` · P1 · Policy)

### M51 — Substitute & cover

- **Daily cover.** Turn approved leave into periods needing cover, skipping holidays and moved lessons. Print the day's cover sheet. Give substitutes the room, lesson plan and roll call for their assigned period only, keeping leave details private. (`ENH-M51-001` · P1 · Workflow)
- **Teaching handover.** Let the substitute record where teaching stopped and what needs follow-up. Show the note to the regular teacher on return. (`ENH-M51-002` · P1 · Workflow)
- **Fair cover.** Rank available qualified staff by subject and workload. Record temporary fairness exceptions and credit the affected teacher in later allocations. (`ENH-M51-003` · P1 · Policy)
- **Substitute pool.** Verify external staff through M47 before assigning cover. Grant portal and roll access only for the booked work and expire it automatically. (`ENH-M51-004` · P2 · Workflow)

### M57 — Inventory & assets

- **Stock planning.** Print barcode labels and stock registers. Flag low stock after allowing for reservations and incoming orders. Suggest a transfer from another storeroom before starting a purchase. (`ENH-M57-001` · P1 · Usability)
- **Inventory entry.** Create items, stores and assets. Use offline barcode or QR counts for authorised stock audits and reconcile discrepancies once. (`ENH-M57-002` · P1 · Workflow)
- **Custody and renewal.** Record digital custody sign-off, check return at M47 exit and warn before warranties, insurance or maintenance contracts expire. (`ENH-M57-003` · P1 · Workflow)

### M58 — Procurement & vendors

- **Procurement checks.** Compare quotes including delivery, tax and expected arrival. Print purchase orders and track partial deliveries. Flag invoiced quantities above what the store actually received. (`ENH-M58-001` · P1 · Data)
- **Supplier setup.** Onboard vendors and track delivery performance. Check the M19 budget before requisition approval. (`ENH-M58-002` · P1 · Setup)
- **Purchase approvals.** Route by value and quote thresholds. Require documented Finance or committee approval for permitted single-source or small matching variances. Keep original snapshots. (`ENH-M58-003` · P1 · Policy)
- **Bill reconciliation.** Create goods-return debit notes and send matched bills to M19 for review once. (`ENH-M58-004` · P1 · Workflow)

### M59 — Facilities & bookings

- **Room closure.** Print work orders with a room code and equipment tag. When a room closes for repair, find affected lessons, exams and bookings and suggest available alternatives. (`ENH-M59-001` · P1 · Recovery)
- **Recurring bookings.** Check every occurrence against timetable, exam and maintenance closures. Link authorised external hire to M18 billing and M60 visits. (`ENH-M59-002` · P1 · Workflow)
- **Maintenance.** Generate scheduled work orders and attach before-and-after evidence to a repair with restricted file access. (`ENH-M59-003` · P1 · Workflow)

### M63 — Grievances & service desk

- **Linked work orders.** Link repeat faults to the original work order. Highlight overdue repairs and let the requester confirm a fix or reopen the same ticket. Keep confidential grievance details out of shared maintenance views. (`ENH-M63-001` · P1 · Workflow)
- **Anonymous follow-up.** Give anonymous reporters a private follow-up method for investigator questions and outcomes. Keep the reporter unlinked and exclude the accused from access. (`ENH-M63-002` · P1 · Policy)
- **Service catalogue.** Route requests by service, escalate missed targets and collect post-resolution feedback without exposing grievances. (`ENH-M63-003` · P1 · Workflow)

### M71 — Research & grants

- **Grant monitoring.** Track grant milestones, spending deadlines and ethics approval renewals together. Flag planned work beyond the approval dates and prepare a sponsor report with supporting expenditure. (`ENH-M71-001` · P2 · Workflow)
- **Research evidence.** Track grants, spending rates, publications, patents and ethics documents. Import DOI or ORCID metadata and link verified outputs to M72. (`ENH-M71-002` · P2 · Integration)

### M72 — Accreditation & inspection

- **Self-study.** Build a self-study report from approved evidence. Show gaps, expired items and responsible departments. When one document supports several criteria, list every place that needs a new version. (`ENH-M72-001` · P2 · Workflow)
- **Evidence collection.** Author or import frameworks, collect approved aggregate metrics from enabled modules and attach reviewed PDF evidence without personal data. (`ENH-M72-002` · P2 · Data)
- **Inspector access.** Open a time-limited, watermarked read-only room for verified inspectors. Audit views and expire access automatically. (`ENH-M72-003` · P2 · Policy)

### M87 — Scholarships, financial aid & sponsorships

- **Award reconciliation.** Print award letters, sponsor reports and budget used. Show whether each award reached the intended invoice and flag a renewal that would exceed the remaining fund. (`ENH-M87-001` · P1 · Usability)
- **Aid setup.** Create programmes, sponsors and awards on screen. Allow blind committee scoring and reconcile each confirmed credit against its M18 invoice. (`ENH-M87-002` · P1 · Workflow)
- **Renewal decisions.** Check attendance and marks before billing. A committee or Principal may grant a documented hardship term with an end date. Keep a human decision. (`ENH-M87-003` · P1 · Policy)

### M88 — Digital archive, retention & statutory returns

- **Return preparation.** Prepare UDISE+ and AISHE files for staff to review and submit. Compare totals with the last return, trace discrepancies to source records and retain the submitted version alongside later corrections. (`ENH-M88-001` · P2 · Data)
- **Archive files.** Verify uploaded files and permit controlled download from the append-only archive. Preserve previous versions, holds and integrity checks. (`ENH-M88-002` · P2 · Policy)
- **Additional returns.** Evaluate jurisdiction-specific packs such as APAAR, DfE Census, IPEDS and KHDA only against verified requirements. Flag missing data early and retain human review before submission. (`ENH-M88-003` · P3 · Integration)

### M89 — Laboratory, workshop & equipment

- **Equipment checks.** Print the lab register and scan equipment before a practical. Flag overdue calibration or an unresolved fault, then find affected bookings and suitable replacement equipment. (`ENH-M89-001` · P1 · Usability)
- **Lab setup.** Author safety checks, calibration and chemical logs. Attach safety data sheets and flag expiry, unsafe storage combinations and overdue checks. (`ENH-M89-002` · P1 · Setup)
- **Practical access.** Verify induction before booking or practical work. Accept only documented equivalent training or eligible non-hazardous demonstrations. Keep mandatory hazard controls. (`ENH-M89-003` · P1 · Policy)

### M90 — Governance, boards & policies

- **Meeting actions.** Print agendas and minutes. Carry each approved resolution into a list of actions with owners and dates. Bring unresolved items into the next meeting with the original decision attached. (`ENH-M90-001` · P1 · Workflow)
- **Policy governance.** Draft policies, compare versions and track acknowledgements. Log quorum and conflicts in watermarked board packs. Require ratification and an expiry for an authorised interim policy. (`ENH-M90-002` · P1 · Policy)
- **Compliance calendar.** Track affiliation, fire, building, food-service and insurance renewals with named owners, evidence and reminders. (`ENH-M90-003` · P1 · Workflow)

## 6. Campus life and services

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-6--campus-life-and-services)

### M52 — Transport

- **Trip creation.** Add trip creation on screen and through the API. Generate daily trips from the school calendar, skipping closures. Assign a spare bus and driver for one day. Check capacity and flag learners missing from the replacement trip. (`ENH-M52-001` · P1 · Workflow)
- **Vehicle tracking.** Let staff register GPS trackers on screen alongside the command-line option. Let the admin choose where each bus position comes from: a fitted tracker, a GPS company's feed, the driver's phone or another staff phone on the bus (Owner, 2026-12-24). Set a main source and a backup, switch when one goes silent and show which one is in use. A phone sends its position only while the trip is running and shows the driver that it is on. Building this changes D303, which allows only fitted trackers today. Give the office a live bus map, stop arrival estimates, trip replay and alerts for delays, overspeed, off-route travel or a silent tracker. (`ENH-M52-002` · P1 · Integration)
- **Family tracking.** Show guardians only their own child's bus during its trip. Offer “Boarded”, “Reached school” and “Got off” messages. Show the last update time when the signal drops. (`ENH-M52-003` · P1 · Usability)
- **Driver readiness.** Give drivers today's trips, ordered stops and an offline checklist. Add SOS with a clear delivery status and a call option if the message cannot go through. (`ENH-M52-004` · P1 · Recovery)
- **Boarding reconciliation.** Preserve existing offline card, QR and tap scans. Suggest M17 attendance for teacher confirmation, flag remaining riders and require the crew to confirm an empty vehicle after inspection. (`ENH-M52-005` · P1 · Data)
- **Pickup handover.** Track acknowledgements of M25 pickup changes by bus and gate staff. If a device is offline or the child has boarded, prompt staff to call each other before handover. (`ENH-M52-006` · P1 · Workflow)
- **Breakdown transfer.** Link a replacement vehicle and crew to the original trip. Check capacity and eligibility, reconcile each boarding and transfer, flag missing or duplicate riders and update affected families once. Preserve both manifests through an outage. (`ENH-M52-007` · P1 · Workflow)
- **Fleet records.** Log fuel, distance and servicing. Remind managers about expiring documents. Print bus passes, route lists and trip sheets as PDFs. (`ENH-M52-008` · P1 · Workflow)
- **Seats and fees.** Manage full-bus waitlists. Map route zones to M18 charges and preview mid-term pro-rating before billing. (`ENH-M52-009` · P1 · Workflow)
- **Pre-trip checks.** Record the permitted offline safety checklist before departure and route outstanding defects to maintenance. (`ENH-M52-010` · P1 · Policy)
- **Bus attendance takers.** For each bus and trip, name who may take attendance: driver, cleaner or attendant, or a teacher travelling on it. Each can mark only that bus, on that day, with a backup person if one is absent. Everyone shares one list, so a learner is not marked twice, and each mark shows who made it. Works offline. Today only the Owner and Administrator roles can record boarding. (`ENH-M52-011` · P1 · Workflow)
- **Student bus leader.** Let the school choose a trusted student to take attendance on their own bus. The leader sees only names, stops and boarded or got off, never phone numbers, addresses, health or pickup details. The list counts only after a staff member on the bus confirms it (Owner, 2026-12-24). Only staff confirm that the bus is empty or hand over a child. The school can switch this off, set a minimum age and end the duty at any time. Building it needs a new student right, because only staff can record boarding today. (`ENH-M52-012` · P1 · Policy)
- **Long journeys.** Plan rest stops, meal stops and a relief driver for long or night travel. Set driving hours only from a verified local rule. For a hired bus, record the vehicle, its papers and the driver's contact before departure. Hired crew see no learner list. School staff take the attendance. (`ENH-M52-013` · P1 · Workflow)
- **Stop locations.** Let staff set each bus stop's location on a map, or type it when the map is unavailable. Today the route screen asks only for a name and a time and saves a new stop at 0, 0, so “near stop” and arrival times are wrong. List stops without a location and leave them out of both until it is set. (`ENH-M52-014` · P1 · Setup)

### M53 — Hostel & boarding

- **Hostel reconciliation.** Print room lists and mess bills. Compare approved out-passes, gate returns and evening roll call. Show overdue residents first and flag a return logged at the gate but missing from the hostel register. (`ENH-M53-001` · P1 · Data)
- **Room handover.** Compare move-in and move-out inspections, attach evidence of damage and settle deposits with a reviewable statement. Maintain dated room swaps and temporary accommodation. (`ENH-M53-002` · P1 · Workflow)
- **Vacation checkout.** Record departure, expected return and actual return. Reconcile gate and hostel records, alert on missing confirmations and adjust M54 meal planning. (`ENH-M53-003` · P1 · Workflow)
- **Hostel visitors.** Record common-room visits for authorised staff under the normal gate and retention rules. (`ENH-M53-004` · P1 · Workflow)
- **Out-pass verification.** Keep guardian approval for minors and unknown ages. A proposed telephone alternative for a guardian without app access must verify the guardian through an approved channel and record actual consent online before staff approval. Recheck collector rights and court restrictions. One-night curfew changes are separate. (`ENH-M53-005` · P1 · Policy)

### M54 — Canteen & meal plans

- **Meal reconciliation.** Forecast portions from pre-orders and expected attendance. Record leftovers by dish, print receipts at the counter and compare meals prepared, served and left at day close. (`ENH-M54-001` · P1 · Workflow)
- **Menu planning.** Reuse weekly menus, set cutoffs per service and display dietary preferences separately from verified allergy checks. (`ENH-M54-002` · P1 · Setup)
- **Allergy safeguards.** Strengthen the [current till override](guides/api/campus-life/m54.md). **Anaphylaxis is a mandatory block with no override.** Only explicitly eligible mild or moderate flags may enter a nurse or guardian confirmation workflow under the institution’s approved policy, with evidence and a reason. Block severe or unknown cases. Recheck pre-orders, substitutions, collection and sales, including offline. Stale or unavailable information cannot grant clearance. Keep diagnoses private. (`ENH-M54-003` · P0 · Policy)

### M55 — Campus store

- **Uniform exchange.** Reserve uniform sizes for collection and offer exchanges against the original receipt. Print till receipts and reconcile sales, exchanges and stock at day close, including late offline sales. (`ENH-M55-001` · P1 · Workflow)
- **School kits.** Bundle books and uniforms by grade and house. Capture sizes through pre-orders and send replenishment needs to M57. (`ENH-M55-002` · P1 · Workflow)
- **Return exceptions.** Require Store Manager approval for eligible late or no-receipt exchanges. Reconcile payment and stock movements against the original sale where available. (`ENH-M55-003` · P1 · Policy)

### M56 — Campus card & wallet

- **Wallet reconciliation.** Let families choose low-balance alerts and download statements. Print receipts and reconcile wallet entries against canteen and store totals at day close. Show disputed charges and linked refunds together. (`ENH-M56-001` · P1 · Data)
- **Lost cards.** Block the old card immediately, issue one replacement against the same wallet and preserve balance and history. Flag late offline charges for reconciliation. (`ENH-M56-002` · P1 · Recovery)
- **Spending controls.** Let guardians set permitted categories and daily or weekly limits within institutional bounds. Apply them consistently to M54 and M55. (`ENH-M56-003` · P1 · Policy)
- **Disputed charges.** Open a dispute against a specific transaction. Track evidence, review, decision and any linked refund without editing the ledger. (`ENH-M56-004` · P1 · Recovery)
- **Top-ups.** Offer hosted payments and explicitly authorised, capped auto-reload. Reconcile retries and allow withdrawal of the mandate. (`ENH-M56-005` · P2 · Integration)
- **Meal assistance.** Provide a separately funded, one-time meal allowance with approval and guardian notification. Preserve allergy checks, card blocks and wallet limits. (`ENH-M56-006` · P1 · Workflow)
- **Card lifecycle.** Link bulk card printing to M23. Reconcile transfers and refunds at year-end or through the M13 exit checklist. (`ENH-M56-007` · P1 · Workflow)

### M60 — Visitor & gate

- **Gate desk.** Show authorised desk staff who is inside, waiting or refused entry. Print late slips and export the gate register as PDF or Excel. (`ENH-M60-001` · P1 · Usability)
- **Attendance readers.** Accept only authorised attendance check results through a dedicated integration. Keep templates outside the platform and M80 door events anonymous. A scan grants no release authority. (`ENH-M60-002` · P1 · Policy)
- **Pickup verification.** Flag departures without an out-pass, arrivals missing from class and children still waiting after collection time. At pickup, staff verify current rights and restrictions and record who collected the child. A request or scan alone cannot release a child. (`ENH-M60-003` · P1 · Policy)
- **Multiple gates.** Coordinate a single collection record per learner and event across gates. Flag a second attempt, show stale gate status and require the approved contingency procedure if prior handover cannot be verified. Reconcile offline conflicts. (`ENH-M60-004` · P1 · Recovery)
- **Sibling collection.** Group siblings for collection while checking current rights, restrictions and handover individually. A refusal for one child remains effective. (`ENH-M60-005` · P1 · Workflow)
- **Visitor flows.** Request host confirmation, issue single-use QR passes, flag overstays and separate parcels from recurring contractor visits linked to M59. (`ENH-M60-006` · P1 · Workflow)
- **Unscheduled entry.** Allow the Security Head or Principal to review an unplanned inspector visit or formally lift a discretionary ban with evidence. This grants no pickup rights. (`ENH-M60-007` · P1 · Policy)

### M61 — Health centre

- **Health handover.** Give named health staff visit slips, health cards and vaccination lists. Show pending follow-ups at shift change and let staff confirm handover. Keep private notes off general attendance screens. (`ENH-M61-001` · P1 · Usability)
- **Clinic supplies.** Track stock and stored rescue medicines, configure expiry alerts and show scheduled doses to authorised staff. Keep any aggregate illness alerts restricted and suppress identifying groups. (`ENH-M61-002` · P1 · Workflow)
- **Emergency documentation.** Let authorised health staff record an incident, responsible clinician, applicable authority, actions and permitted notifications. Documentation never creates consent or authorises treatment. Keep the [current medication-order checks](guides/api/campus-life/m61.md). A separate standing-order proposal needs institution-approved clinical and jurisdictional review. (`ENH-M61-003` · P1 · Policy)

### M62 — Wellbeing, behaviour & safeguarding

- **Confidential handover.** Give authorised case workers a confidential handover with the next review date and a named backup. Require acknowledgement when responsibility changes. Keep case details out of ordinary notifications. (`ENH-M62-001` · P1 · Workflow)
- **Concern intake.** Offer staff a one-way reporting form routed to the designated lead without case-file access. Allow an authorised safeguarding lead to reopen a case on new evidence with audit. (`ENH-M62-002` · P1 · Policy)
- **Positive feedback.** Show approved commendations in M25 without exposing confidential pastoral records or case status. (`ENH-M62-003` · P1 · Policy)
- **Agency disclosure.** Require a verified basis and a named authorised recipient for a restricted, audited case disclosure. Keep sealed details out of general reports and notifications. (`ENH-M62-004` · P2 · Policy)
- **Risk signal limits.** Require a current reviewed privacy impact assessment and explicit opt-in. Use only attendance, points and incident counts, never case files. Disable use when prerequisites lapse. A trained person records each decision. (`ENH-M62-005` · P1 · Policy)

### M64 — Events, clubs & activities

- **Event registration.** Issue event tickets and participation certificates. Track missing consents, offer cancelled places to the waiting list and flag overlapping activities before a learner signs up. (`ENH-M64-001` · P1 · Workflow)
- **Club allocation.** Allocate ranked term choices, capture permitted offline attendance and credit only verified hours and roles to portfolios. (`ENH-M64-002` · P1 · Workflow)

### M65 — Sports & athletics

- **Fixture planning.** Check fixture clashes with exams, travel and other teams. Show coaches missing permissions, prepare match-day rosters and print certificates from confirmed results. (`ENH-M65-001` · P1 · Workflow)
- **Athlete eligibility.** Check only a permitted clearance flag. Require consent and joint Sports Director and Academic Head approval for an eligible age-group change or a test clash with a make-up. Keep binding restrictions. (`ENH-M65-002` · P1 · Policy)
- **Sports day.** Run heats and tournament brackets, post verified points to M64 and track team kit loans and returns. (`ENH-M65-003` · P1 · Workflow)

### M66 — Trips & consent

- **Consent reconciliation.** List missing consents by trip version. When the itinerary changes, show guardians what changed before asking again. Compare departure, stop and return counts and flag unresolved differences. (`ENH-M66-001` · P1 · Data)
- **Trip readiness.** Check risk approval, current consent, payments, staffing and permitted offline contacts. Keep restricted medical summaries online. Send one-way arrival and departure updates to participating families. (`ENH-M66-002` · P1 · Workflow)
- **Trip delays.** Record an approved minor delay only when the approved itinerary version is unchanged. Require new consent for a changed version. (`ENH-M66-003` · P1 · Policy)
- **Journey attendance points.** Plan every count before the trip: leaving school, getting on the bus, each rest or meal stop, reaching the place, each activity, starting back and reaching school. Show expected, present and missing at each point, for learners, staff and helpers. The bus leaves only when the count matches, or the leader records why and who stays behind. Works offline for the whole journey, with a printed list as backup. Record the place name, never a learner's location. (`ENH-M66-004` · P1 · Workflow)
- **Buses and groups.** Give each learner a bus and a small group with a named staff member. Count by bus and by group, and show one total to the leader. Record a change of bus or group before leaving, so nobody is counted twice or missed. A student bus leader may help under M52-012, and staff confirm. (`ENH-M66-005` · P1 · Workflow)
- **Overnight stays.** Keep a room list, a night check and a morning check for each day, with the staff on night duty. Record room changes. Show the list only to trip staff. (`ENH-M66-006` · P1 · Workflow)
- **Joining and leaving on the way.** Record a learner who joins at the place, goes home early or goes to hospital with a staff member. Later counts then expect the right number. Staff check the collector's identity, pickup rights and court restrictions before any handover. (`ENH-M66-007` · P1 · Policy)
- **Missing learner.** When a count is short, show who is missing, the last confirmed point and time, and who counted. Give staff the agreed steps and call list, and start an M85 emergency if the learner is not found in the set time. A named staff member calls the family. (`ENH-M66-008` · P1 · Recovery)
- **Other occasions.** Use the same journey attendance for away matches (M65), outside events and competitions (M64), camps, industrial visits and exams at another centre. Offer trips to every institution type (Owner, 2026-12-24). Today M66 serves early years and schools only, so the module catalogue changes when this is built. Adult learners give their own consent; minors still need a guardian's. Approved days away reach class attendance as suggestions under M17-007. (`ENH-M66-009` · P1 · Workflow)

### M67 — Placement & careers

- **Placement drives.** Print placement drive lists and let learners track application stages. Flag interview clashes with exams and offer alternative slots without disclosing other applicants' details. (`ENH-M67-001` · P1 · Workflow)
- **Placement eligibility.** Keep programme checks until an approved change to D251. Evaluate optional M20/M42 criteria, offer caps, recruiter-agreed exceptions, second offers and reopening a drive with human selection. (`ENH-M67-002` · P2 · Policy)
- **Recruiter access.** Subject to separate approval, share only authorised shortlisted résumés with verified recruiters through expiring links. Collect round feedback and publish aggregate placement statistics. (`ENH-M67-003` · P2 · Policy)

### M68 — Internships & apprenticeships

- **Logbook review.** Print internship logbooks and compare signed hours with programme requirements. Highlight missed supervisor sign-offs and overlapping shifts before the final review. (`ENH-M68-001` · P1 · Data)
- **Supervisor sign-off.** Subject to D204 approval, give verified workplace supervisors expiring access to sign hours and provide reviews within their assignment. (`ENH-M68-002` · P2 · Policy)
- **Host changes.** Record site visits and agreements, flag missing logs and route late entries, alternative capstone hours and host transfers to a mentor or department head for documented review. (`ENH-M68-003` · P1 · Workflow)

### M69 — International & mobility

- **Exchange planning.** Track visa and document expiry against travel and term dates. Let advisers preview how proposed exchange subjects count towards the degree before the learner accepts a place. (`ENH-M69-001` · P1 · Workflow)
- **International requirements.** Use verified jurisdiction packs for attendance, registration and visa-condition reminders. Track arrival checklists and inbound and outbound places. Academic exceptions for credits or reduced loads cannot change external conditions. (`ENH-M69-002` · P2 · Policy)

### M70 — Alumni & fundraising

- **Alumni verification.** Invite graduates from M86. Verify older batches against available historical evidence with staff review, then issue a membership card. Keep contact, directory, mentoring and fundraising consent separate. (`ENH-M70-001` · P1 · Workflow)
- **Long-term document access.** Let verified alumni retain access to eligible academic records through a recoverable account after student sign-in ends. Recheck identity, entitlement, record retention and replacement status on each request. (`ENH-M70-002` · P1 · Policy)
- **Directory and chapters.** Offer an opt-in directory by batch, programme, city and country. Let members join local chapters and contact each other through the portal without exposing phone numbers. (`ENH-M70-003` · P1 · Workflow)
- **Reunions.** Add batch invitations, guest counts, RSVPs, waiting lists and check-in to alumni events. Ask separately before publishing a reunion photo. (`ENH-M70-004` · P1 · Workflow)
- **Mentoring and careers.** Match volunteers by subject, industry and availability. Route job referrals and internships through M67 and M68. Keep mentoring for minors staff-supervised. (`ENH-M70-005` · P1 · Workflow)
- **Alumni stories.** Let graduates submit a career update or success story, approve the final wording and choose where it may appear. Offer a way to withdraw it. (`ENH-M70-006` · P1 · Workflow)
- **Giving back.** Print donation receipts, track scholarship sponsorships with M87 and show donors how funds were used in aggregate. Respect anonymous gifts and link refunds to corrected receipts. (`ENH-M70-007` · P1 · Workflow)
- **Pledges and receipts.** Track instalments, reminders and employer gift matching. Issue receipts under verified regional rules. Require documented authority within the donor’s terms before reallocating restricted funds. (`ENH-M70-008` · P2 · Workflow)

### M85 — Emergency, safety & crisis management

- **Drill review.** Put missing people first during a drill and show the last confirmed roll call for each group. Flag conflicting counts from different assembly points. Print a drill report with timings, unresolved issues and a follow-up owner. (`ENH-M85-001` · P1 · Workflow)
- **Offline muster.** Prepare a minimal encrypted, dated snapshot on registered devices from classes, visitors and M66 trips. Show last update and gaps, restrict access and reconcile changes after reconnection. (`ENH-M85-002` · P1 · Recovery)
- **Incident communication.** Include silent lockdown instructions and two-way status checks for eligible learners and staff. Track delivery separately from acknowledgement and keep a reviewed drill history. (`ENH-M85-003` · P1 · Recovery)
- **Reunification contingency.** Keep the [existing authorised collector checks](guides/api/campus-life/m85.md). When pickup data is missing, flag an unresolved handover and escalate for independent verification under a formally approved procedure. Preserve court blocks, require human confirmation, record the decision and reconcile every handover. No blanket emergency release. (`ENH-M85-004` · P1 · Policy)

## 7. Enterprise and ecosystem

[Policy and prerequisites for this area](POLICY-AND-OVERRIDES.md#area-7--enterprise-and-ecosystem)

### M73 — Group & franchise console

- **Campus comparisons.** Compare campuses over equivalent teaching periods and generate a group report pack. Explain gaps in coverage and suppress small groups and totals that could identify individuals. (`ENH-M73-001` · P2 · Data)
- **Group policies.** Author shared catalogues, settings and franchise terms. Compare inherited values, local changes and approved exceptions by institution, with dates, owners and lock status. (`ENH-M73-002` · P2 · Policy)
- **Inter-campus transfers.** Coordinate approved M13 and M47 moves with separate source and destination checks. Keep personal records outside the aggregate group console. (`ENH-M73-003` · P2 · Workflow)
- **Royalty reconciliation.** Compare confirmed aggregate fee collections to statements. Issue formal replacements for approved deferrals or waivers. (`ENH-M73-004` · P2 · Data)

### M74 — BI & reporting

- **Report exports.** Extend scheduled reports beyond the four current sources with library circulation, transport punctuality and assessment completion. Add a consistent **Export** action on permitted lists for Excel, CSV, PDF and print. Recheck access when the file is created and downloaded. (`ENH-M74-001` · P0 · Usability)
- **Report analysis.** Add trends, comparisons and heat maps. Open a number to see the permitted rows behind it and export the same filtered list. Show the last refresh and warn when a period is incomplete. (`ENH-M74-002` · P1 · Data)
- **Scheduled reporting.** Create institution-type starter packs and authorised threshold alerts. Recheck current viewer rights at delivery and explain incomplete periods. (`ENH-M74-003` · P2 · Data)
- **External BI.** Evaluate approved CSV or Parquet exports for external tools. Retain row restrictions, export safeguards and the exclusion of sealed fields. (`ENH-M74-004` · P3 · Integration)

### M75 — Integrations hub & public API

- **Connector setup.** Let admins choose a connector, enter settings, test with sample data and switch it on. Cover school software, payments, SMS, WhatsApp, email and M80 devices. (`ENH-M75-001` · P1 · Integration)
- **Connection recovery.** Show every connection's last success and alert when one goes silent. Preview what a retry would send and prevent duplicate receipts or messages. (`ENH-M75-002` · P1 · Recovery)
- **Integration mapping.** Register LTI 1.3 tools, preview field mappings and evaluate requested connectors for Google Workspace, Microsoft 365, Tally, Xero, payment, messaging and OneRoster services. (`ENH-M75-003` · P2 · Integration)
- **Webhook delivery.** Inspect failed deliveries with permitted metadata. Retry an ID-only signed event without duplicating the receiving action. (`ENH-M75-004` · P2 · Recovery)
- **Write API decision.** Keep API clients read-only under D290/D291. Consider a separate architecture and permission decision for specific audited writes with tenant scope, replay protection and no access to sealed or vault data. No administrator switch can enable this today. (`ENH-M75-005` · P3 · Policy)

### M76 — Marketplace & extension SDK

- **Upgrade permissions.** Show what changed between extension versions, including new permissions. Let admins try an update on fictional data and identify affected menus before disabling an extension. (`ENH-M76-001` · P2 · Versions)
- **Publisher review.** Accept packages for review, check contrast, texts, declared rights and compatibility and show extension health and failures. Preserve signing, isolation, read-only rights and global withdrawal. (`ENH-M76-002` · P2 · Versions)
- **Theme and language packs.** Preview reviewed marketplace packs in Campus. Validate translations, contrast and group locks before applying or restoring one. (`ENH-M76-003` · P2 · Setup)

### M77 — White-label mobile apps

- **App rehearsal.** Preview the branded app on different phone sizes and languages. Give testers a checklist for sign-in, offline use, notification links and upgrades with unsent work before store submission. (`ENH-M77-001` · P2 · Versions)
- **App maintenance.** Create store listings and localised screenshot previews. Track push certificate expiry and prompt for supported versions while preserving pending offline work. (`ENH-M77-002` · P2 · Versions)
- **Additional platforms.** Evaluate iPhone and iPad builds as a separate change to the current Android-only release process. (`ENH-M77-003` · P3 · Integration)

### M78 — Website builder

- **Publication schedule.** Schedule admissions pages to open and close with the intake. Flag broken links, outdated translations and expired notices. Preview what visitors will see on a chosen date. (`ENH-M78-001` · P1 · Workflow)
- **Site creation.** Create sites from institution-type templates. Require current media consent and alt text. Preview search visibility and accessibility before publication. (`ENH-M78-002` · P1 · Setup)
- **Public content.** Offer approved server-rendered public events, job posts, notices, course store and certificate verification without arbitrary scripts, tracking or private fields. (`ENH-M78-003` · P2 · Integration)

### M79 — Edge node

- **Outage rehearsal.** Let devices without internet connect through the campus server. Run a practice outage with sample entries and show which desks can continue, which need a fresh sign-in and what remains unsent after reconnection. (`ENH-M79-001` · P1 · Recovery)
- **Conflict resolution.** Let authorised reviewers inspect refused changes with audit and preserve the central safety record. Show disk, backup and UPS status. (`ENH-M79-002` · P1 · Recovery)
- **Campus caching.** Evaluate permission-scoped LMS downloads and videos on the campus network. Any local test-paper delivery needs separate access, timing and expiry checks. Exclude answer keys. (`ENH-M79-003` · P3 · Integration)

### M80 — Smart campus & IoT

- **Device connectors.** Prioritise confirmed hardware needs. Offer simulators and adapters for trackers, attendance readers, gates and cameras, including result-only attendance imports for existing equipment such as ZKTeco and eSSL. (`ENH-M80-001` · P1 · Integration)
- **Reader separation.** Keep generic door events anonymous and unusable for attendance. A separately authorised attendance reader may map a dated machine identifier to the right person, record the result or suggest a mark for human confirmation. The Owner approved linking a scan to a named person on 2026-12-24. It applies to attendance readers only. Ordinary door readers still never show who passed (D257). (`ENH-M80-002` · P1 · Policy)
- **Parallel trial.** Run a week alongside manual attendance without affecting pay or the register. Compare missed scans, duplicate taps and mismatches. Show scan and receipt times to catch bad clocks. (`ENH-M80-003` · P1 · Data)
- **Environmental sensors.** Route gas, water and generation meters to M81. Offer reviewed M59 tickets for air-quality or temperature alerts. (`ENH-M80-004` · P3 · Integration)
- **Device lifecycle.** Onboard approved devices in bulk, reject unauthorised messages and alert before certificate expiry. (`ENH-M80-005` · P2 · Setup)
- **Reader in-charge.** Give each attendance reader one in-charge person, who checks the scans and settles missed or wrong ones. The in-charge can hand over to another person. If the in-charge is unavailable, someone on the admin's backup list can take over. One person is in charge at a time, both and the admin are told, and every change is recorded with its time. (`ENH-M80-006` · P1 · Workflow)

### M81 — Sustainability & ESG

- **Meter checks.** Import meter files and flag gaps, duplicate readings and meter replacements. Compare usage per occupied day across terms and let facilities staff explain unusual changes before publication. (`ENH-M81-001` · P2 · Data)
- **Emission factors.** Publish citable, verified regional factors with source years. Compare reduction targets against measured evidence and show missing coverage. (`ENH-M81-002` · P2 · Data)
- **Sustainability inputs.** Import aggregate M54 waste and M52 fuel totals into drafts. Show paper use only when supported by measured data. (`ENH-M81-003` · P2 · Integration)

### M82 — Trust centre

- **Trust updates.** Let institutions subscribe to updates for their region and services. Show changes since the last trust report and warn when a certificate they rely on approaches expiry. (`ENH-M82-001` · P2 · Workflow)
- **Procurement pack.** Provide a reviewed public or recipient-restricted pack with architecture, zero-standing-access evidence, approved test summaries, agreement templates and sub-processor information. Never put confidential reports on a public link. (`ENH-M82-002` · P2 · Policy)

## Cross-cutting — Across modules

Use these shared capabilities through the owning module. An authorised action must behave consistently from a dashboard, search result, API, import or scheduled job.

- **Policy centre.** Show effective group, institution and campus settings together, with contextual links from modules. Compare versions, preview affected records, approve, schedule and roll back changes without rewriting history. (`ENH-SHARED-001` · P1 · Policy)
- **Exception requests.** Distinguish mandatory safeguards, configurable policies, approved exceptions and proof-dependent activation. Apply the [four controls](POLICY-AND-OVERRIDES.md#1-which-control-applies) and [exception workflow](POLICY-AND-OVERRIDES.md#3-exception-workflow) across modules. M02/M08 route eligible requests. Require independent online approval and scoped, expiring use. Record decisions and execution separately in M06. (`ENH-SHARED-002` · P1 · Policy)
- **Governance digest.** M28/M90 show authorised owners and boards aggregate monthly exception outcomes, recurring patterns and overdue reviews. Prevent small-group identification and disclosure of reasons or evidence. (`ENH-SHARED-003` · P1 · Policy)
- **Proof lifecycle.** Record reviewer, scope and validity. Recheck at use. When consent is withdrawn or evidence expires, stop affected features and pending jobs, notify the responsible role and require renewed proof. (`ENH-SHARED-004` · P1 · Policy)
- **Record history.** Show permitted before-and-after values, who acted, when, why and linked corrections. Keep sensitive values and reasons in authorised views, never in the audit log or a general export. (`ENH-SHARED-005` · P1 · Data)
- **Duplicate management.** Identify probable matches for human review. Preview effects on attendance, fees, marks, family rights, consent and documents. Merge with audit and allow a reviewed unmerge preserving later edits, posted entries and original IDs. Never grant access from a matching name or phone alone. (`ENH-SHARED-006` · P1 · Data)
- **Data quality.** Surface missing profiles, invalid relationships, orphan records, conflicting enrolments, inconsistent balances and unassigned work. Give each issue a responsible role, due date and verified resolution. (`ENH-SHARED-007` · P1 · Data)
- **Shared inbox.** Bring approvals, corrections, expiring evidence, exceptions and overdue tasks into M27/M28. Filter by role, urgency and campus. Open the source action under current permissions and remove completed items. (`ENH-SHARED-008` · P1 · Workflow)
- **Bulk operations.** Validate each row, preview changes and recipients, confirm scope, track progress and identify partial failures. Retry only eligible failed rows and explain whether reversal is available. (`ENH-SHARED-009` · P1 · Workflow)
- **Scheduled automation.** Configure safe routine actions and reminders with a test mode, time zone, named owner, execution log and pause control. Recheck current permissions, avoid duplicate sends and never automate required human decisions. (`ENH-SHARED-010` · P1 · Workflow)
- **Recovery centre.** Show completed, failed and uncertain steps for imports, payments, promotions and bulk jobs. Offer authorised resume, reconciliation or compensating entries with an audit trail. Never blindly repeat an uncertain payment. (`ENH-SHARED-011` · P1 · Recovery)
- **Communication choices.** Give each family separate language, permitted channels and routine frequency settings. Preview reachability and honour consent and quiet hours through M07. (`ENH-SHARED-012` · P1 · Workflow)
- **Dependency checks.** Before disabling or upgrading a module, list dependent screens, scheduled jobs, flags, integrations, open approvals and unsent records. Block unsafe changes and explain how to finish or reassign work. (`ENH-SHARED-013` · P1 · Versions)
- **Quick search.** Open a command palette for permitted modules, actions, classes, learners and invoices. Apply live scope before returning names, suggestions or counts. Exclude sealed fields and recheck on open. (`ENH-SHARED-014` · P1 · Usability)
- **Shared printing.** Use one layout service for registers, receipts, hall tickets, IDs, payslips and reports. Preview M03 stationery, M04 language, RTL, A4, Letter, receipt rolls and ID cards. Watermark drafts and sensitive copies, enforce access and recheck consent. (`ENH-SHARED-015` · P1 · Usability)
- **Keyboard entry.** Support spreadsheet-style navigation, saved filters and audited bulk actions for marks, fee entry, corrections, printing and export. Preserve visible focus and preview scope before applying. (`ENH-SHARED-016` · P1 · Usability)
- **Onboarding.** Show staff, guardians and learners a brief role-based walkthrough using the institution's terms. Provide role-filtered release notes after upgrades. (`ENH-SHARED-017` · P1 · Usability)
- **Reading preferences.** Offer optional text spacing, high contrast and reduced motion while preserving WCAG AA. Offer on-device dictation only when supported and permitted. (`ENH-SHARED-018` · P1 · Usability)
- **Regional rules.** Maintain a review queue for jurisdiction, authoritative source, applicable trigger, effective dates, reviewer and next check. Leave unverified notification deadlines, retention periods, staffing rules, filing and tax requirements unset. (`ENH-SHARED-019` · P2 · Policy)

## Proposed module — Cameras

[Proposed device controls](POLICY-AND-OVERRIDES.md#proposed-capabilities)

Approved as M92, built in Stage 10 (D346). Start with local viewing, health monitoring and incident review. Installation staff control access. Control receives no images, footage, identity data or viewing links.

- **Camera inventory.** Map building, floor, gate, classroom and vehicle cameras to local recorders through approved RTSP or ONVIF integrations. Exclude toilets, changing areas, sick rooms and counselling rooms. Keep footage and access control on the installation. (`ENH-CAM-001` · P2 · Integration)
- **Recorder health.** Show availability, last check, clock drift, recording gaps and retention against the institution's verified requirement. Alert on a covered or offline device. Do not ship an unverified fixed retention period. (`ENH-CAM-002` · P2 · Recovery)
- **Viewing access.** Limit the security wall to authorised zones. For classrooms, the admin decides who may watch, which rooms and at what hours, mostly teachers and admins (Owner, 2026-12-24). Parents, learners and support staff such as drivers and cleaners can never be chosen. Nobody can watch until the admin chooses them. Log every view, and let the admin end access at any time. Tell staff, families and learners that cameras are in use. Apply privacy masks and enforce excluded zones. (`ENH-CAM-003` · P2 · Policy)
- **Incident investigation.** Let authorised reviewers follow an M52 bus or M60 gate incident, SOS or refusal to the corresponding recorder timestamp. Warn about clock skew and require manual verification. (`ENH-CAM-004` · P3 · Workflow)
- **Evidence preservation.** Link a restricted still or local evidence reference to an incident. Require two-person clip approval, record preservation and release decisions, log every viewer and disclosure and enforce access expiry and holds. (`ENH-CAM-005` · P3 · Policy)
- **Anonymous alerts.** Offer prompts for movement after hours, crowding or a crossed boundary. Anonymous counts can prompt a teacher check only. Exclude identity matching, individual tracking, emotion inference and automatic attendance. (`ENH-CAM-006` · P3 · Integration)
- **Coverage rehearsal.** Give the security desk a test mode for checking camera coverage before a drill. Show gaps on a floor plan without recording the test. (`ENH-CAM-007` · P3 · Recovery)

## Proposed module — Campus displays & bells

[Proposed device controls](POLICY-AND-OVERRIDES.md#proposed-capabilities)

Optional concept, no module ID assigned. First evaluate it as a capability of M80 with M16, M24, M79 and M85. Consider a separate module only if fleet management and operational requirements justify it.

- **Pairing.** Pair corridor, reception, canteen, bus-bay and bell devices by building, floor and zone. Use revocable, read-only content credentials. Separate publishing rights from bell controls. Verify revocation and device health. (`ENH-DIS-001` · P3 · Integration)
- **Scheduling.** Prepare zoned playlists, multilingual banners and spoken announcements with effective and expiry times. Use M16 bell schedules with holiday, exam and early-closure changes. Permit time-limited ordinary mutes or banners only within the approver’s zones. (`ENH-DIS-002` · P3 · Workflow)
- **Public information.** Allow only reviewed public M24 notices, M54 menus, M64 events, M21 room ranges and M52 arrival bays. Exclude names, individual assignments and private fields. Expired content disappears even offline. (`ENH-DIS-003` · P3 · Policy)
- **Offline playback.** Use M79 where enabled. Rehearse network loss and power restoration. Restore the current valid schedule without replaying missed bells, stale emergency announcements or expired content. (`ENH-DIS-004` · P3 · Recovery)
- **Emergency takeover.** An active M85 emergency outranks drills, manual banners, mutes and bells. Show visual and audio instructions, track sent, delivered and acknowledged states per device, identify unreachable zones and prompt staff to use a fallback. Resume the valid schedule only after confirmed clearance. (`ENH-DIS-005` · P3 · Recovery)
- **Device testing.** Check screen, controller and speaker health, last contact and clock drift. Run a labelled drill and reconcile acknowledgements without obscuring a real incident. (`ENH-DIS-006` · P3 · Recovery)

## Proposed Control page — Module catalogue and details

Use one release train and the existing Control services. Keep the [current deployment, release and extension records](guides/api/control/nexus-control.md) and distinguish their scope from proposed per-tenant behaviour settings. Control stores commercial and technical metadata only. Institution operations, evidence and personal data stay on the installation.

- **Catalogue overview.** List M01–M91 with supported tracks, previous-track sunset, preview availability, confirmed tenant counts by version, unknown counts, extensions and aggregate error and ticket counts. List P01–P18 separately for provider staff. (`ENH-CAT-001` · P2 · Versions)
- **Module detail.** Show overview, institution types, offline level, available capabilities and licence requirements, current and previous versions, dependencies, documented extension hooks, compatibility results, quality trends, known limits, upgrades and a customer-facing and technical changelog. (`ENH-CAT-002` · P2 · Versions)
- **Customer matrix.** Filter enabled accounts by delivery model, track, support status or approaching sunset. Show pin reason code and expiry, flags, customer extensions, report date and compatibility. Link to P01 accounts, P05 licences, P08 packages and P09 tickets under existing account permissions. (`ENH-CAT-003` · P2 · Versions)
- **Compatibility preview.** Select a tenant or cohort to review blockers and affected records by count. Show required changes in dependency order and the supported recovery path before a move. Never infer activation from a licence issue. (`ENH-CAT-004` · P2 · Versions)
- **Feature flags.** Record capability, purpose, owner, scope, dependencies, default, review and retirement dates. Test both states and remove expired flags after migration. No flags may bypass entitlements, safety rules or approval gates. (`ENH-CAT-005` · P2 · Versions)
- **Request registry.** Track request ID, module, approved commercial summary, ticket or contract, decision, delivery route, responsible team, development cost, recurring maintenance, currency, renewal terms, compatible versions, upgrade impact, acceptance and retirement. Store no institution case notes or personal data. (`ENH-CAT-006` · P2 · Workflow)

### Version and compatibility rules

> **Parked.** Keeping two versions of each module means building and testing everything twice. Until paying customers need it, every customer uses the module version of their installed release. The catalogue, account and licence ideas then show releases, not tracks. M05-003, P05-003 and P07-004 wait with this section.

| Version | What it identifies |
|---|---|
| Platform release | The application and backend installed on a deployment, including its release channel and security patch level. |
| Module behaviour | The supported workflow selected for an enabled module on a tenant. Several tenants can share a release and use different supported behaviour. |
| API contract | The compatible request, response and event shapes expected by callers and integrations. |
| Database schema | The migration level shared by the deployment. A behaviour switch does not reverse migrations. |
| Extension package | A signed, reviewed package with declared hooks, permissions, supported contracts and behaviour ranges. |
| Configuration | A dated, auditable set of tenant settings, policy versions and permitted capability flags. |

- Support at most **two production behaviour tracks** per module, current (`N`) and previous (`N-1`). Preview is isolated, opt-in testing with controlled data. Stable, LTS and preview release channels remain a separate deployment choice.
- Publish sunset dates and notify affected customers. An Enterprise agreement may extend a pin only within the supported window. No indefinite third track, customer branch or customer-specific code path. Make security fixes and mandatory integrity protections available on every supported track, including signed offline bundles.
- Declare and test compatible combinations of modules that exchange data. For example, if a proposed Admissions version needs an enrolment field unavailable under the selected Learner records contract, block that combination and show the compatible upgrade order. Check Fees and Attendance consumers before moving the cohort.
- Validate contracts, migrations, P08/M76 extensions, entitlements, P05 licence, P07 blackout dates, storage, recovery readiness and offline clients. Preserve in-flight approvals, unfinished operations and unsent work. Rehearse on P17 staging, start with a limited cohort, verify outcomes and pause on unexpected failures.
- Keep schema changes additive while both supported tracks need them. Allow behaviour rollback only when stored records and pending work remain compatible. Otherwise show the tested forward fix or authorised recovery procedure. Never roll back a shared database to undo one tenant's setting.

### Self-hosted and disconnected installations

Show the **licensed track**, **recommended track**, **last reported installed release and active track**, **verification date and source**, **pending update** and **compatibility result** separately. Label stale reports with their date. Show **Unknown** without evidence and exclude unknowns from confirmed running-version counts.

A signed licence grants eligibility. The installation verifies and applies compatible changes locally through M84. Self-hosted deployments pull updates. Air-gapped sites import signed bundles and may return a customer-reviewed version report. No inbound management path, forced check-in or assumed installation. Preserve grace, read-only access and customer records when support expires.

### Customer request lifecycle

1. **Intake and feasibility.** Link a request to a module and account. Assess policy, privacy, supportability, reuse, dependency impact and cost. Record a reason and possible alternative for declined or deferred requests.
2. **Choose the delivery route.** Use M03/M04/M08 settings for branding, wording and forms. Use an entitlement or reusable feature flag for shared needs. Use a signed P08 extension through reviewed M76 hooks for unique requirements within supported permissions. If no permitted route fits, decline or seek a separate product decision.
3. **Commercial approval.** Agree scope, success criteria, one-time cost, maintenance, renewal date, support window and upgrade responsibility.
4. **Build and verify.** Review permissions, test supported tracks and affected integrations on fictional data and document recovery. Obtain customer acceptance before deployment.
5. **Operate and retire.** Record deployment confirmation, maintenance owner, next review and upgrade impact. Retire, replace or adopt a reusable capability into the standard product with a migration path.

### Decisions kept outside routine configuration

| Topic | Position until a specific decision |
|---|---|
| Child safety and emergencies | Preserve court restrictions, verified collectors, mandatory staffing limits and guardian approvals. Do not introduce a general emergency bypass. Clinical authority requires separate institutional review. |
| Quiet hours and external access | Keep the emergency-only rule, read-only API and extension boundaries. New M40–M42 self-service, M67/M68 external access and broader client rights require explicit permission review. |
| Privacy and evidence | Exclude face recognition, biometric templates, continuous person tracking, classroom viewing by anyone the admin has not chosen, and automatic marks from generic door events. |
| Statutory claims | Verify source, jurisdiction, applicability and effective date before adopting a reporting deadline, retention floor or other mandatory rule. |
| New providers and AI | Evaluate demand, measured benefit, privacy, fallback and operating cost before introducing a new adapter or model-assisted feature. |
| Classroom cameras | Decided (Owner, 2026-12-24): the admin decides who may watch and when, mostly teachers and admins. Never parents, learners or support staff such as drivers and cleaners. See CAM-003. |
| Driver's phone as tracker | Decided (Owner, 2026-12-24): yes, with other sources to choose from. D303 changes when it is built. See M52-002. |
| Named attendance readers | Decided (Owner, 2026-12-24): yes, with one in-charge person who can hand over, or be replaced when unavailable. Ordinary door events still never show who passed (D257). See M80-002 and M80-006. |
| Trips for other institution types | Decided (Owner, 2026-12-24): trips are for every institution type. See M66-009. |
