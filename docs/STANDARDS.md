# NexusCampus — Standards

> The rules that stay in force after Stages 1–7. Start here for any new module, stage or change.
> Working rules for agents are in `AGENTS.md`, requirements (G, C, O, E, A, DM, V) in `docs/REQUIREMENTS.md`.
> A `D` number is the decision a rule comes from; code and guides quote the same numbers. New decisions go in
> `docs/DECISIONS.md`; when one is settled and lasting, add its rule here. The full wording of D1–D308, with reasons,
> is in git: `git show docs-archive-stage7:docs/DECISIONS.md`.

## 1. Product and architecture
- One product for every institution type (EY, K12, HE, VOC, TP, SK, ONL, GRP), set up by type profile (D2). v1 is only the git tag `legacy-v1`; never use it (D1).
- One codebase and one release train for SaaS (shared or dedicated cell), self-hosted and hybrid; customer-specific work is configuration or an extension, never a fork (D19, D20).
- Each data region is a complete cell; the control plane only knows tenant → region (D10). First regions: AWS `ap-south-1` and `eu-central-1`; data never leaves its cell (D45).
- One PostgreSQL per cell with row-level security by `tenant_id` (D11). The backend is a modular monolith; modules talk through core interfaces or domain events (D12); splitting it into services was rejected (D183).
- Frontend: pnpm workspace with the shared packages and the apps `campus` and `control` (D5, D50). Web first, as an installable PWA (D17).
- Search and vectors use PostgreSQL only: full text, trigram and `pgvector` (D47).
- `Person` is separate from `RoleProfile`; records have validity dates; audit is append-only and hash-chained; retention states are active, archived, crypto-shredded; one domain event envelope (D25).
- Lists use `{ items, total, page, pageSize }`, errors use `ApiError`; contracts are versioned (D15, D31).
- A list on a screen is whole or says what is missing: up to 2,000 rows are gathered, more are searched and paged by the server (D358).
- Stages can be added; module and task IDs never change (D3, D18). Released contracts and screens are frozen: a change needs a new task and the Owner's OK (D43, D56, D78, D96, D173, D208, D284). A new write is an added input shape, not a change to a frozen read shape (D96).
- Shipped infrastructure is open source only: OpenBao, not Vault, and Valkey, not Redis (D46, D48).

## 2. Languages, texts and theme
- Every static text is a message key in layers: platform → terminology pack → group → institution → campus (D8). Terminology packs exist per language for all 8 types; dates may show a second calendar (D28).
- English, Hindi and Tamil must be complete for every key and pack. More languages by decision; right-to-left support stays in the code (D42).
- Global formats: BCP 47 locales, ISO 4217 minor units, UTC plus tenant time zone, configurable calendars and grading, region compliance packs (D9). Formatting uses `Intl` only (D30).
- The entry chunk stays small enough to be precached; other languages load on demand and are precached too (D113).
- Nexus Control texts have their own catalogue, which no institution can override (D53).
- Institutions control colours, fonts, radius, density and assets; a contrast guard blocks anything below WCAG AA (4.5:1 text, 3:1 UI and focus); groups may lock tokens (D7, D28).
- Theme stack: Tailwind CSS 4 with self-hosted fonts (D29). The default palette is Campus Prism; `tokens.json` is its only source and it is frozen (D38, D39). Logo files are used only through `brand.config.ts` (D40, D41).

## 3. Identity, access and menus
- Keycloak: one realm per cell, each tenant an organization; our backend issues its own HttpOnly session cookie and serves SCIM 2.0 (D44). Staff of Nexus Control use a separate realm with password and one-time code (D70).
- Nobody gives, takes or defines more than they hold: a role is given only at a place the caller manages, with rights the caller holds there (D314).
- Deny by default. A record the viewer may not see answers 404. Permission codes, system-role grants and module entitlements join the export, the backend catalogue and the database together (D80).
- Built-in roles are part of the release: `nexus-sync-roles` makes them equal to `system_roles.json` after migrations; custom roles, assignments and module switches are never touched (D285).
- An empty installation must complete a year without demo data: `tests/db/first_year` walks it for every institution type. A new everyday module joins `ALWAYS_ON` in `provisioning/plans.py`, an optional one a plan there (D327).
- A menu entry shows only screens the user can open, by permission or audience (D77). A module entry may list further permissions that open it (D202, D203).
- Own-profile rules use the viewer's active profile on the institution's date (D103). Guardian rights need parental responsibility in effect that day (D93, D105).
- Day rules use the institution's time zone, never UTC or the machine's date; tests freeze the clock (D103). Rights and roles too: use `core/school_day.py` (D352).

## 4. Security, privacy and sealed data
- Zero standing access: provider staff read institution data only through an approved, scoped, time-boxed, audited grant; break-glass needs two approvers and notice; self-hosted installs have no inbound path (D22).
- Nexus Control stores commercial and technical metadata only; a test blocks learner, family and staff fields (D21, D50).
- **Seal free text about a person from the first migration** (D132, D136, D140, D190, D213): `FieldCipher`, a `^v1:` CHECK, an entry in `ENCRYPTED_COLUMNS`, length rules in the input models, export and seed coverage, and an audited sensitive read with ids only. Decision, reason and correction notes count too.
- Keys: `field_health` for health, safeguarding, inclusion and staff leave reasons; `tenant_data` for the rest. One key per column (D132, D175). AI text that restates sealed text is sealed as well (D177). A list is sealed as one JSON string (D136).
- Every tenant gets both keys; a health write creates a missing one but never re-creates a destroyed one (409) (D134). Unreadable sealed values read as `null` (D177).
- Stay plain: fixed codes and short labels (D214), course content, stock, purchasing, facility, governance and accreditation records (D136, D180, D181, D184, D185). Whether M89 incident notes and M90 minutes stay plain is an Owner item.
- The demo seed seals like the app (D85). Sealed columns are never in a report, report file, embed, extension or the public API (D216).
- Stored idempotent replies are sealed, expire after 24 hours and stay out of the tenant export (D133). Replies with sealed or person-bound data are rebuilt from the row after a fresh access check (D178); others may use the core replay (D179).
- Never store biometric templates or infer emotions; keep only the result of an identity check (D87, D216). Bank, tax and identity numbers appear as last 4 only; identity documents as kind, last 4 and file id (D140, D192).
- Never track a person's continuous location. Only vehicles have positions, and only on a started trip (D192, D303). A driver or staff phone may send the bus position on their own running trip after they start it themselves, visibly (D311).
- A staff list of personal records shows only the places of the reader's own right, by group, institution, campus or class (`m15/places.py`); a record elsewhere answers 404. The mock does the same (D328–D330, D337, D359). A hidden field follows the place of its own right. Of M24 and later only M30, M32, M33, M36 (`m30/access.py`), M38, M46, M52, M60, M61, M62, M66 and M86 follow this so far.
- The caller's address comes from `X-Forwarded-For`, counted from its end by `NEXUS_TRUSTED_PROXIES` (D307). Rate-limit keys hold hashes only and fail closed (D81).
- Special-category modules (M61, M62) are open to named roles only and blocked from AI. Risk signals are off by default, need a privacy impact assessment file, use only attendance, points and incident counts, and a trained person decides (D192, D199, D203, D225).

## 5. Data and database
- Money is integer minor units with a currency. Currencies are never added together (D140, D286).
- Every tenant table has `tenant_id` and forced row security, child tables included, even when the contract has no tenant id (D241, D243–D246, D284). Global tables (rule packs, frameworks, extensions, emission factors) are read-only for the app role (D176, D185, D294, D304).
- Grants name the columns and actions a route needs; widen them only by migration (D84, D213, D228).
- **Safety and legal records are append-only in the database, not only in the API**: gate log, pickups, muster rolls, reunifications, boarding scans, roll calls, wallet ledger, house points, safeguarding chronology, archive versions (D185, D192, D208). A correction is a new entry; a money correction is a reversing or refund entry, never an edit (D218, D236).
- Computed values are not stored when they can drift: loads, progress, balances, depreciation, survey results (D120, D179, D180, D185). Stock levels are stored and changed under a row lock in the movement's transaction (D180). Snapshots such as three-way matches are never updated (D182).
- Lines nested in a contract are JSONB on the row (D181). Booking clashes are checked in the write under a lock (D184).
- One migration task at a time, one chain. A CHECK must not be stricter than the frozen contract (D211, D212).
- A sealing migration refuses to run while plaintext exists; the dev fix is `nexus-seed --clear` (D132).

## 6. Offline
- Levels L0–L3 per module (`docs/MODULES.md`); IndexedDB, outbox and idempotency keys (D13, D35).
- Offline writes carry `clientId`, and `deviceId` for L3. A replay by the same person and device returns the stored row; any other gets 409 (D192, D213, D279). A stored safety record may lack a device id; the input still requires it where the contract does (D212).
- A safety record is never lost to the order of sending. The device sends the time of the action; the server refuses a future time (D279).
- A safety check that only the server can make is never assumed: without a connection the action is refused (`onlineOnly` in `useOutboxMutation`), never queued (D316).
- Nothing of an institution in setup reaches a guardian or learner (D317): a new list or message for families uses `hidden_from` / `is_held` in `m01/live.py` (mock: `hiddenFrom`).
- Files, payments, approvals and administration are online only and never queued (D127, D259).
- Sealed or salary data is never kept in the browser's saved cache (`NO_PERSIST`) (D165, D166, D233). Nexus Control keeps no saved cache at all (D53).

## 7. AI
- Only through the AI gateway: tenant switch, credits, redaction, the user's own permissions, evaluations (D14). Provider-neutral tiers `fast`, `balanced`, `reasoning`, `embedding`, `multimodal`; a new adapter only when a customer needs it and after its own evaluation (D24).
- Health and vault data are blocked; safeguarding AI is opt-in; minors need guardian consent (D24, D87).
- High-stakes output is stored as suggestion + reasons + a person's decision and never changes a mark, stage, pay, record, page or device by itself (D87, D140, D216).
- Hiring AI never receives or infers protected traits and never rejects by itself (D140, D162, D163, D192). AI on groups and reports never ranks or names a person (D216).
- An AI draft is accepted or dismissed once, by a named person. Accepting makes a draft or private item; publishing or running is a separate step (D110, D262, D271, D273, D277).
- No live model writes texts yet; the demo shows examples (D213, D302, D304).

## 8. Files
- SeaweedFS or any S3-compatible store through boto3. Private buckets, keys `t/<tenant>/<module>/<new id>` without names, signed links only: upload up to 15 minutes, fetch up to 5. The API never returns a storage key (D126).
- Upload in two steps. `complete` promotes to a fresh key, checks size, type and SHA-256 there and serves only that copy (D128).
- A fetch passes the same access check as the record (D105, D126). Photo metadata is stripped in the browser; an image that cannot be parsed is refused (D127).
- Contracts hold opaque file ids only, never storage keys or public URLs (D87, D140, D205).
- Compose ships its own store on the install's address; Helm uses an external one (D137). Export files are capped, and leave out other learners' files (D129).

## 9. Outside services
- Payments, SMS, email, maps, filing portals, job boards, live classes, proctoring, app stores and devices are provider-neutral: a provider key and external ids, never secrets in a contract. A real adapter is built only when the Owner supplies an account. Without one the feature is hidden or degrades (D64, D87, D140, D192, D216).
- The bus maps use MapLibre with OpenStreetMap data served from the installation, with the OpenStreetMap credit shown; no location goes to an outside map service (D315).
- Files for a bank or portal are produced for a person to download and submit (D140, D173).
- Payments run on the gateway's hosted page; card and bank details never reach us. Signed webhooks, deduplicated by event id, mark an invoice paid (D62).
- Notices go through the M07 dispatch and delivery log. Only emergencies ignore quiet hours (D218, D279).

## 10. Nexus Control, licences and tenant moves
- Billing is Lago behind an adapter, in our control plane only (D51). The licence unit is active learners per year, editions Standard and Enterprise (D52).
- Self-hosted licences are signed files checked offline: grace, then read-only, never data loss (D23).
- Control reaches an install only by signed commands its agent pulls: allow-listed kinds, at most 24 hours, once, ids and counts only (D60). An expired command fails its step; a person retries (D63).
- Tenant export is `NXTE/1`, encrypted for the destination install. Sessions, SCIM tokens, idempotency keys, campus-server sign-ins and unfetched device keys never move (D58, D307). Import is all or nothing and re-seals under new keys (D59).
- An institution is frozen before export. Destroying keys needs an export and two approvers, and gives a signed certificate (D61). One open offboarding or move per tenant (D66).
- The Compose install includes the install agent (D285).

## 11. Rules per module area

### Core operations and learning (Stages 3–4)
- Public enquiry form: unguessable id, consent, honeypot, same receipt always, limits of 5 posts per IP in 10 minutes and 100 per form per hour (D79, D81).
- Rollover: dry run, person confirms, 14 days to roll back; one open run per institution and year (D84).
- M30 course access rules also serve M32 and M33 (D98). Attempts store the delivered paper without the answer key (D99); learners see scores only once released (D100).
- Learners and families have no M40, M41 or M42 permission yet; asking doubts, self-booking and elective requests wait for new permissions and the Owner's OK (D94, D95, D107, D108, D109). Loans, holds and renewals follow the D106 limits; store refunds are full and through a demo provider (D110).
- Surveys: an anonymous answer stores no person, device or time beyond the day; the answered marker is never joined to it; results go to listed viewers only (D111, D114, D120).
- Credentials are signed with a per-institution Ed25519 key in OpenBao; the public check is rate-limited (D111, D121).
- Media: consent is computed on every read; without clearance an item is staff only (D105). M46 lists only scores valid today (D104, D138).

### People, finance and operations (Stage 5)
- Without the manage right, people see only their own requests, bookings, leave, reviews and tickets (D155–D160, D164, D166). The accused never sees a grievance about them, and an anonymous grievance stores no raiser (D157, D185).
- Salaries and payslips: the staff member and payroll roles only; rule packs are versioned and global (D140, D165, D176). Open critical flags block pay-run approval (D176).
- Cover requests carry no reason for absence (D179). Aid data, incomes and matches need the manage right (D158); so do asset depreciation and reorder suggestions (D154).
- Draft minutes, policies, frameworks and grants are visible to managers only (D159, D160).
- The archive is append-only; purge only by retention rules and legal holds; a submitted return is never edited (D140, D185).

### Campus life (Stage 6)
- A person, not a device, releases a child (D192, D303). Scans, roll calls and handovers are only added, never changed. Everything also works by hand when a school has no devices. How long door events and bus positions are shown is a setting, not a fixed number of days.
- Visitor photos belong to one pass, are optional, and never use face matching; badges hold no phone, document or purpose (D280). Old passes are deleted by the shortest retention rule after the visit; without a rule nothing is deleted (D305).
- Wallet: one active card per holder, spending limits checked in one shared place (`check_limit`), refunds are `refund` entries (D227, D229, D234, D236). Shop sales move stock only for variants with a store link (D230).
- Trip consent is per guardian and trip version; a leader's medical summary is online only and audited (D192, D233).
- Drive eligibility checks the programme only (D251). Employer portal links are deferred (D204).
- Appeals go to consenting alumni only; refund and ledger entry are two steps with two rights (D281).

### Enterprise and ecosystem (Stage 7)
- **Groups (M73):** aggregates only; cells under 5 people, and what would reveal them, are hidden; an hourly job works them out (D216, D286). Franchise data needs `m73.franchise.manage` (D238). Shared items go draft → published → retired (D259). Only known settings, no lock over an own value (D260). Royalty statements are replaced, never edited (D261).
- **Reports (M74):** run with the viewer's rights and row filters at that moment; rows are never stored; 500 on screen (D239, D263). Restricted fields need a second named right (D284, D287). SQL comes only from our field list, 15 seconds at most (D288). Files belong to their maker for 7 days; formula-like cells are written as text (D264). Owners alone change and share; sharing never shares data (D265, D266, D267). Embedding: at most five exact HTTPS sites, signed-in viewers, public fields (D268).
- **Trust centre (M82):** kept by platform staff in Control, public without sign-in, copied to installs once a minute; reports under a confidentiality agreement have no link; the residency report is the viewer's own tenant's (D240, D250, D269, D289).
- **Integrations (M75):** API clients only read, with rights and places their maker held, never sensitive ones; 15-minute tokens; secrets shown once and stored as hashes (D241, D270, D290, D291). Webhooks: ids only, signed, at least once, public HTTPS hosts only, the host alone is shown (D252, D290, D292). Matches are accepted by a person (D271). LTI: we are the platform, names only by choice, scores arrive as unpublished marks; OneRoster is read only (D293).
- **Extensions (M76):** signed packages, reviewed versions only, rights ticked by an approver who holds them, closed frame, reads only; withdrawing stops them everywhere (D242, D253, D272, D294, D295).
- **Website (M78):** a published page never changes in place; drafts beside it; our own server-made pages with no script or cookie; names proved by DNS; content is text, never markup (D243, D254, D273, D274, D296, D297).
- **Apps (M77):** built from the PWA as a Trusted Web Activity, Android only; keys stay in OpenBao; testers first; a person submits to the store (D244, D255, D275, D298, D299).
- **Campus server (M79):** joining needs a second person; it acts only for people signed in through it, for 7 days, on listed paths; only added entries travel; a refused change is sealed and kept; safety records keep the central version (D245, D256, D276, D300, D301).
- **Devices (M80):** signed messages, one live certificate, unknown fields refused; door events never say who and cannot be filtered by person (D246, D257, D277, D302, D303).
- **Sustainability (M81):** only the server calculates; no guessed figures; approved reports can only be withdrawn; drafts say they must not be quoted (D247, D258, D278, D304).
- **Dashboards (M25–M28):** a figure shows only what the viewer may already see, and says when it was last updated and when its data is incomplete (D341, D342, D343).
- **Cameras (M92):** no face recognition and no automatic attendance from cameras; video stays on the school's own recorder; no right lets anybody watch, each viewer is chosen by name; never parents, learners or support staff; private places are refused; all rights are sensitive. Live view: one path per view on our own video server, no sound, no recording, every view logged. An incident only leads to the recorder and its clock, never to a recording (D311, D346, D350, D351).

## 12. Demo data
- Five fictional tenants with consistent ids and no real personal data (D16). Demo-only access and data stay in the mocks until a stage's freeze, then join the export and seed (D75, D196).
- Fixture dates never move; when windows near their end, add new rows (D135, D138). Next due: surveys 14 May and 21 July 2027, risk scores 14 May to 21 July 2027, Harmony session 31 July 2027.
- The seed only adds missing rows; demo secrets are random and known to nobody (D306).
- The large local demo lives in its own database `nexus_demo` (D356). Every command that writes to it calls `demo_stack.guard` first; its unseal key and its key volume stay together.

## 13. Checks
- Per task: format, lint, types and the tests of the touched modules. On `main`, after 5 to 10 tasks and before a push or release: the full `review:check` and `backend-check`; a red result blocks the next batch (D313). Frontend and backend checks do not run at the same time on one machine (D194).
- Every start and test command prints its time and warns over budget (`docs/TIMINGS.md`, D37).
- Mock and real API must give the same answers: route parity and contract parity for every module (D122, D125, D189). Tests for one module's screens are render tests; shared components need stories (D174).
- Live proof uses the real stack with demo accounts; a blank first page reloads once by itself (D282).

## 14. Adding a module or a stage
1. **Scope:** the Owner approves the module list and order. Open `docs/tasks/stage-N/BOARD.md`, update the index and `docs/PLAN.md`.
2. **Contracts:** one strict contract task per module, neutral across institution types, with the module's offline level and AI helper named.
3. **Access and demo data:** permissions, grants and entitlements in the mocks; fixtures and mock handlers one module at a time.
4. **Screens:** read screens first, then writes when one task would be too large (D197, D248).
5. **Review and freeze:** clickable build, walkthrough per persona and institution type, Owner's OK, one freeze decision.
6. **Build:** make access real first, then one task per module with its tables, API, writes and files (D209). Section 4 and 5 rules apply from the first migration.
7. **Seed, parity, real data**, then **harden and release:** offline, languages, WCAG 2.2 AA, security review (V-1…V-7), install, upgrade, backup and restore, guides, release report. The Owner approves the release.
8. **After release:** move lasting rules here and remove finished task files. They stay in git history (D309).
