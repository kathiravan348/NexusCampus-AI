# API

> State as of: 2026-12-11 (Stage 5 build — M58 procurement reads (NEX-447, NEX-471), M57 inventory reads (NEX-446, NEX-469), M51 cover reads and writes (NEX-445, NEX-468), M50 appraisal reads and writes (NEX-444, NEX-467), M48 pay run writes on the real backend (NEX-466); Stage 5 prototype — M72 accreditation mock reads and online evidence and self-study writes (NEX-414, NEX-432, NEX-385), M48 payroll mock reads, pay run / AI flag writes and payslip file links (NEX-406, NEX-373, NEX-421, NEX-422), M49 staff attendance & leave mock reads and offline clock / leave writes (NEX-405, NEX-372, NEX-419, NEX-420), M47 HR & recruitment mock reads and staff, position, onboarding and recruitment writes (NEX-368, NEX-371, NEX-415, NEX-416, NEX-417, NEX-418); Stage 4 build — M46/M91 early-warning notes, captions and reflections sealing and M46 sensitive-read audit (NEX-346), M33/M40/M41 learner-text sealing (NEX-345), same-origin signed file links in Compose (NEX-344), M36/M44 live-class summary and survey text-answer sealing (NEX-340), M30/M32 discussion post, submission, feedback and peer-review sealing (NEX-339), M34/M35 proctoring flag and tutor message sealing and sensitive-read audits (NEX-338), M37 early-years sealing and sensitive-read audit (NEX-337), `field_health` key provisioning at tenant creation and first M38 note write (NEX-342), sealed replay responses and expired idempotency key purge (NEX-341), M38 field sealing and sensitive-read audit (NEX-336), M45 reads, public verification and credential writes on the real backend (NEX-322, NEX-323), M44 surveys and offline responses on the real backend (NEX-321), M42 higher-ed academics and registrar writes on the real backend (NEX-297), M43 online academy store on the real backend (NEX-320), M41 courses, sessions, packs and booking writes on the real backend (NEX-296; prototype NEX-266, NEX-240, NEX-309, NEX-314), M40 test prep routes on the real backend (NEX-319), M39 library reads and circulation on the real backend (NEX-295), M91 media upload, portfolio ZIP exports and signed fetch (NEX-327, NEX-330), media-consent answers and portfolios with consent state worked out on read (NEX-289, D105), M46 early warning engagement, risk scores, reviews and interventions on the real backend (NEX-290), M38 inclusion support plans, goals, accommodations, sessions and goal progress on the real backend (NEX-305), M37 early years diary, observations, milestones, pickup checks, ratios and day summaries on the real backend (NEX-288), M36 live classes on the real backend (NEX-287), M29 delivery date checked against the institution's date (NEX-306, D103), M35 mastery, learning paths, tutor settings and transcripts on the real backend (NEX-286), M34 proctoring reads and staff decisions on the real backend (NEX-285), M33 learner attempt start, delivery, answers and submit on the real backend (NEX-303), M33 learner score masking until results are released (NEX-304, D100), M33 question banks and online test reads on the real backend (NEX-284), M32 assignments and learner submissions on the real backend (NEX-283), M31 content studio and signed asset files on the real backend (NEX-282, NEX-328), M30 courses and discussion replies on the real backend (NEX-281), M29 curriculum and lesson planning on the real backend, Stage 4 permissions in the database (NEX-280); Stage 4 prototype — M40 test prep reads and doubt and plan writes — answer, check, close, share (NEX-266, NEX-239, NEX-308, NEX-313), M39 library reads and circulation writes — issue (offline), return, renew, holds (NEX-266, NEX-238, NEX-291, NEX-293), M37 / M38 calendar dates in the institution's time zone (NEX-279), M46 early warning: risk review and interventions (NEX-224, NEX-277, NEX-237), M91 portfolios, media library and guardian media-sharing answers (NEX-264, NEX-276, NEX-278, NEX-236), M38 inclusion support plans, sessions and goal progress (NEX-264, NEX-275, NEX-235), M37 early years diary reads and offline entry recording (NEX-264, NEX-274, NEX-234), M36 live classes, recording metadata and summary publication (NEX-224, NEX-233, NEX-273), M35 mastery, learning paths, tutor settings and transcripts (NEX-232, NEX-262, NEX-272), M34 proctoring reviews and identity decisions (NEX-271, NEX-231), M33 learner test attempts (NEX-269, NEX-270), M32 learner assignment submissions (NEX-229), M31 content studio mock routes including lesson creation and draft editing (NEX-268), `POST /api/v1/content-items/:id/accessibility-check` and `POST /api/v1/content-items/:id/publish` (NEX-222, NEX-228), M30 courses & discussion replies mock routes incl. `POST /api/v1/threads/:id/posts` (NEX-222, NEX-227), M29 curriculum & lesson planning mock routes including lesson-plan submission, review and delivery (NEX-222, NEX-226, NEX-261); Stage 3 build — M86 rollover writes on the real backend (NEX-193, D84), M25–M28 homes and KPIs on the real backend (NEX-192), M24 communication on the real backend (NEX-191), M22 report cards and M23 issued documents on the real backend (NEX-190), M21 exams on the real backend (NEX-207), M20 gradebook on the real backend (NEX-189), M19 accounting on the real backend (NEX-206), M18 fees and payments on the real backend (NEX-188), M17 attendance on the real backend (NEX-205), M16 timetable on the real backend (NEX-187), M09 import jobs on the real backend (NEX-203), M12 public enquiry form with abuse limits (NEX-204), M12 staff admissions on the real backend (NEX-185), M14 families on the real backend (NEX-202), M13 learner records on the real backend (NEX-184), M08 configuration on the real backend (NEX-200), M15 academic structure on the real backend (NEX-183); M12 public admissions enquiry mock routes `GET /api/v1/public/enquiry-forms/:formId`, `POST /api/v1/public/enquiry-forms/:formId/enquiries`, `GET /api/v1/enquiry-forms` (NEX-186); Stage 3 prototype — M24 communication replies `POST /api/v1/message-threads/:id/messages` (NEX-173), M23 issued document revocation `POST /api/v1/issued-documents/:id/revoke` (NEX-172), M22 report card status changes (NEX-171), M21 exam seating plans (NEX-170), M20 assessment rosters and mark entry (NEX-169), M19 journal entry posting (NEX-168), M18 manual fee payment recording `POST /api/v1/fee-payments` (NEX-167), M17 attendance rosters and marks (NEX-166), M16 timetable slot creation `POST /api/v1/timetable-slots` (NEX-165), M12 enquiry creation (NEX-164), M08 custom field creation (NEX-161), M09 import job registration `POST /api/v1/import-jobs` (NEX-162), and M15 academic structure mock routes incl. `POST /api/v1/class-groups` (NEX-160). Stage 2 complete through NEX-145: every Nexus Control route P01–P18 on the control backend — no Control route is mock-only in real mode — plus the M84 install agent and diagnostic bundle decision audit events, D60 signed pull-only commands with D63 expiry, P04 provisioning / offboarding, P10 access broker, P18 moves, D66 one open offboarding or move per tenant, D62 Razorpay INR payment links and `NXTE/1` tenant export & import. Stage 1 build — real backend: sign-in, `GET /me` (NEX-045), M01 (NEX-047), M02 users & access (NEX-048) with SSO + SCIM (NEX-049), M83 `GET /vault/keys` (NEX-050), M83 provider access (NEX-051), M06 audit & privacy (NEX-052), M03 theme + fonts (NEX-053), M04 texts (NEX-054), M05 plan & usage (NEX-055), M07 notifications + outbox worker (NEX-056), M10 sync (NEX-057), M11 Assist via the AI gateway (NEX-058))

In prototype mode (`VITE_DATA_MODE=mock`), MSW serves `/api/v1/*` using request headers `X-Nexus-Tenant`, `X-Nexus-User`, and optional `X-Nexus-Scenario` (`empty`, `error`, `slow`, `offline`). Lists return `{ items, total, page, pageSize }` (D15); errors return `{ error: { code, message, details? } }`.

## Real backend: sign-in and sessions (NEX-045, D44)

The real API (`backend/`) knows the caller only from the **session cookie** `nexus_session` (HttpOnly, Secure,
SameSite=Lax); the tenant is never taken from a header. Unsafe methods (POST, PUT, PATCH, DELETE) must send the
`nexus_csrf` cookie's value in `X-CSRF-Token`. Sessions end after 30 idle minutes or 12 hours. Every signed-in endpoint answers `403 module_disabled` when its
module is off for the tenant, then `403 forbidden` without the permission (deny by default, NEX-046).

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/auth/login` | Public | `?returnTo=/path` (same-app paths only) → `302` to Keycloak (code + PKCE S256, state, nonce) | `503 internal` if Keycloak is unreachable |
| `GET /api/v1/auth/callback` | Public (Keycloak redirect) | `?code=&state=` → `302` to the app at `returnTo`; sets `nexus_session`, `nexus_csrf`, `nexus_device` | `400 invalid_request` (unknown or reused state), `401 unauthorized` (token, nonce), `403 forbidden` (no account, not active, no single organization), `503 internal` (tenant of another region); audits `m02.user.signedIn` |
| `POST /api/v1/auth/logout` | Signed in + CSRF | — → `{ logoutUrl }` (Keycloak end-session page, or null); clears cookies, revokes the session | `401`, `403`; audits `m02.user.signedOut` |
| `GET /api/v1/me` | Signed in | — → `{ user, person, roleProfiles, assignments, permissions }`; `permissions` = codes in force today (NEX-046) | `401`, `403 module_disabled` |

## Institution setup (M01) — real backend (NEX-047) and mock

In the real backend, reads need M01 switched on (any signed-in user); writes need `m01.institution.manage`.
A frozen tenant (`tenants.frozen_at` set via `tenant.freeze`, D61, NEX-133) refuses every API write and background worker write with `423 tenant_frozen` while reads and exports keep working.
`GET /demo-tenants` exists only in the mock.

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/demo-tenants` | Public (mock only) | — → `DemoTenantEntry[]` | — |
| `GET /api/v1/tenant` | Authenticated | — → `{ group, institutions, campuses }` | `401`, `403 module_disabled` |
| `GET /api/v1/institutions/:id/profile` | Authenticated | — → `InstitutionTypeProfile` | `401`, `403`, `404` |
| `GET /api/v1/institutions/:id/calendars` | Authenticated | `?page=&pageSize=` → `Page<AcademicCalendar>` | `400`, `401`, `403`, `404` |
| `GET /api/v1/locale-settings` | Authenticated | `?institutionId=` → `LocaleSettings` | `401`, `403`, `404` |
| `PUT /api/v1/locale-settings` | `m01.institution.manage` | `?institutionId=` + `LocaleSettings` → `LocaleSettings` | `400 invalid_request` (with field `details`), `401`, `403`, `404`; audits `m01.institution.updated` |
| `POST /api/v1/campuses` | `m01.institution.manage` | `CampusInput` → `201 Campus` | `400 invalid_request` (incl. duplicate `code`), `401`, `403`, `404`; audits `m01.campus.created` |
| `PUT /api/v1/campuses/:id` | `m01.institution.manage` | `CampusInput` → `200 Campus` | `400 invalid_request`, `401`, `403`, `404`; audits `m01.campus.updated` |
| `PUT /api/v1/institutions/:id/calendars/:calendarId` | `m01.institution.manage` | `CalendarInput` → `200 AcademicCalendar` | `400 invalid_request` (overlaps, out-of-range dates), `401`, `403`, `404`; audits `m01.calendar.updated` |

## SCIM 2.0 — real backend only (NEX-049)

`/scim/v2/Users` for an institution's directory. Auth: `Authorization: Bearer <token>` issued by
`uv run --project backend nexus-scim-token <tenantId>` (shown once; stored as a hash). Needs M02 on and an enabled SSO
provider with `scimEnabled`. Errors use the SCIM error schema.

| Method & path | Input / Output | Errors & audit |
|---|---|---|
| `GET /scim/v2/Users` | `?filter=userName eq "…"&startIndex=&count=` (≤ 200) → `ListResponse` | `400 invalidFilter`, `401`, `403`|
| `GET /scim/v2/Users/:id` | → `User` (`userName` = email, `active` = status active) | `401`, `403`, `404` |
| `POST /scim/v2/Users` | `{ userName, name?, active? }` → `201 User` (status `invited`, SSO only) | `400 invalidValue`, `409 uniqueness`; audits `m02.scim.userProvisioned` |
| `PATCH /scim/v2/Users/:id` | PatchOp `replace` of `active` only | `400 invalidPath`; audits `m02.scim.userUpdated` / `m02.scim.userDeactivated` |
| `DELETE /scim/v2/Users/:id` | → `204` (suspends; records stay) | `404`; audits `m02.scim.userDeactivated` |

## Users & access (M02) — real backend (NEX-048, NEX-049) and mock

Saving an SSO provider also creates or updates a Keycloak identity provider `<tenant>-<providerId>` linked to the
institution's organization (no client secret until the vault, NEX-050; it stays disabled in Keycloak until then).

In the real backend, invite also creates the Keycloak account (in the institution's organization) and status
changes enable or disable it; a Keycloak failure rolls the change back (`503 internal`). Suspending a user also
revokes their sessions.

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/me` | Authenticated | — → `{ user, person, roleProfiles, assignments, permissions }` | `401`, `403 module_disabled` |
| `GET /api/v1/people` | Authenticated (all with `m02.user.read`, else self + linked learners) | `?page=&pageSize=` → `Page<Person>` (minors masked, G-6) | `400`, `401`, `403` |
| `GET /api/v1/users` | `m02.user.read` | `?page=&pageSize=` → `Page<User>` | `400`, `401`, `403` |
| `GET /api/v1/roles` · `/permissions` · `/role-assignments` | `m02.role.manage` | `?page=&pageSize=` → `Page<Role>` · `Page<Permission>` · `Page<RoleAssignment>` | `400`, `401`, `403` |
| `GET /api/v1/sessions` | Authenticated (all with `m02.user.invite`, else own) | `?page=&pageSize=` → `Page<Session>` | `400`, `401`, `403` |
| `GET /api/v1/sso-providers` | `m02.sso.manage` | `?page=&pageSize=` → `Page<SsoProvider>` | `400`, `401`, `403` |
| `POST /api/v1/users/invite` | `m02.user.invite` | `{ legalName, email, roleId, scope }` → `201 User` (`invited`; creates person + assignment) | `400 invalid_request` (scope kind not allowed by role, unknown scope target), `401`, `403`, `404` (role), `409 conflict` (email has an account); audits `m02.user.invited` |
| `PUT /api/v1/users/:id/status` | `m02.user.invite` | `{ status: active \| suspended }` → `User` | `400`, `401`, `403`, `404`, `409 conflict` (own account); audits `m02.user.suspended` / `m02.user.reactivated` |
| `POST /api/v1/roles` | `m02.role.manage` | `{ name, permissions, allowedScopeKinds }` → `201 Role` (custom) | `400`, `401`, `403`; audits `m02.role.created` |
| `PUT /api/v1/roles/:id` | `m02.role.manage` | `{ name, permissions, allowedScopeKinds }` → `Role` | `400`, `401`, `403`, `404`, `409 conflict` (system role); audits `m02.role.updated` |
| `POST /api/v1/role-assignments` | `m02.role.manage` | `{ userId, roleId, scope, effectiveFrom, effectiveTo }` → `201 RoleAssignment` | `400 invalid_request` (scope kind not in role's `allowedScopeKinds`, bad dates), `401`, `403`, `404`; audits `m02.role.assigned` |
| `DELETE /api/v1/role-assignments/:id` | `m02.role.manage` | — → `204` | `401`, `403`, `404`, `409 conflict` (your own last admin role); audits `m02.role.unassigned` |
| `DELETE /api/v1/sessions/:id` | Own session, or `m02.user.invite` | — → `Session` (with `revokedAt`) | `401`, `403`, `404`; audits `m02.session.revoked` |
| `POST /api/v1/sso-providers` · `PUT /api/v1/sso-providers/:id` | `m02.sso.manage` | `{ institutionId, protocol, name, issuerUrl (https), clientId, domains, scimEnabled, enabled }` → `201` / `200 SsoProvider` (no secrets) | `400 invalid_request` (non-https issuer, bad domain), `401`, `403`, `404`; audits `m02.sso.created` / `m02.sso.updated` |

## Plan & usage (M05)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/plan` | `m05.plan.read` | — → `Plan` | `401`, `403`, `404` |
| `GET /api/v1/entitlements` | Authenticated | `?page=&pageSize=` → `Page<Entitlement>` (drives the menu) | `400`, `401` |
| `GET /api/v1/usage` | `m05.plan.read` | `?page=&pageSize=` → `Page<UsageMeter>` | `400`, `401`, `403` |
| `PATCH /api/v1/entitlements/:moduleId` | `m05.module.manage` | `{ enabled }` → `Entitlement` | `400`, `401`, `403`, `403 module_disabled` (not in plan), `409 conflict` (core module); audits `m05.module.enabled` / `m05.module.disabled` |

Backend notes (NEX-055): a switch applies to the next request (guards read `entitlements`; no cache). Usage shows
the tenant's latest stored period: learners and staff are counted live from role profiles, the learner and AI
credit limits come from the plan, other counters are stored (`usage_meters`). Plans are read-only here.

## Theme studio (M03)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/theme` | Authenticated | `?campusId=` → `{ effective, layers, lockedTokens }` | `401`, `403 module_disabled`, `404` |
| `PUT /api/v1/theme` | `m03.theme.manage` | `?institutionId=` + `ThemeUpdateInput` → `{ effective, layers, lockedTokens }` (bumps `version`) | `400 invalid_request` (bad schema, unknown token/font, WCAG contrast failures with `details`), `401`, `403`, `404`, `409 conflict` (locked group tokens with `details`); audits `m03.theme.updated` |
| `GET /api/v1/fonts` | Authenticated | `?page=&pageSize=` → `Page<Font>` | `400`, `401`, `403 module_disabled` |

Backend notes (NEX-053): `PUT /theme` checks in the mock's order — institution and its layer (`404`), body (`400`),
unknown colour / radius tokens and font ids (`400`), group-locked tokens (`409`), then the WCAG 2.2 AA contrast
guard on the merged theme (`400`, one detail per failing pair: `light.on-brand` — "on-brand on brand-primary is
1.53:1 (needs 4.5:1)"). The guard is `m03/contrast.py`, the same maths and pairs as `@nexus/ui-core/contrast`
(tokens and sample results exported to `m03/design_tokens.json`; parity test). Fonts are listed by family.

## Text & language studio (M04)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/texts/overrides` | Authenticated | `?locale=&page=&pageSize=` → `Page<TextOverride>` | `400`, `401`, `403 module_disabled` |
| `GET /api/v1/texts/revisions` | `m04.text.manage` | `?key=&locale=&page=&pageSize=` → `Page<TextOverrideRevision>` | `400`, `401`, `403` |
| `PUT /api/v1/texts/overrides/:key` | `m04.text.manage` | `?locale=` + `{ message }` → `TextOverride` (bumps `version`) | `400 invalid_request` (unknown key, bad locale, invalid ICU with `details`), `401`, `403`, `409 conflict` (group-locked); audits `m04.text.updated` |
| `DELETE /api/v1/texts/overrides/:key` | `m04.text.manage` | `?locale=` → `{ deleted: true, key, locale, version }` | `400`, `401`, `403`, `404`, `409 conflict` (group-locked); audits `m04.text.deleted` |
| `POST /api/v1/texts/overrides/import` | `m04.text.manage` | `{ locale, entries, dryRun? }` → `{ dryRun, locale, added, changed, unchanged, rejected, appliedCount }` | `400 invalid_request` (when `dryRun: false` and any entry is invalid/locked, with `details`), `401`, `403`; audits `m04.text.imported` |
| `POST /api/v1/texts/overrides/:key/rollback` | `m04.text.manage` | `?locale=` + `{ version }` → `{ override, revision }` | `400`, `401`, `403`, `404`, `409 conflict` (group-locked); audits `m04.text.rolledBack` |
| `GET /api/v1/texts/bundle` | Authenticated | `?locale=` (required) → `{ locale, etag, group, institutions, campuses }` (active overrides only, per layer: key → message; `ETag` header, `Cache-Control: private, no-cache`) | `304` (matching `If-None-Match`), `400` (missing / bad locale), `401`, `403 module_disabled` |

Backend notes (NEX-054): messages are checked by `m04/icu.py` (formatjs rules, parity-tested); known keys come from
`m04/message_keys.json` (exported from `messages/en.json`). The studio edits the tenant's first institution layer;
deleting keeps the row (`deleted_at`) so versions continue; rollback to a `null` revision deletes again.

## Audit & privacy (M06)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/audit-events` | `m06.audit.read` | `?action=&actorId=&grantId=&from=&to=&page=&pageSize=` (UTC instants, inclusive) → `Page<AuditEvent>` (field names only) | `400 invalid_request` (bad dates), `401`, `403` |
| `GET /api/v1/audit-checkpoints` | `m06.audit.read` | `?page=&pageSize=` → `Page<AuditCheckpoint>` `{ id, tenantId, day, headSeq, headHash, signature, keyName, signedAt }`, newest first (backend-only, no UI contract) | `400`, `401`, `403` |
| `GET /api/v1/audit-checkpoints/verify` | `m06.audit.read` | → `{ ok, checkedEvents, brokenAt, checkpoints: [{ id, day, headSeq, signatureValid, headMatches }] }`: recomputes the whole chain and checks each checkpoint's Vault signature and signed head | `401`, `403`, `503` (Vault unreachable) |
| `GET /api/v1/consents` | `m06.consent.manage` (all with `m02.user.read`, else own family) | `?page=&pageSize=` → `Page<Consent>` | `400`, `401`, `403` |
| `GET /api/v1/data-requests` | `m06.request.manage` | `?page=&pageSize=` → `Page<DataSubjectRequest>` | `400`, `401`, `403` |
| `PATCH /api/v1/data-requests/:id` | `m06.request.manage` | `{ status, reason? }` → `DataSubjectRequest` (received → in_progress → completed \| rejected; `reason` required to reject, never stored in audit) | `400 invalid_request` (missing reason), `401`, `403`, `404`, `409 conflict` (step not allowed); audits `m06.dataRequest.started` / `.completed` / `.rejected` on the hash chain |
| `GET /api/v1/compliance-packs` | `m06.audit.read` | `?page=&pageSize=` → `Page<CompliancePack>` | `400`, `401`, `403` |

Backend notes (NEX-052): the audit log is returned in chain order (`seq`), so a page can be chain-checked in the
browser; each read of it is itself audited (`m06.auditLog.viewed`, after the page is read). A rejection reason is
kept on the request (`rejection_reason`, not in the contract) and never written to the audit log. Due dates use the
strictest `dsrDueDays` of the tenant's packs (30 days if none); the overdue badge = still open after `dueAt`.

Signed checkpoints (NEX-065, ARCHITECTURE §6): once a UTC day the worker (`nexus-worker`, or `nexus-checkpoints` by
hand) signs each tenant's chain head with the Ed25519 Transit key `nexus-audit-checkpoints` (never exported). Signed
text: `nexus-audit-checkpoint|v1|<tenantId>|<day>|<headSeq>|<headHash>`. A chain segment that does not verify is never
signed (logged, `refused`). Each signing is audited as `m06.auditCheckpoint.signed` (system actor). Verification
catches an edited row (chain), a rewritten chain (signed head) and an edited checkpoint (signature).

## Sync centre (M10)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/devices` | `m10.device.read` (all with `m10.device.wipe`, else own) | `?page=&pageSize=` → `Page<DeviceSync>` | `400`, `401`, `403` |
| `GET /api/v1/sync-conflicts` | `m10.device.read` (for the visible devices) | `?page=&pageSize=` → `Page<SyncConflict>` (no payloads) | `400`, `401`, `403` |
| `POST /api/v1/devices/:id/revoke` | `m10.device.wipe` | `{}` → `DeviceSync` (`revoke_pending`; pending writes counted as lost) | `401`, `403`, `404`, `409 conflict` (not active); audits `m10.device.revokeRequested` |
| `POST /api/v1/devices` | `m10.device.read` | `{ label, platform }` → `201 DeviceSync` (the caller's device) | `400`, `401`, `403`; audits `m10.device.registered` |
| `POST /api/v1/devices/:id/heartbeat` | `m10.device.read` (own device) | `{ pendingCount }` → `{ action: sync \| wipe, device }` (`wipe` once after a revoke; the device becomes `revoked`) | `400`, `401` (revoked device), `403`, `404`; audits `m10.device.wiped` |
| `POST /api/v1/sync-conflicts/:id/resolve` | `m10.device.wipe` | `{ resolution: keep_server \| keep_client \| merged }` → `SyncConflict` (device `conflictCount` − 1) | `400` (missing resolution), `401`, `403`, `404`, `409 conflict` (already resolved); audits `m10.conflict.resolved` |

Backend notes (NEX-057): revoke accepts `{ confirmOwnDevice }`; when `X-Device-Id` names the device being revoked
it must be `true` (the screen's second confirmation), else `409`. **Every** guarded write accepts
`Idempotency-Key` (1–128 printable characters): the first request is applied, replays with the same request get the
stored response (header `Idempotent-Replay: true`), the same key with another request or while the first still runs
→ `409 conflict`; a refused write frees its key; keys live 24 h and expired keys of the tenant are purged on the next
claim. Stored responses are sealed under the tenant key (`field_health` for M13 / M38, `tenant_data` otherwise;
handler-replay routes store `null`), and an unreadable stored response (e.g. after key destruction) answers
`409 conflict` so the caller retries with a new key; if the key service cannot seal a response, no body is stored and
a replay answers the status alone. Guards commit their transaction before the response is sent
(`Depends(…, scope="function")`).

## Nexus Assist (M11)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/ai/settings` | `m11.assist.use` or `m11.settings.manage` | — → `AiSettings` (no keys) | `401`, `403`, `404` |
| `GET /api/v1/ai/credits` | `m11.settings.manage` | `?page=&pageSize=` → `Page<AiCredit>` | `400`, `401`, `403` |
| `POST /api/v1/assist/ask` | `m11.assist.use` | `{ question, locale }` → `{ answer: AssistAnswer \| null, credits }` (mock fixture answer, always with sources; decrements credits and the `ai_credits` meter) | `403 module_disabled` (not entitled), `403 forbidden` with `details[0].path` `ai_off` or `consent` (minor without guardian consent), `429 rate_limited` path `credits`, `400`, `401` |
| `PUT /api/v1/ai/settings` | `m11.settings.manage` | `{ enabled, modules, safeguardingEnabled, defaultTier }` → `AiSettings` | `400 invalid_request` (`modules.M61` / `modules.M83` can never be on), `401`, `403`; audits `m11.settings.updated` |

Backend notes (NEX-058): `POST /assist/ask` runs the gateway pipeline: AI on (`ai_off`) → minor guardian consent
(`consent`) → credits (`429 credits`) → retrieval in the tenant's own pgvector chunks (modules switched on and
entitled; never M61 / M83; M62 only with safeguarding) → **no source = `answer: null`, no model call, no credit** →
PII redaction (names, e-mails, phones) → Claude by the tenant's tier → names restored, sources cited → credits and
the `ai_credits` meter charged together (cost fast 1 / balanced 2 / reasoning 5, capped by what is left). A refused
answer returns `answer: null` uncharged. The log keeps metadata only. Provider: `NEXUS_AI_PROVIDER` = `fake`
(default, tests) / `anthropic` (direct, dev key) / `bedrock` (cell region).

## Data vault & access (M83)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/vault/keys` · `/access-requests` · `/access-grants` · `/break-glass-notices` | `m83.vault.read` | `?page=&pageSize=` → `Page<KeyStatus>` · `Page<AccessRequest>` · `Page<AccessGrant>` · `Page<BreakGlassNotice>` (metadata only, never key material) | `400`, `401`, `403` |
| `POST /api/v1/access-requests/:id/approve` | `m83.grant.approve` | `{ modules, mode, durationHours }` (equal or narrower) → `{ request, grant }` (grant ends ≤ 72 h after now) | `400 invalid_request` (widening), `401`, `403`, `404`, `409 conflict` (not pending); audits `m83.accessRequest.approved` |
| `POST /api/v1/access-requests/:id/deny` | `m83.grant.approve` | `{ reason }` → `AccessRequest` (`denied`; reason not stored, only audited as a field name) | `400` (no reason), `401`, `403`, `404`, `409`; audits `m83.accessRequest.denied` |
| `POST /api/v1/access-grants/:id/revoke` | `m83.grant.approve` | `{}` → `AccessGrant` (`revokedAt` set; request → `revoked`) | `401`, `403`, `404`, `409 conflict` (ended or revoked); audits `m83.accessGrant.revoked` |

Grant history uses `GET /api/v1/audit-events?grantId=` (M06). Tenant provisioning creates both the `tenant_data` and
`field_health` platform Transit keys (`m83.key.created`, D134). Tenants provisioned earlier receive `field_health`
automatically on their first health-text write (`ensure_key`); a `destroyed` key is never re-created.

**Provider grant credentials (NEX-051, ARCHITECTURE §10).** Provider staff never hold standing access. With an
approved, active grant they call tenant endpoints with `Authorization: Bearer ngc1.<tenant>.<grant>.<staff>.<exp>.<sig>`
(HMAC-signed, valid ≤ 60 min and never past the grant's end; key `NEXUS_GRANT_SIGNING_KEY`). Every `require` guard
reloads the grant on each request: outside its window, after a revoke, for a module it does not list, or a non-GET
on a `read` grant → `403 forbidden`; a forged or expired credential → `401`. A grant holds the non-sensitive
permissions of its modules tenant-wide; sensitive ones (`m02.person.read_restricted`, `m06.request.manage`,
`m83.grant.approve`) never. Each attempt is audited as `m83.accessGrant.used` / `.refused`, and every write made on a
grant is recorded with `actorKind = provider_grant` and its `grantId`. An approved request whose grant ran out reads
as `expired`.

Dev-only access broker stub (not mounted in `prod`; replaced by P10 in Stage 2; no staff sign-in):

| Method & path | Input / Output | Errors |
|---|---|---|
| `POST /api/v1/dev/broker/tenants/:tenantId/access-requests` | `{ staffRef, staffDisplayName, reason, modules, mode, durationHours }` → `201 AccessRequest` (`pending`); audits `m83.accessRequest.filed` | `400`, `401` (unknown tenant), `503` (other region) |
| `POST /api/v1/dev/broker/tenants/:tenantId/access-grants/:id/credential` | `{ staffRef }` → `{ credential, expiresAt }` | `400`, `404` (unknown or another staff member's), `409 conflict` (grant not active) |

## Notifications (M07)

| Method & path | Permission | Input / Output | Errors & audit |
|---|---|---|---|
| `GET /api/v1/notification-templates` | `m07.template.manage` | `?page=&pageSize=` → `Page<NotificationTemplate>` | `400`, `401`, `403` |
| `PUT /api/v1/notification-templates/:id` | `m07.template.manage` | `{ subject, body, enabled }` → `NotificationTemplate` (version + 1) | `400 invalid_request` (invalid ICU), `401`, `403`, `404`; audits `m07.template.updated` |
| `POST /api/v1/notification-templates` | `m07.template.manage` | `{ eventType, channel, locale, subject, body, enabled }` → `201 NotificationTemplate` | `400` (invalid ICU), `401`, `403`, `409 conflict` (event + channel + locale exists); audits `m07.template.created` |
| `GET /api/v1/notification-deliveries` | `m07.template.manage` | `?status=&channel=&page=&pageSize=` → `Page<NotificationDelivery>` (newest first) | `400`, `401`, `403` |
| `GET /api/v1/notification-preferences` | `m07.preference.manage` | — → `{ preferences, channels: [{ channel, available }] }` (prototype-only shape: `available` = the institution has templates for that channel; push needs a provider) | `401`, `403` |
| `PUT /api/v1/notification-preferences` | `m07.preference.manage` (own only) | `{ channels: [{ channel, enabled }], quietHours }` → same as GET; accepts `Idempotency-Key` (outbox replay) | `400` (equal quiet-hour times), `401`, `403`; audits `m07.preference.updated` |

Backend notes (NEX-056): `PUT /notification-preferences` with `Idempotency-Key` stores the first answer; a replay
with the same key and body returns it unchanged (no second audit), the same key with another body → `409 conflict`.
Events that notify carry `payload.recipientPersonIds` and `payload.values` (`payload.urgent: true` ignores quiet
hours). `nexus-worker` picks the template locale (person → institution default → English), applies the recipient's
preference and quiet hours (`suppressed` with a reason), renders ICU and records one delivery per event + person +
channel. Stage 1 channels only log (`LogChannel`); push has no provider and fails.

## Nexus Control — mock API (Stage 2 prototype, NEX-070, D50)

**Mock only until the Stage 2 build step** (the control backend has its own database and staff SSO, D21). MSW serves
`/control/api/v1/*` for `apps/control`. The caller is the header `X-Nexus-Staff` (a staff id; unknown, inactive or
not MFA-enrolled → `401 unauthorized`); `X-Nexus-Scenario` works as above. Each route needs one `ctl.<area>.<action>`
permission from the staff member's roles (`403 forbidden` otherwise). **Partner users** see only rows of the
accounts their partner manages (others → `404 not_found`). Everything is metadata only (V-7).

| Method | Path | Permission | Filters (`?field=value`) |
|---|---|---|---|
| GET | `/me` | — | → `StaffSession` |
| GET | `/accounts`, `/accounts/:id` | `ctl.account.read` | stage, deliveryModel, partnerId, region |
| GET | `/contacts`, `/notes` | `ctl.account.read` | accountId (+ kind) |
| GET | `/opportunities[/:id]`, `/contracts[/:id]` | `ctl.account.read` | accountId, stage / kind, status |
| GET | `/catalogue[/:id]`, `/quotes[/:id]` | `ctl.quote.read` | kind / accountId, status |
| GET | `/subscriptions[/:id]`, `/invoices[/:id]` | `ctl.billing.read` | accountId, status |
| GET | `/payments`, `/credit-notes`, `/dunning[/:accountId]` | `ctl.billing.read` | invoiceId, status / stage |
| GET | `/usage` | `ctl.usage.read` | accountId, metric, tenantId, deploymentId |
| GET | `/partners[/:id]`, `/commissions` | `ctl.partner.read` | partnerId, status |
| GET | `/deals` | `ctl.deal.read` | partnerId, accountId, status |
| GET | `/provisioning-jobs[/:id]`, `/offboarding-jobs[/:id]`, `/shred-certificates[/:id]` | `ctl.provisioning.read` | status, accountId, tenantId |
| GET | `/licences[/:id]` | `ctl.licence.read` | accountId, state, edition |
| GET | `/deployments[/:id]`, `/health-signals[/:deploymentId]` | `ctl.fleet.read` | kind, region, accountId, health, channel |
| GET | `/releases[/:id]`, `/rollouts` | `ctl.release.read` | channel, status / releaseId |
| GET | `/extensions[/:id]`, `/extension-compatibility` | `ctl.extension.read` | accountId / extensionId, releaseVersion, result |
| GET | `/sandboxes[/:id]` | `ctl.sandbox.read` | kind, status, accountId |
| GET | `/portability-jobs[/:id]` | `ctl.portability.read` | accountId, status, direction |
| GET | `/tickets[/:id]`, `/ticket-replies`, `/sla-policies[/:slaTier]`, `/kb-articles[/:id]` | `ctl.ticket.read` | accountId, status, priority, assigneeStaffId / ticketId / locale |
| GET | `/broker-requests[/:id]`, `/broker-sessions`, `/break-glass-cases[/:id]` | `ctl.broker.read` | accountId, status, ticketId / requestId |
| GET | `/staff[/:id]` | `ctl.staff.read` | — |
| GET | `/staff-directory` | any signed-in staff | — (id + display name only, NEX-072) |
| POST | `/notes` | `ctl.account.manage` | body `{ accountId, body }` (1–2000 chars) → `201 AccountNote`; unknown or not-visible account → `404`; bad body → `400 invalid_request` (NEX-072) |
| GET | `/sub-processors`, `/certifications`, `/incidents[/:id]`, `/dpas` | `ctl.trust.read` | status, severity / accountId |
| GET | `/projects[/:id]` | `ctl.project.read` | accountId, status, kind |
| GET | `/metrics[/:month]`, `/account-health[/:accountId]` | `ctl.analytics.read` | churnRisk |

| POST | `/quotes/:id/send` | `ctl.quote.manage` | body `{ checkedByHuman? }`; only `draft` (else `409 conflict`); an AI-drafted quote without `checkedByHuman: true` → `400 invalid_request`; partners only their accounts (`404`) (NEX-073) |

| POST | `/invoices/:id/record-transfer` | `ctl.billing.manage` | body `{ reference }` (3–64 chars, our statement reference); only `open` / `overdue` (else `409`); → `{ invoice, payment }`: invoice paid, `manual` payment added, dunning cleared, past-due subscription active (NEX-074) |

| POST | `/provisioning-jobs` | `ctl.provisioning.manage` | body `ProvisioningRequest` (account visible and not self-hosted, else `404` / `409`) → `201` job, all steps `pending` (NEX-075) |
| POST | `/provisioning-jobs/:id/advance` | `ctl.provisioning.manage` | demo: completes the next step; `create_tenant` assigns a tenant id and adds it to the account; finished job → `409` (NEX-075) |

| GET | `/licence-files/:licenceId` | `ctl.licence.issue` | the signed licence file (`nexus-licence/1`, mock signature) for offline activation; no internal fields (NEX-076) |
| POST | `/licences/:id/renew` | `ctl.licence.issue` | term: expiry + support end +1 year; perpetual: support end +1 year; new fingerprint; revoked → `409` (NEX-076) |

| POST | `/releases/:id/publish` | `ctl.release.manage` | body `{ notesReviewed? }`; draft only (`409`); AI-drafted notes without `notesReviewed: true` → `400`; signs and publishes (NEX-078) |
| POST | `/rollouts/:id/start` | `ctl.release.manage` | pending ring of a published release whose earlier rings are done (else `409`); marks it done and moves its deployments to the release version (NEX-078) |

| POST | `/tickets/:id/replies` | `ctl.ticket.reply` | body `{ body (1–5000), internal }` → `201 TicketReply`; closed ticket → `409`; assigns an unassigned ticket to the replier; a public reply sets `waiting_customer`, an internal note opens a new ticket (NEX-080) |

| POST | `/broker-requests` | `ctl.broker.request` | body `{ accountId, tenantId, ticketId, reason, modules, mode, durationHours (1–72) }`; M83 in scope or bad body → `400`; tenant not of a visible account → `404`; creates the Control row and the institution's M83 `AccessRequest`, both `pending`. Reads (`GET /broker-requests`) show the decision the institution made in M83 (NEX-081) |

Write routes are added by each Control screen task (NEX-072+).

## Install & updates (M84) — real backend on a self-hosted install (NEX-105)

Institution admins (`m01.institution.manage`), only when `NEXUS_INSTALL_MODE=self_hosted` and M84 is on (the install
agent turns it on for every tenant); otherwise `403 module_disabled`. Data comes from `nexus-agent`: versions and
counts, never people.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/install/status` | `InstallStatus`: version, channel, licence summary (verified offline; learners and campuses **counted**), air-gapped, health reports on / off |
| GET | `/api/v1/install/update` | `{ offer }`: the newest verified offline bundle in `inbox/`, or (if none) the online offer verified against pinned `release-keys.json` (NEX-117), or `null` |
| GET | `/api/v1/install/backups` | `BackupJob` page, newest first: every full backup (`backup`, NEX-112) and tenant export (`tenant_export`, NEX-106) is encrypted |
| GET | `/api/v1/install/diagnostics` | `DiagnosticBundle` page: support bundles with personal data removed |
| GET | `/api/v1/install/diagnostics/:id/content` | `{ id, content }` — exactly what would be sent, to read before approving |
| POST | `/api/v1/install/diagnostics/:id/approve`, `…/discard` | Only from `ready_for_review` (`409` otherwise). A successful decision writes an audit event (`m84.diagnosticBundle.approved` or `m84.diagnosticBundle.discarded`) with the reviewing admin, bundle ID and the changed field `status`. Sending is handled separately (NEX-113). |

Outbound health reports (NEX-114): `nexus-agent report` (and each `once` / `loop` run) probes `NEXUS_AGENT_PROBE_URL` (`NEXUS_AGENT_PROBES` GETs, 5 s timeout), measures `install_dir` disk use, running backups + generating diagnostics, and distinct active users in the last 15 min (`nexus_install_active_users`), and POSTs that PII-free payload to `NEXUS_CONTROL_URL/control/api/v1/agent/health` with `Authorization: Bearer <NEXUS_CONTROL_AGENT_TOKEN>` (TLS verified, 10 s timeout). Nothing is sent when `NEXUS_AIR_GAPPED=true`, `NEXUS_TELEMETRY_ENABLED=false`, or no token is set.

Pull-only signed Control commands (D60, NEX-129): `nexus-agent commands` (also run on SaaS cells, and in `nexus-agent loop` after the health report) fetches `GET /control/api/v1/agent/commands` via `control_endpoint` (HTTPS only, loopback HTTP in dev, no redirects, ≤ 64 KB), verifies each `nexus-command/1` signature against `install_dir/command-keys.json`, checks `deploymentId == NEXUS_DEPLOYMENT_ID`, records the command id in `agent_commands` so it never runs twice, executes allowed kinds (`ping` → `{"version": app_version}`; `access_request.file` → files a pending M83 access request and audits `m83.accessRequest.filed`, idempotent on replay, NEX-131; `tenant.provision` → SaaS cells only, runs the 5 idempotent tenant provisioning steps `create_tenant`, `create_keys`, `apply_profile`, `seed`, `invite_owner` and returns `{ tenantId, stepsDone, failedStep?, reason? }`, NEX-127; `tenant.freeze` / `tenant.export` / `tenant.destroy_keys` → SaaS cells only, D61, NEX-133: freezes writes idempotently with `m01.tenant.frozen`, exports a frozen tenant into the cell's local `NXTE/1` export folder for an RSA ≥ 3072 PEM without uploading to Control, and destroys tenant keys only when frozen with a matching on-disk export fingerprint and two distinct `approvedBy` staff ids; `tenant.import_key` / `tenant.import` → SaaS cells or self-hosted installs with commands switched on, D61, NEX-135: returns the destination `tenant-import` public PEM + `pemSha256`, and imports a plain filename from `NEXUS_IMPORT_DIR` (`install_dir/imports`), re-verifies the audit chain and checkpoints, and deletes the file on success), and posts results to `POST /control/api/v1/agent/commands/{id}/result` (`rejected` on bad signature, wrong deployment, or unknown/invalid args). Each run also reports any new M83 decisions (`approved`, `denied`, `expired`, `revoked`) for command-filed requests to `POST /control/api/v1/agent/access-decisions` (ids, statuses and timestamps only — never reason text or modules), tracked in `broker_reports`. Self-hosted installs default to `NEXUS_AGENT_COMMANDS=off`; SaaS cells default to `on`; air-gapped installs or missing keys/token/deployment id make no requests.

Tenant export & import (NEX-106, NEX-119, D58, D59): on the destination install `nexus-agent import-key` ensures the non-exportable RSA-4096 Transit key `tenant-import` exists in OpenBao and prints its public PEM. On the source install `nexus-agent export-tenant <tenant-id> --to <destination.pem>` writes one `NXTE/1` encrypted file (chunked AES-256-GCM under a fresh 256-bit data key wrapped with RSA-OAEP-SHA256 for the destination PEM; refuses non-RSA or `< 3072`-bit keys), decrypts any `FieldCipher` columns inside the encrypted stream, never exports `sessions`, `scim_tokens` or `idempotency_keys` (credentials and caches, D58), records a `tenant_export` job in `install_backups`, and prints counts and sizes only. On the destination install `nexus-agent import-tenant <file.nxte>` validates format, `pemSha256`, schema revision, empty tenant, table allow-list, and platform key custody before loading all rows (except source `audit_checkpoints`) in one owner transaction, commits only after verifying the final chunk and all table counts, creates destination OpenBao keys, re-encrypts `decryptedColumns`, appends `m84.tenant.imported` and signs today's checkpoint (re-verifying the full imported chain), printing counts only.

## Nexus Control — real backend (Stage 2 build, NEX-097, NEX-100, NEX-101)

Base `/control/api/v1` on the control backend (`nexus-control-dev`, port 8100; the Control app reaches it through
`pnpm --dir frontend dev:control:real`). Same shapes, filters and page envelope as the mock above. Every route needs a
staff session: the `nexus_control_session` cookie from staff sign-in (password + one-time code), or — in `dev` and
`test` only — the `X-Nexus-Staff` header. Missing session → `401`; missing permission → `403`. Partner users only
see rows of the accounts their partner manages (others → `404`).

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/health`, `/ready` | — | `ready` checks the control database (`503` when down) |
| GET | `/auth/login?returnTo=/…` | — | redirects to the `nexus-staff` realm with PKCE and `acr_values=mfa` |
| GET | `/auth/callback` | — | refuses `acr` ≠ `mfa`, unverified email, unknown / inactive staff; sets the HttpOnly session cookie (path `/control`, 60 min) |
| POST | `/auth/logout` | — | revokes the session; `{ redirect }` = the sign-in service's sign-out address |
| GET | `/me` | signed in | `StaffSession` |
| GET | `/accounts`, `/accounts/:id` | `ctl.account.read` | filters `stage`, `deliveryModel`, `partnerId`, `region` |
| GET | `/contacts` | `ctl.account.read` | filters `accountId`, `kind` |
| GET | `/opportunities`, `/opportunities/:id` | `ctl.account.read` | filters `accountId`, `stage` |
| GET | `/contracts`, `/contracts/:id` | `ctl.account.read` | filters `accountId`, `kind`, `status` |
| GET | `/notes` | `ctl.account.read` | filter `accountId`; newest first |
| POST | `/notes` | `ctl.account.manage` | body `{ accountId, body (1–2000, trimmed) }` → `201 AccountNote`; account not visible → `404` |
| GET | `/staff-directory` | signed in | `{ id, displayName }` of every staff member |
| GET | `/partners` | `ctl.partner.read` | partner names for the Accounts page |
| GET | `/catalogue`, `/catalogue/:id` | `ctl.quote.read` | filter `kind` (NEX-102) |
| GET | `/quotes`, `/quotes/:id` | `ctl.quote.read` | filters `accountId`, `status` |
| POST | `/quotes/:id/send` | `ctl.quote.manage` | body `{ checkedByHuman? }`; draft only (`409` otherwise); an AI-drafted quote needs `checkedByHuman: true` (`400` with `details[0].path = "checkedByHuman"`) |
| GET | `/subscriptions`, `/subscriptions/:id` | `ctl.billing.read` | filters `accountId`, `status` |
| GET | `/invoices`, `/invoices/:id` | `ctl.billing.read` | filters `accountId`, `status` |
| POST | `/invoices/:id/record-transfer` | `ctl.billing.manage` | body `{ reference (3–64, our statement reference) }`; open or overdue only (`409`); one transaction: `manual` payment with the reference, invoice `paid`, dunning cleared, past-due subscriptions `active` → `{ invoice, payment }` |
| POST | `/invoices/:id/payment-link` | `ctl.billing.manage` | creates or reuses a Razorpay Payment Link (`{ url, expiresAt }`, card/UPI/netbanking only, `accept_partial: false`, billing contact name+email only) for an `open`/`overdue` INR invoice of an Indian account (else `409`; `409` if Razorpay is off; D62, NEX-107) |
| POST | `/billing/lago-webhook` | HMAC signature (`X-Lago-Signature`) | Lago webhook (NEX-111, D51): no staff cookie or dev header; raw body ≤ 256 KB verified in constant time with `NEXUS_CONTROL_LAGO_WEBHOOK_KEY` (empty key or bad signature → `401`, oversize → `413`); deduplicated by raw-body SHA-256 (`200` no-op on replay); `invoice.created` (finalized only, drafts ignored) inserts an `open` `Invoice` (`inv-` + 12 hex, `INV-<year>-<6-digit>`, tax scheme IN → `gst`, EU/GB → `vat`, else `none`; unknown account or mismatched totals → `422`) and best-effort creates a Razorpay payment link for open INR IN invoices; `invoice.payment_status_updated` (`succeeded` → `paid` + `paidAt`; `failed` stays `open`); unknown events → `200` ignored |
| POST | `/billing/razorpay-webhook` | HMAC signature (`X-Razorpay-Signature`) | Razorpay webhook (NEX-107, D62): no staff cookie or dev header; raw body ≤ 256 KB verified in constant time (hex HMAC-SHA256 with `NEXUS_CONTROL_RAZORPAY_WEBHOOK_SECRET`, missing/bad → `401`, oversize → `413`); deduped on `X-Razorpay-Event-Id`; `payment_link.paid` validates link ownership, exact amount and currency (`422` on mismatch), settles invoice + `razorpay` payment + clears dunning + activates past-due subs, then notifies Lago (`mark_paid`; retries via `billing_sync` on failure); `payment_link.expired` marks the link expired; other events `200` ignored |
| GET | `/payments` | `ctl.billing.read` | filters `invoiceId`, `status` |
| GET | `/credit-notes` | `ctl.billing.read` | filter `invoiceId` |
| GET | `/dunning`, `/dunning/:accountId` | `ctl.billing.read` | filter `stage` |
| GET | `/usage` | `ctl.usage.read` | filters `accountId`, `metric`, `tenantId`, `deploymentId`; counts only |
| GET | `/licences`, `/licences/:id` | `ctl.licence.read` | filters `accountId`, `state`, `edition` (NEX-103) |
| GET | `/licence-files/:id` | `ctl.licence.issue` | the `nexus-licence/1` file, **really signed** (Ed25519 in OpenBao Transit, key `nexus-licence`); `signingKeyId` = `nexus-licence:v<N>`; a licence without a signed file is signed on first download; installs verify it offline with the public key |
| POST | `/licences/:id/renew` | `ctl.licence.issue` | expiry and support end + 1 year (a perpetual licence stays perpetual), state `active`, new signed file and fingerprint in one transaction; revoked → `409` |
| GET | `/deployments`, `/deployments/:id` | `ctl.fleet.read` | filters `kind`, `region`, `accountId`, `health`, `channel` (NEX-113) |
| GET | `/health-signals`, `/health-signals/:deploymentId` | `ctl.fleet.read` | filter `deploymentId`; latest check-in only; not shown to partner users |
| POST | `/agent/health` | agent bearer token | `Authorization: Bearer <token>` issued by `nexus-control-agent-token` (SHA-256 stored; no staff cookie, no CSRF); body = `HealthSignal` without `deploymentId` (strict, ≤ 4 KB); `204` upserts signal and updates deployment `version`, `lastCheckInAt` (server time), `telemetryEnabled` and derived `health` (`degraded` if uptime < 99%, error rate ≥ 2%, p95 latency ≥ 1500 ms or disk ≥ 90%, else `healthy`); unknown/revoked token `401`, air-gapped `403`, > 4 KB `413`, invalid/extra field `422`, > 1 per 60 s `429` |
| GET | `/releases`, `/releases/:id` | `ctl.release.read` | filters `channel`, `status`; not shown to partner users (NEX-115) |
| POST | `/releases/:id/publish` | `ctl.release.manage` | body `{ notesReviewed? }`; draft only (`409`); AI-drafted notes without `notesReviewed: true` → `422`; requires stored `signed_manifest` verified against OpenBao `nexus-release` public keys matching version & channel (else `409`) → `Release` (NEX-130) |
| GET | `/rollouts` | `ctl.release.read` | filters `releaseId`, `status`; not shown to partner users |
| POST | `/rollouts/:id/start` | `ctl.release.manage` | no body; published release + `pending` ring + every earlier ring `done` (else `409`) → `Rollout` (`running`, `startedAt` set; real installs move themselves; `POST /agent/health` marks a running ring `done` once all its deployments report that release's version or newer) (NEX-130) |
| GET | `/agent/update` | agent bearer token | `Authorization: Bearer <token>` (same check as `/agent/health`, no cookie); returns `200 { release, manifest }` for the newest published, signed release with a stored `nexus-release/1` manifest (imported by `nexus-control-release-import`, NEX-117) on the deployment's channel newer than its version, pre-releases only on `preview`, `minUpgradeFrom` ≤ deployment version, listed in a `running` or `done` rollout — or `200 { release: null, manifest: null }`; unknown/revoked `401`, air-gapped `403`, > 1 per 60 s `429` |
| GET | `/agent/commands` | agent bearer token | `Authorization: Bearer <token>` (D60, NEX-128; no staff cookie); expires past-due rows (and fails the job step that waited, D63, NEX-139), returns up to 20 oldest unexpired `pending`/`delivered` commands as `{ items: [{ command, signature }] }` (`nexus-command/1` canonical JSON signed with OpenBao Ed25519 `nexus-command`), and marks `pending` → `delivered`; unknown/revoked `401`, air-gapped `403`, > 1 per 30 s `429` |
| POST | `/agent/commands/:id/result` | agent bearer token | body `{ status: done \| failed \| rejected, result: object ≤ 4 KB }` → `200 { id, status }`; only the deployment's own command (`404` otherwise), once only (`409` after final status or expiry; a late result expires the command and fails its job step, D63), oversize `413`, air-gapped `403`; logs ids, kind and status only |
| GET | `/tickets`, `/tickets/:id` | `ctl.ticket.read` | filters `accountId`, `status`, `priority`, `assigneeStaffId`; partners see only their accounts' tickets (NEX-122) |
| GET | `/ticket-replies` | `ctl.ticket.read` | filter `ticketId`; joined through visible tickets (never by reply id alone) |
| POST | `/tickets/:id/replies` | `ctl.ticket.reply` | body `{ body (1–5000, trimmed), internal }` → `201 TicketReply`; invisible → `404`, closed → `409`, invalid/extra field → `400 invalid_request`; assigns unassigned tickets to replier, public reply sets `waiting_customer` (clearing `resolvedAt`), internal note moves `new` → `open` and preserves other statuses (incl. `resolved` + `resolvedAt`); logs ids only |
| GET | `/sla-policies`, `/sla-policies/:slaTier` | `ctl.ticket.read` | response/resolution minute targets per tier; not shown to partner users |
| GET | `/kb-articles`, `/kb-articles/:id` | `ctl.ticket.read` | filters `locale`, `slug`; not shown to partner users |
| GET | `/extensions`, `/extensions/:id` | `ctl.extension.read` | filter `accountId`; read-only (`control_app` SELECT only, NEX-123) |
| GET | `/extension-compatibility` | `ctl.extension.read` | filters `extensionId`, `releaseVersion`, `result`; not shown to partner users |
| GET | `/projects`, `/projects/:id` | `ctl.project.read` | filters `accountId`, `status`, `kind`; read-only |
| GET | `/sandboxes`, `/sandboxes/:id` | `ctl.sandbox.read` | filters `kind`, `status`, `accountId`; unattached sales demos (`accountId: null`) are not shown to partner users |
| GET | `/deals` | `ctl.deal.read` | filters `partnerId`, `accountId`, `status`; read-only (`control_app` SELECT only); partners see only their accounts' deals (NEX-124) |
| GET | `/commissions` | `ctl.partner.read` | filters `partnerId`, `status`; not shown to partner users |
| GET | `/metrics`, `/metrics/:month` | `ctl.analytics.read` | stored monthly business snapshots (`YYYY-MM`, ARR = 12 × MRR); not shown to partner users |
| GET | `/account-health`, `/account-health/:accountId` | `ctl.analytics.read` | filter `churnRisk`; AI-estimated score + message-key reasons; partners see only their accounts' health |
| GET | `/sub-processors`, `/certifications` | `ctl.trust.read` | list only (`control_app` SELECT only); not shown to partner users (NEX-126) |
| GET | `/incidents`, `/incidents/:id` | `ctl.trust.read` | filters `status`, `severity`; newest detected first; not shown to partner users |
| GET | `/dpas` | `ctl.trust.read` | filter `accountId`; partners see only their accounts' DPAs |
| GET | `/broker-requests`, `/broker-requests/:id` | `ctl.broker.read` | filters `accountId`, `status`, `ticketId`; partners see only their accounts' requests (NEX-125) |
| POST | `/broker-requests` | `ctl.broker.request` | body `{ accountId, tenantId, ticketId?, reason, modules, mode, durationHours }`; M83 in modules → `422`, unknown account/tenant → `404`, no reachable deployment / self-hosted / air-gapped → `409`; inserts `pending` request (`acr-` + 16 hex) and queues signed `access_request.file` D60 command for the tenant's cell (24 h TTL) → `201 BrokerRequest` |
| GET | `/broker-sessions` | `ctl.broker.read` | filter `requestId`; read-only (`control_app` SELECT only); not shown to partner users |
| GET | `/break-glass-cases`, `/break-glass-cases/:id` | `ctl.broker.read` | filter `accountId`; read-only (`control_app` SELECT only); partners see only their accounts' cases |
| POST | `/agent/access-decisions` | agent bearer token | body `{ items: [{ requestId, status: approved \| denied \| expired \| revoked, decidedAt }] }` (≤ 50); updates only requests routed to the calling deployment (first decision wins; `revoked` / `ended` may follow `approved`; `expired` → `ended`); returns `{ updated, ignored }` |
| GET | `/provisioning-jobs`, `/provisioning-jobs/:id` | `ctl.provisioning.read` | filters `status`, `tenantId`; not shown to partner users (NEX-121) |
| POST | `/provisioning-jobs` | `ctl.provisioning.manage` | body `ProvisioningRequest`; visible non-self-hosted account matching `deliveryModel`, reachable cell and executive/technical contact (else `404` / `409`); creates `pending` job (`prv-` + 16 hex) and queues signed `tenant.provision` command (`ten-` + 12 hex kept internal until `create_tenant` finishes); command results advance steps and append `tenantId` to the account once; `…/advance` stays unserved (`404`) → `201 ProvisioningJob` (NEX-132) |
| POST | `/provisioning-jobs/:id/retry` | `ctl.provisioning.manage` | failed jobs only (`409` otherwise); queues a fresh signed `tenant.provision` command with the same tenant id → `200 ProvisioningJob` (NEX-132) |
| GET | `/offboarding-jobs`, `/offboarding-jobs/:id` | `ctl.provisioning.read` | filters `accountId`, `status`, `tenantId`; partners see only their accounts' offboarding jobs |
| POST | `/offboarding-jobs` | `ctl.provisioning.manage` | body `{ accountId, tenantId, recipientPem }` (RSA ≥ 3072, else `400`); tenant on visible account and in a reachable cell (else `404` / `409`); `409` if another offboarding or move is open (`pending`/`running`) for the tenant, marked by `details: [{ path: "tenantId", message: "open_job" }]` (D66, NEX-143); queues signed `tenant.freeze` → on done queues `tenant.export` → `201 OffboardingJob` (NEX-134) |
| POST | `/offboarding-jobs/:id/confirm-download` | `ctl.provisioning.manage` | marks `export_downloaded` done after `export_ready` is done (else `409`) → `200 OffboardingJob` (NEX-134) |
| POST | `/offboarding-jobs/:id/retry` | `ctl.provisioning.manage` | only a `failed` job (`409` otherwise, and `409` if another offboarding or move is open for the tenant, D66, NEX-143); re-queues the failed step's signed command — `tenant.freeze`, `tenant.export` for the stored PEM (kept until the export succeeds), or `tenant.destroy_keys` with the two approvals already given — and sets that step `running` → `200 OffboardingJob`; partners `404` (D63, NEX-139) |
| POST | `/offboarding-jobs/:id/approve-destroy` | `ctl.provisioning.manage` | four-eyes approval after `export_downloaded` is done (`409` before or if the same staff member approves twice); second distinct staff member queues signed `tenant.destroy_keys`; on done Control signs and stores a `ShredCertificate` (`shr-…`, Transit Ed25519 `nexus-shred`) and completes the job (NEX-134) |
| GET | `/shred-certificates`, `/shred-certificates/:id` | `ctl.provisioning.read` | filter `tenantId`; signed key-destruction certificates; not shown to partner users |
| GET | `/shred-certificate-keys` | public (no auth) | `{ keyId: base64Ed25519PublicKey }` for offline verification of `ShredCertificate` signatures (NEX-134) |
| GET | `/portability-jobs`, `/portability-jobs/:id` | `ctl.portability.read` | filters `accountId`, `status`, `direction`; encrypted exports always; partners see only their accounts' moves |
| POST | `/portability-jobs` | `ctl.portability.manage` | body `{ accountId, tenantId, direction, toRegion }`; region move with same region → `422`; `409` if another offboarding or move is open (`pending`/`running`) for the tenant, marked by `details: [{ path: "tenantId", message: "open_job" }]` (D66, NEX-143); queues `tenant.import_key` immediately when destination is a SaaS cell → `201 PortabilityJob` (all 7 steps `pending`, NEX-136) |
| POST | `/portability-jobs/:id/confirm` | `ctl.portability.manage` | body `{ step, pem?, fileName?, rows?, chainOk?, checkpointOk? }`; confirms the current pending staff step (`preflight`/`export_encrypted`/`import` for self-hosted, `transfer`, `cutover` updating account region/delivery model/tenants in one tx and starting a NEX-134 offboarding job for SaaS source, `shred_source` for self-hosted source); wrong step or cell-managed step → `409` (NEX-136) |
| POST | `/portability-jobs/:id/retry` | `ctl.portability.manage` | failed portability jobs only (`409` otherwise, and `409` if another offboarding or move is open for the tenant, D66, NEX-143); re-queues or resets from the failed step (a failed **Verify** on a self-hosted destination goes back to the staff **Import** step) → `200 PortabilityJob` (NEX-136, NEX-142 review) |

Partner scoping follows the mocks: rows with an account are visible when it is one the partner manages (and ticket
replies are joined through visible tickets); rows without one (catalogue, payments, credit notes, health signals,
releases, rollouts, SLA policies, KB articles, extension compatibility, unattached sandboxes, commissions, business
metrics, sub-processors, certifications, security incidents, provisioning jobs, shred certificates, broker sessions) are not shown to partner users.

## Forms and fields (M08) — real backend (NEX-200) and mock

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/custom-fields` | M08 enabled, `m08.config.read` | `?page=&pageSize=&entity=` → `Page<CustomFieldDefinition>`. The optional entity filter includes archived fields. | `400 invalid_request` for an unknown entity or invalid paging, `401`, `403` |
| `GET /api/v1/forms` | M08 enabled, `m08.config.read` | `?page=&pageSize=` → `Page<FormDefinition>` | `400`, `401`, `403` |
| `GET /api/v1/workflows` | M08 enabled, `m08.config.read` | `?page=&pageSize=` → `Page<WorkflowDefinition>` | `400`, `401`, `403` |
| `GET /api/v1/numbering-formats` | M08 enabled, `m08.config.read` | `?page=&pageSize=` → `Page<NumberingFormat>` | `400`, `401`, `403` |
| `POST /api/v1/custom-fields` | M08 enabled, `m08.config.manage` | `CustomFieldInput` → `201 CustomFieldDefinition`. The server assigns the ID, signed-in tenant, creation and update times, and sets `archived` to false. | `400 invalid_request` for invalid input or a missing default-locale label (path `label`), `401`, `403`, `409 conflict` for a key already used on the same entity in the same tenant, including archived fields. |

The real backend checks the module and permission before reading the creation request. For a tenant with multiple institutions, the first institution in ID order supplies the default locale. Validation details use only recognized top-level contract field names. Creating a field records `m08.customField.created` in the same transaction. Its change list contains the submitted field names and omits their values.

## Import & migration (M09) — real backend (NEX-203) and mock (NEX-157, NEX-162)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/import-jobs` | M09 enabled, `m09.import.read` | `?page=&pageSize=` → `Page<ImportJob>` | `400`, `401`, `403` |
| `GET /api/v1/import-jobs/:id/mappings` · `/issues` | M09 enabled, `m09.import.read` | `?page=&pageSize=` → `Page<ColumnMapping>` · `Page<ImportRowIssue>` (catalogue message keys only, never cell values) | `400`, `401`, `403`, `404` |
| `POST /api/v1/import-jobs` | M09 enabled, `m09.import.manage` (active staff profile required) | `ImportJobInput` (`{ entity, fileName, sourceFormat }`) → `201 ImportJob` (`status: uploaded`, zero rows, `templateVersion: 1`, `rollbackUntil: null`, `createdByStaffProfileId` from viewer's active staff profile) | `400 invalid_request` (bad JSON, invalid plain file name, unknown entity/format, extra fields), `401`, `403 module_disabled`, `403 forbidden` (missing permission or no active staff profile) |

On the real backend (NEX-203) the import routes read and register jobs only; file upload, parsing, dry runs and
imports come later. Job lists are ordered by `createdAt`, then `id`; issues by `rowNumber`, then `id`. A job of another
tenant is `404`. `POST` checks the module, then the permission, then the viewer's active staff profile, and only then
reads the body. The server sets the `imp-` ID, `uploaded` status, zero rows, `templateVersion: 1` and a null
`rollbackUntil`. The same transaction records `m09.importJob.created` with input field names only, never the file
name. Stored rows that break the frozen contract return `500 internal`.

## Staff admissions (M12) — real backend (NEX-185) and mock

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/enquiries` | M12 enabled, `m12.admissions.read` | `?status=&page=&pageSize=` → `Page<Enquiry>`. An unknown status returns an empty page. | `400 invalid_request` (paging), `401`, `403 module_disabled` or `forbidden`. |
| `GET /api/v1/applications` | M12 enabled, `m12.admissions.read` | `?page=&pageSize=` → `Page<Application>` with ordinary and sensitive form values combined in `answers`. | `400`, `401`, `403`. |
| `GET /api/v1/admission-offers` | M12 enabled, `m12.admissions.read` | `?page=&pageSize=` → `Page<AdmissionOffer>`. | `400`, `401`, `403`. |
| `GET /api/v1/waitlist` | M12 enabled, `m12.admissions.read` | `?page=&pageSize=` → `Page<WaitlistEntry>`. | `400`, `401`, `403`. |
| `POST /api/v1/enquiries` | M12 enabled, `m12.admissions.manage` | `EnquiryInput` (source, campusId, contactName, contactPhone, contactEmail, learnerName, programId, followUpOn) → `201 Enquiry` | `400 invalid_request` for invalid JSON, invalid fields, missing contact method or a campus/program outside the tenant. Field details use input paths. `401` for a missing session, `403` for a disabled module or missing permission. |

On the real backend, a page that discloses sensitive application answers records one `m12.application.sensitiveRead` event in the request transaction. It targets `applicationList` and records only the field name `answers`.

Lists preserve insertion order within the tenant. The backend checks the module and permission before validating the enquiry body. It chooses the institution from the program, then the campus, then the viewer’s staff profile, then the first institution by ID. If none exists it returns `400 invalid_request`. The assignee is the viewer’s staff profile or null. The server sets the tenant, `enq-` ID, timestamps and `new` status. Campaign code and lost reason start as null. The same transaction records `m12.enquiry.created` with input field names only.

## Admissions enquiry forms (M12) — real backend (NEX-204) and mock (NEX-186, NEX-201)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/public/enquiry-forms/:formId` | Public (no session) | — → `PublicEnquiryForm` (`id`, `institutionName`, `institutionType`, `defaultLocale`, `supportedLocales`, active `programs` and `campuses` as `{ id, name }` only, D79) | `404 not_found` for an unknown form ID, disabled M12 or suspended institution. |
| `POST /api/v1/public/enquiry-forms/:formId/enquiries` | Public (no session) | `PublicEnquiryInput` (`learnerName`, `contactName`, phone or email, optional `programId`/`campusId`, `consent: true`, empty honeypot `website`) → `202 PublicEnquiryReceipt` (`{ received: true }`, never echoes data). Stores a `new` / `public_form` enquiry with no assignee in the form's tenant; a filled `website` returns the same `202` and stores nothing. | `400 invalid_request` with field `details[].path` (incl. foreign program/campus), `404 not_found`, `429 rate_limited`. |
| `GET /api/v1/enquiry-forms` | M12 enabled, `m12.admissions.manage` | `?page=&pageSize=` → `Page<EnquiryFormSummary>` (the signed-in tenant's public form IDs) | `400`, `401`, `403 module_disabled` or `forbidden`. |

On the real backend (D81) both public routes count the request in Valkey **before** the form lookup, so unknown IDs and
honeypot posts count too: posts 5 per client IP per 10 minutes and 100 per form ID per hour, form reads 60 per client
IP per 10 minutes. Over a limit, or when Valkey is unavailable (fail closed), the answer is `429 rate_limited` (detail
path `""`) with `Retry-After` in seconds. Keys hold only SHA-256 hashes of the IP and form ID; IPs are never logged or
stored, and the client IP is the socket address (no forwarded headers yet). An unknown form ID, M12 switched off, a
suspended institution, a frozen tenant or a tenant served by another region all return the same `404 not_found`.
A stored enquiry records `m12.enquiry.publicReceived` (system actor, input field names only, no values).

## Families and guardians (M14) — real backend (NEX-202) and mock

| Method and path | Result |
|---|---|
| `GET /api/v1/households` | `Page<Household>`. A viewer with `m14.family.read` sees every household in the tenant, including households without a matching learner record. Other viewers see households containing at least one learner in their family scope. |
| `GET /api/v1/guardian-relationships` | `Page<GuardianRelationshipView>`. Accepts an optional `learnerPersonId`. Every viewer can see the pickup right for a visible learner. Only viewers with `m14.family.read_restricted` receive the court-order note. Other viewers receive `courtOrderNote: null`. |
| `GET /api/v1/authorised-pickups` | `Page<AuthorisedPickup>`. Accepts an optional `learnerPersonId`. |

Both learner-filtered lists use M13 learner person IDs. Tenant-wide readers see all such learners in the tenant. Family scope includes the viewer and their linked learners when they have a learner record. A viewer without tenant-wide access or a family learner receives `403 forbidden`. A learner filter outside an otherwise valid scope returns `404 not_found`.
All three routes require a session (`401`) and an enabled M14 entitlement (`403 module_disabled`). Lists accept `page` and `pageSize` and return `400 invalid_request` for invalid paging.
A page that discloses one or more court-order notes records one `m14.guardianRelationship.sensitiveRead` event in the request transaction. Its target is the selected learner person ID or `guardianRelationshipList`. The change contains only the field name `courtOrderNote`.

## Learner records (M13) — real backend (NEX-184) and mock

All four routes require an enabled M13 entitlement. Viewers with `m13.learner.read` can read all learners in their tenant. Other viewers can read their own record and those of learners linked to them as a guardian. A viewer with no read permission and no family learner receives `403 forbidden`. An unknown, foreign or out-of-family learner ID within an otherwise permitted request returns `404 not_found`.

| Method & path | Output |
|---|---|
| `GET /api/v1/learners` | `Page<Learner>` |
| `GET /api/v1/learners/:id` | `Learner` |
| `GET /api/v1/learners/:id/enrolments` | `Page<Enrolment>` |
| `GET /api/v1/learners/:id/documents` | `Page<LearnerDocument>` (metadata only) |

Lists accept `page` and `pageSize`. Invalid paging returns `400 invalid_request`. A missing session returns `401` and a disabled module returns `403 module_disabled`.
Family and viewers with `m13.learner.read_restricted` receive health flags and sensitive custom field values. Other viewers receive `healthFlags: []` and only unrestricted custom fields. When a response discloses sensitive data about a non-family learner, the backend records one `m13.learner.sensitiveRead` event in the request transaction. Its target is the learner ID or `learnerList`, and its changes contain only the disclosed field names.

## Academic structure (M15) — real backend (NEX-183) and mock

All routes require an enabled M15 entitlement. The backend records `m15.classGroup.created` in the same transaction as a successful creation. Its change list contains input field names only. Codes are compared case-insensitively within an academic year.

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/programs` · `/year-levels` · `/class-groups` · `/subjects` | `m15.structure.read` | `?page=&pageSize=` → `Page<Program>` · `Page<YearLevel>` · `Page<ClassGroup>` · `Page<Subject>` | `400`, `401`, `403` |
| `GET /api/v1/subject-offerings` | `m15.structure.read` | `?academicYearId=&page=&pageSize=` → `Page<SubjectOffering>` | `400`, `401`, `403`, `404` (unknown or other tenant's `academicYearId`) |
| `POST /api/v1/class-groups` | `m15.structure.manage` | `ClassGroupInput` → `201 ClassGroup` (`id`, `tenantId`, `institutionId`, timestamps server-set) | `400 invalid_request` (bad body, or `programId` / `academicYearId` / `yearLevelId` / `campusId` / `homeroomStaffProfileId` outside tenant, or `yearLevelId` not in `programId`), `401`, `403`, `409 conflict` (duplicate `code` in the same academic year) |

## Timetable & scheduling (M16) — real backend (NEX-187) and mock (NEX-157, NEX-165)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/rooms` · `/bell-schedules` | M16 enabled, `m16.timetable.read` | `?page=&pageSize=` → `Page<Room>` · `Page<BellSchedule>` | `400`, `401`, `403` |
| `GET /api/v1/timetable-slots` | M16 enabled, `m16.timetable.read` (guardians/learners scoped to active family enrolments) | `?classGroupId=&staffProfileId=&page=&pageSize=` → `Page<TimetableSlot>` | `400`, `401`, `403`, `404` (foreign `classGroupId` or `staffProfileId`) |
| `GET /api/v1/teacher-load` | M16 enabled, `m16.timetable.read` (staff only) | `?academicYearId=&page=&pageSize=` → `Page<TeacherLoad>` | `400`, `401`, `403` (non-staff), `404` (foreign `academicYearId`) |
| `POST /api/v1/timetable-slots` | M16 enabled, `m16.timetable.manage` | `TimetableSlotInput` → `201 TimetableSlot` (`id`, `tenantId`, timestamps server-set) | `400 invalid_request` (top-level paths only; invalid input, or `subjectOfferingId` / `roomId` / `staffProfileIds` / `academicYearId` / `periodId` outside tenant or mismatched), `401`, `403 module_disabled`, `403 forbidden`, `409 conflict` (`details: [{ path }]` with `roomId`, `staffProfileIds` or `subjectOfferingId` on same-weekday overlapping time and effective dates; null `effectiveTo` is open) |

On the real backend (NEX-187) lists keep insertion order. `POST` checks the module and permission before reading the
body; field errors name input keys only ("Invalid timetable slot field"; none for unknown keys or bad JSON), then the
reference checks and the clash checks (room, then staff, then class group) run in the mock's order. The same
transaction records `m16.timetableSlot.created` with input field names only. Teacher load is computed from the slots
on each request (`maxWeeklyPeriods: null`, `overloaded: false`).

## Attendance (M17) — real backend (NEX-205) and mock (NEX-166)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/attendance-sessions/:id/roster` | M17 enabled, staff with `m17.attendance.read` | `?page=&pageSize=` → `Page<AttendanceRosterEntry>` containing learner ID and nullable roll number, ordered by roll number then learner ID | `400` invalid paging, `401`, `403`, `404` unknown or foreign session |
| `POST /api/v1/attendance-sessions/:id/marks` | M17 enabled, active staff with `m17.attendance.mark` | `AttendanceMarkInput` → `201 AttendanceMark`. Send `Idempotency-Key` for replay. | `400 invalid_request` for invalid input or off-roster `learnerId`, `401`, `403`, `404` unknown or foreign session, `409 conflict` on `status` when the session is closed |

Roster membership uses the class group and session date, including each end of the enrolment period. A session without a class group has an empty roster. Each mark appends a manual record with server-assigned ID, tenant, session, timestamp, staff profile and device field. A repeated key in the same tenant returns the first mark.

On the real backend (NEX-205) all M17 routes run as in the mock, plus:
- `GET /api/v1/attendance-sessions?classGroupId=` (staff with `m17.attendance.read`), `GET …/:id/marks` (any M17
  user: staff with read see every mark, everyone else only their family's learners or `403`; `note` is null without
  `m17.attendance.mark`) and `GET /api/v1/leave-requests` (`m17.leave.decide` sees all; other staff `403`; families
  see their learners).
- Mark notes and leave reasons are stored encrypted. A page that shows a decrypted note or reason records one
  `m17.attendanceMark.sensitiveRead` / `m17.leaveRequest.sensitiveRead` event (field name only).
- Marks are append-only. A replay with the same `Idempotency-Key` returns the stored `201` mark without a second write
  or audit row, so the offline outbox can retry safely. `m17.attendanceMark.created` lists field names; `note` is
  marked sensitive. `deviceId` stays null until the outbox sends it (NEX-199).

## Fees & payments (M18) — real backend (NEX-188) and mock (NEX-158, NEX-167)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/fee-heads` · `/fee-plans` · `/concessions` · `/fee-refunds` | M18 enabled, `m18.fees.read` | `?page=&pageSize=` → `Page<FeeHead>` · `Page<FeePlan>` · `Page<Concession>` · `Page<FeeRefund>` | `400`, `401`, `403` |
| `GET /api/v1/fee-invoices` | M18 enabled (`m18.fees.read` for all, else family learners only; staff without read → `403`) | `?learnerId=&status=&page=&pageSize=` → `Page<FeeInvoice>` | `400`, `401`, `403`, `404` (foreign or out-of-family `learnerId`) |
| `GET /api/v1/fee-payments` | M18 enabled (`m18.fees.read` for all, else payments whose invoices are all in the family) | `?invoiceId=&page=&pageSize=` → `Page<FeePayment>` | `400`, `401`, `403`, `404` (foreign or out-of-family `invoiceId`) |
| `POST /api/v1/fee-payments` | M18 enabled, active staff profile with `m18.fees.manage` | `FeePaymentInput` (`cash`, `cheque` or `bank_transfer`; optional `Idempotency-Key` header for offline L2 replay) → `201 FeePayment` (`status: succeeded`, `gatewayReference: null`, `receiptNumber` `R-` + 6 digits, `payerPersonId` from first invoice's learner). Applies oldest due invoice first and updates `paid` and `status`. | `400 invalid_request` (top-level paths only: bad input, closed/foreign invoice, currency mismatch, or `amount` > sum of balances with path `amount`), `401`, `403 module_disabled`, `403 forbidden` |
| `POST /api/v1/journal-entries` | M19 enabled, `m19.accounts.manage` | `JournalEntryInput` (institutionId, postedOn, reference, currency and lines) → `201` with the `JournalEntry` with source `manual`, a new identifier and `createdAt` at submission. Each row must have a non-zero debit or credit, the totals must match, and each account must be active in the selected institution. | `400 invalid_request` (top-level field paths, no data values), `401`, `403 module_disabled`, `403 forbidden` |

A repeated `Idempotency-Key` in the same tenant returns the first payment with `201` without applying it a second time.

On the real backend (NEX-188) every M18 route answers as the mock. A manual payment locks the selected invoices,
applies the amount oldest due date first and sets each invoice to `part_paid` or `paid` in the same transaction.
Receipt numbers (`R-` and 6 digits) follow one sequence per tenant. A replay with the same `Idempotency-Key` returns the
stored `201` payment without applying it again. `m18.feePayment.created` lists input field names only. Concession and
refund reasons are stored encrypted; a page that shows them records one `m18.concession.sensitiveRead` /
`m18.feeRefund.sensitiveRead` event (field name only).

On the real backend (NEX-206) the M19 routes (ledger accounts, journal entries, budgets) answer as the mock;
journal entries list newest first. `POST /api/v1/journal-entries` checks the module and permission before the body,
names input keys in contract order ("Invalid journal entry field"; none for unknown keys or bad JSON), applies the
balance rule only after every field parsed, then checks the institution and the active accounts of that
institution. Posted entries are never updated or deleted, the database rejects an unbalanced entry, and
`m19.journalEntry.created` lists input field names only.

## Assessment & gradebook (M20) — real backend (NEX-189) and mock (NEX-158, NEX-169)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/grading-schemes` · `/rubrics` | M20 enabled, `m20.marks.read` | `?page=&pageSize=` → `Page<GradingScheme>` · `Page<Rubric>` | `400`, `401`, `403` |
| `GET /api/v1/assessments` | M20 enabled, `m20.marks.read` | `?classGroupId=&page=&pageSize=` → `Page<Assessment>` | `400`, `401`, `403`, `404` (unknown or foreign `classGroupId`) |
| `GET /api/v1/assessments/:id/roster` | M20 enabled, `m20.marks.read` | `?page=&pageSize=` → `Page<AttendanceRosterEntry>` for learners enrolled effective today in the offering's class group, ordered by roll number then learner ID | `400`, `401`, `403`, `404` (unknown or foreign assessment) |
| `GET /api/v1/assessments/:id/marks` | M20 enabled (`m20.marks.read` for all; else family learners on published assessments only, `remark` masked) | `?page=&pageSize=` → `Page<MarkEntry>` | `400`, `401`, `403`, `404` |
| `PUT /api/v1/assessments/:id/marks/:learnerId` | M20 enabled, active staff profile with `m20.marks.enter` | `MarkEntryInput` (`marks`, `absent`, `rubricScores`, `remark`; send `Idempotency-Key` for offline L2 replay) → `200 MarkEntry` (upserts learner's entry keeping its `id`, sets `enteredByStaffProfileId`, `enteredAt` now, `deviceId: null`) | `400 invalid_request` (paths only, never values: `learnerId` off roster, `marks` > `maxMarks` or bad step, invalid `rubricScores`, bad `remark`), `401`, `403`, `404` (unknown or foreign assessment), `409 conflict` (path `status` when assessment is not `open` or `marking`) |

A repeated `Idempotency-Key` in the same tenant returns the stored `200 MarkEntry` without reapplying the write.

On the real backend (NEX-189) the M20 routes answer as the mock. `PUT …/marks/:learnerId` keeps one entry per
assessment and learner (an update keeps the id) and checks module → `m20.marks.enter` → active staff profile →
assessment → open or marking → body → roster (today) → maximum → rubric. A replay with the same `Idempotency-Key`
returns the stored `200` entry. Remarks are stored encrypted, shown only with `m20.marks.read`, and a page that shows
one records `m20.markEntry.sensitiveRead`; `m20.markEntry.saved` lists field names (`remark` marked sensitive).

## Exams (M21) — real backend (NEX-207) and mock (NEX-170)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `POST /api/v1/exam-papers/:id/seat-plan` | M21 enabled, `m21.exams.manage`, active staff profile | Empty body or `{}`; send `Idempotency-Key`. Returns `200 Page<SeatAssignment>` for the generated plan. | `400 invalid_request` (`roomIds` for insufficient room capacity), `401`, `403 module_disabled` or `forbidden`, `404` for an unknown or foreign paper, `409 conflict` (`status` unless the exam is planned or scheduled) |

The plan uses the subject offering’s class group on the paper date. Learners are ordered by numeric roll number (missing numbers last), then learner ID. Rooms fill in paper order up to capacity, with unlimited places for a null capacity. Seat labels start at A1 in the first room, B1 in the second. A successful write replaces only that paper’s seats. An error preserves existing assignments. Reusing a successful key within the same tenant returns the original response.

On the real backend (NEX-207) the M21 routes answer as the mock. `POST /api/v1/exam-papers/:id/seat-plan` checks the
module, `m21.exams.manage` and an active staff profile, then the paper, the exam and its status, seats the paper-date
roster in roll order room by room up to capacity (`A1`, `A2`, … `B1`, …; a room without capacity takes everyone
left) and replaces the paper's seats in the same transaction. It answers `200` with the first page (page 1, page
size 200, total). A replay with the same `Idempotency-Key` returns the stored response. `m21.seatPlan.generated`
records the paper only. Revaluation reasons are stored encrypted; a page that shows them records
`m21.revaluationRequest.sensitiveRead`.

## Report cards (M22) — real backend (NEX-190) and mock (NEX-171)

| Method & path | Access | Input / output | Errors |
|---|---|---|---|
| `GET /api/v1/report-cards` | M22 enabled. Staff with `m22.reports.read` see tenant cards. Families see only their own published cards. | Optional `learnerId`, staff-only `classGroupId`, and paging → `Page<ReportCard>`. Group selection matches enrolments in the card's academic year. | `401`, `403`, `404` for an inaccessible learner or unknown staff-selected group |
| `POST /api/v1/report-cards/:id/status` | M22 enabled and `m22.reports.publish` | `ReportCardStatusInput` → `200 ReportCard` | `400 invalid_request` for an invalid body, `401`, `403`, `404` for an unknown or foreign card, `409 conflict` for an invalid move |

Allowed moves are draft → approved, approved → published, and published → withdrawn. Each successful move sets `updatedAt` to the current UTC time. Publishing sets `publishedAt` to that same time. Withdrawal clears it. Invalid bodies and transitions report the field path `status`. Rejected writes preserve the card.

## Issued documents (M23) — real backend (NEX-190) and mock (NEX-172)

| Method & path | Access | Input / output | Errors |
|---|---|---|---|
| `GET /api/v1/issued-documents` | M23 enabled. Staff with `m23.documents.read` see tenant documents with revocation reasons. Families see only their own learners' documents with `revokedReason` redacted to `null` (V-7); staff letters (`learnerId: null`) are excluded. | Optional `learnerId` and paging → `Page<IssuedDocumentRead>` | `401`, `403`, `404` for an inaccessible or foreign `learnerId` |
| `POST /api/v1/issued-documents/:id/revoke` | M23 enabled and `m23.documents.issue` | `IssuedDocumentRevokeInput` (`{ reason }`, trimmed 1–300 chars) → `200 IssuedDocument` (`revoked: true`, `revokedReason` set) | `400 invalid_request` (path `reason`), `401`, `403 module_disabled` or `forbidden`, `404` for an unknown or foreign document, `409 conflict` (path `revoked`) when already revoked |

Error details carry field paths only, never learner names, document numbers, verification codes or revocation reasons (V-7). Rejected writes leave the document unchanged.

On the real backend (NEX-190) M22 and M23 answer as the mock. Report card status changes follow draft → approved →
published → withdrawn (`publishedAt` set only while published); `m22.reportCard.statusChanged` records the field
name. Revoking a document stores its reason encrypted; `m23.issuedDocument.revoked` marks `reason` sensitive.
Report card remarks and revocation reasons are stored encrypted; families see published cards of their learners and
never a revocation reason; a page that shows a remark or reason records `m22.reportCard.sensitiveRead` /
`m23.issuedDocument.sensitiveRead` (field name only).

## Communication (M24) — real backend (NEX-191) and mock (NEX-159, NEX-173)

| Method & path | Access | Input / output | Errors |
|---|---|---|---|
| `GET /api/v1/message-threads` · `/message-threads/:id/messages` | M24 enabled, `m24.messages.read` (only threads the viewer participates in) | Paging → `Page<MessageThread>` · `Page<ThreadMessage>` | `400`, `401`, `403`, `404` for a non-participating or foreign thread |
| `POST /api/v1/message-threads/:id/messages` | M24 enabled, `m24.messages.send` (only threads the viewer participates in) | `ThreadMessageInput` (`{ body }`, trimmed 1–4000 chars; send `Idempotency-Key` for offline L2 replay) → `201 ThreadMessage` (`senderPersonId` = viewer, `readByPersonIds` = `[sender]`, `deviceId: null`, updates thread `lastMessageAt`) | `400 invalid_request` (path `body`), `401`, `403 module_disabled` or `forbidden`, `404` for a non-participating or foreign thread, `409 conflict` (path `archived`) when the thread is archived |
| `GET /api/v1/notices` | M24 enabled, `m24.notices.read` (all tenant notices with `m24.notices.publish`, else published unexpired audience notices) | Paging → `Page<Notice>` | `400`, `401`, `403` |
| `GET /api/v1/meeting-slots` · `/meeting-bookings` | M24 enabled, `m24.meetings.read` (all bookings with `m24.meetings.manage`, else guardian own bookings or staff slot bookings with `note` masked) | Optional `staffProfileId` on slots + paging → `Page<MeetingSlot>` · `Page<MeetingBooking>` | `400`, `401`, `403`, `404` for a foreign `staffProfileId` |

A repeated `Idempotency-Key` in the same tenant returns the stored `201 ThreadMessage` without appending a duplicate. Error details carry field paths only, never message bodies or participant names (V-7).

On the real backend (NEX-191) M24 answers as the mock. Message bodies and booking notes are stored encrypted. A
thread's messages are shown only to its participants and each page records `m24.threadMessage.sensitiveRead`;
bookings show a note only to `m24.meetings.manage` or the booking guardian (`m24.meetingBooking.sensitiveRead`).
A reply checks the module, `m24.messages.send`, the viewer's thread, then archived, then the body; it sets the
thread's `lastMessageAt`, records `m24.threadMessage.sent` (`body` marked sensitive) and replays safely with the same
`Idempotency-Key`. Notices: publishers see all; others see published, live notices addressed to everyone, their
family's active class groups, their system role key or their person ID.

## Portal homes and dashboards (M25–M28) — real backend (NEX-192) and mock (NEX-174–177)

| Method & path | Permission | Output | Errors |
|---|---|---|---|
| `GET /api/v1/me/home` | M28 enabled, any role profile in the tenant | `RoleHome`: `leader` with `m28.dashboards.read`, else `staff` with a staff profile, else `family` (guardian) or `learner`; counts only | `401`, `403` (no profile or no fitting role), `403 module_disabled` |
| `GET /api/v1/dashboards/kpis` | M28 enabled, `m28.dashboards.read` | `Kpi[]`: attendance percent, fees collected and outstanding (tenant currency, non-draft, non-void invoices), open applications, active learners | `401`, `403` |

Family and learner homes count this week's absences (Monday to today in the tenant's time zone) and invoices with an
open balance; staff homes count today's sessions they take, of their slots or of their homeroom groups, and pending
leave of learners in their groups. Messages and notices cards appear only when M24 is on and the viewer can read
them. The tenant's time zone and currency come from its first institution. Every value is a count or an aggregate;
no other person's data is returned (G-6, V-7).

## Year-end rollover (M86) — real backend (NEX-193) and mock (NEX-178, NEX-208)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/rollover-runs` · `/rollover-runs/:id/decisions` | M86 enabled, `m86.rollover.read` | `?page=&pageSize=` → `Page<RolloverRun>` · `Page<PromotionDecision>` | `401`, `403`, `404` (unknown run) |
| `POST /api/v1/rollover-runs` | M86 enabled, `m86.rollover.manage`, active staff profile | `RolloverRunInput` → `201 RolloverRun` (`dry_run_ready`, counts, decisions by D84) | `400` (fields; unknown institution or year), `403`, `409` path `fromAcademicYearId` (a run is already open) |
| `PUT /api/v1/rollover-runs/:id/decisions/:decisionId` | as above | `PromotionDecisionInput` → `200 PromotionDecision` (overriding staff profile set; run counts recomputed) | `400` (fields; `toClassGroupId` not in the to-year), `403`, `404`, `409` path `status` (run not `dry_run_ready`) |
| `POST /api/v1/rollover-runs/:id/confirm` | as above | → `200 RolloverRun` `completed`, `rollbackUntil` = now + 14 days | `403`, `404`, `409` path `status` |
| `POST /api/v1/rollover-runs/:id/rollback` | as above | → `200 RolloverRun` `rolled_back` | `403`, `404`, `409` path `rollbackUntil` (window closed) |

The checks run in this order: module, permission, active staff profile, run and decision, state, body. The mock does
not move enrolments; the real backend (NEX-193) applies and reverses them as D84 describes: confirm closes each
from-year enrolment (`completed`, ending the day before the to-year starts), opens the new one for promote / detain
and marks graduates and transfers on the learner, all in one transaction; roll back inside the 14-day window restores
every enrolment and learner status exactly. Audit events `m86.rolloverRun.created`, `…decisionOverridden`,
`…confirmed`, `…rolledBack` carry field names only.

## Curriculum & lesson planning (M29) — real backend (NEX-280) and mock (NEX-222, NEX-226, NEX-261)

The real backend serves every route below with the same shapes, checks, order and errors as the mock, under the tenant's row-level security. `Idempotency-Key` replays return the stored response. Each lesson-plan write records an audit event `m29.lessonPlan.created`, `…updated`, `…submitted`, `…reviewed` or `…delivered` with field names only.

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/outcome-frameworks` · `/outcomes` · `/outcome-mappings` | M29 enabled, `m29.curriculum.read` | Optional `frameworkId` on outcomes/mappings + paging → `Page<OutcomeFramework>` · `Page<Outcome>` · `Page<OutcomeMapping>` | `400`, `401`, `403`, `404` (foreign `frameworkId`) |
| `GET /api/v1/syllabus-units` · `/syllabus-coverage` | M29 enabled, `m29.curriculum.read` | Optional `subjectId` on units; required `subjectOfferingId` on coverage → `Page<SyllabusUnit>` · `{ coverage: SyllabusCoverage, entries: CoverageEntry[] }` | `400`, `401`, `403`, `404` (foreign `subjectId` or `subjectOfferingId`) |
| `GET /api/v1/lesson-plans` | M29 enabled, `m29.curriculum.read` + (`m29.lessonplan.write` or `m29.lessonplan.review`) | Optional `subjectOfferingId` + paging → `Page<LessonPlan>` | `400`, `401`, `403`, `404` (foreign `subjectOfferingId`) |
| `POST /api/v1/lesson-plans` | M29 enabled, active staff profile with `m29.lessonplan.write` | `LessonPlanInput` (`staffProfileId` = caller's active staff profile; send `Idempotency-Key` for offline L2 replay) → `201 LessonPlan` (`status: "draft"`, review fields `null`, timestamps server-set) | `400 invalid_request` (top-level paths only: bad body, or `subjectOfferingId` / `timetableSlotId` / `topicIds` / `outcomeIds` outside tenant, or topic not in offering's subject), `401`, `403 module_disabled`, `403 forbidden` (missing permission, no active staff profile, or mismatched `staffProfileId`) |
| `PUT /api/v1/lesson-plans/:id` | M29 enabled, active staff profile with `m29.lessonplan.write` | `LessonPlanInput` (send `Idempotency-Key` for offline L2 replay) → `200 LessonPlan` (preserves `status` `draft` or `returned` and existing review fields; updates `updatedAt`) | `400 invalid_request` (same reference checks as `POST`), `401`, `403 module_disabled`, `403 forbidden` (plan owned by another staff profile or mismatched `staffProfileId`), `404 not_found` (unknown or foreign plan), `409 conflict` (path `status` when plan is not `draft` or `returned`) |
| `POST /api/v1/lesson-plans/:id/submit` | M29 enabled, active staff author with `m29.lessonplan.write` | Strict `{}` → `200 LessonPlan` with status `submitted` and cleared review fields | `400`, `401`, `403`, `404` (unknown or foreign plan), `409` (requires draft or returned) |
| `POST /api/v1/lesson-plans/:id/review` | M29 enabled, active staff reviewer with `m29.lessonplan.review` | `{ decision: "approve" \| "return", note: string \| null }` → `200 LessonPlan` with decision status, reviewer, timestamp and note. Text must be 1–1,000 characters after trimming. Returning requires a note. | `400`, `401`, `403` (includes self-review), `404` (unknown or foreign plan), `409` (requires submitted) |
| `POST /api/v1/lesson-plans/:id/delivered` | M29 enabled, active staff author with `m29.lessonplan.write` | `{ deliveredOn: "YYYY-MM-DD" }` → `200 LessonPlan` with status `delivered`. Each topic receives a covered entry for this offering with the date and plan ID. | `400` (includes a date after today in the institution's time zone), `401`, `403`, `404` (unknown or foreign plan), `409` (requires approved) |

A repeated `Idempotency-Key` for the same tenant, caller, plan and action returns the stored `201` / `200` `LessonPlan` without reapplying the write. Error details carry top-level field paths only, never lesson text or staff names (V-7).

## Courses & discussions (M30) — real backend (NEX-281, NEX-339) and mock (NEX-222, NEX-227)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/course-spaces` · `/course-spaces/:id` | M30 enabled, `m30.course.read` (`m30.course.manage` sees all tenant spaces; others see published spaces they teach or are enrolled in) | Paging on list → `Page<CourseSpace>` · `CourseSpace` | `400`, `401`, `403`, `404` (unknown, foreign or inaccessible space) |
| `GET /api/v1/course-spaces/:id/modules` · `/items` | M30 enabled, `m30.course.read` + space access (`m30.course.manage` includes unpublished items) | Paging → `Page<CourseModule>` · `Page<CourseItem>` | `400`, `401`, `403`, `404` |
| `GET /api/v1/course-spaces/:id/progress` | M30 enabled, `m30.course.read` + space access (managers and space teachers see all learners' progress rows; learners see only their own; non-managers have unpublished item IDs stripped) | Paging → `Page<CourseProgress>` | `400`, `401`, `403`, `404` |
| `GET /api/v1/course-spaces/:id/threads` · `/threads/:id/posts` | M30 enabled, `m30.course.read` + space access (hidden posts included only with `m30.discussion.moderate`) | Paging → `Page<DiscussionThread>` · `Page<DiscussionPost>` | `400`, `401`, `403`, `404` (unknown, foreign or inaccessible thread/space) |
| `POST /api/v1/threads/:id/posts` | M30 enabled, `m30.course.read` + space access + active role profile in tenant | `DiscussionPostInput` (`{ parentPostId, body }`, trimmed 1–5,000 chars; send `Idempotency-Key` for offline L2 replay) → `201 DiscussionPost` (`authorProfileId` = caller's active role profile in tenant, `hidden: false`, `hiddenByProfileId: null`, `editedAt: null`; increments thread `postCount` and sets `lastPostAt`) | `400 invalid_request` (top-level paths only: invalid body/extra key, or `parentPostId` not a visible post of the same thread), `401`, `403 module_disabled` or `forbidden` (missing permission or no active role profile), `404 not_found` (unknown, foreign or inaccessible thread/space), `409 conflict` (path `locked` when thread is locked) |

A repeated `Idempotency-Key` for the same tenant, thread and caller profile returns the stored `201 DiscussionPost` without duplicating the post or double-incrementing `postCount`. The real backend keeps the key on the post, so a replay after the 24-hour idempotency window still returns the stored post (even if the thread was locked meanwhile). Lists are ordered by id; modules and items by order; progress by learner; posts by creation time. Each reply writes the audit event `m30.discussionPost.created` (field names only; the body is marked sensitive and never logged). Failure to decrypt or store sealed post text returns `500` with a generic message. Error details carry top-level field paths only, never post bodies or author details (V-7).

## Content studio (M31) — real backend (NEX-282, NEX-328) and mock (NEX-222, NEX-228, NEX-268)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/content-items` · `/content-items/:id` | M31 enabled, `m31.content.read` (`m31.content.manage` sees all tenant items; others see `published` items only) | Paging on list → `Page<ContentItem>` · `ContentItem` | `400`, `401`, `403`, `404` (unknown, foreign or non-published item for non-managers) |
| `GET /api/v1/content-assets` | M31 enabled, `m31.content.read` (`m31.content.manage` sees all stored tenant assets. Other readers see stored assets referenced by visible published items.) | Paging → `Page<ContentAsset>` | `400`, `401`, `403` |
| `POST /api/v1/content-assets/uploads` | M31 enabled, `m31.content.manage` | `Idempotency-Key` and `{kind, fileName, contentType, sizeBytes, sha256}` → `201 {contentAssetId, upload: {url, fields, expiresAt}}`. Send the returned fields and the file as a multipart POST to the upload URL within 15 minutes. | `400` missing or invalid key, `401`, `403`, `409` key reused for a different request or still processing, `422` invalid upload input, `503` storage unavailable |
| `POST /api/v1/content-assets/:id/complete` | M31 enabled, `m31.content.manage` | Verifies size, content type and SHA-256 on a private copy and deletes the upload object. Returns `200 ContentAsset` on success and on subsequent completion requests. | `401`, `403`, `404` unknown, foreign or without a file key, `422` path `file` for missing or mismatched bytes, `503` storage unavailable |
| `GET /api/v1/content-assets/:id/file` | M31 enabled, `m31.content.read`, same visibility as the asset list | `200 {url, expiresAt}` for an attachment download valid for up to five minutes, including SVG files. | `401`, `403`, `404` unknown, foreign, hidden, pending or metadata-only asset, `503` storage unavailable |
| `GET /api/v1/content-attempts` | M31 enabled, `m31.content.read` (`m31.content.manage` sees all tenant attempts; learners see only their own) | Optional `contentItemId` + paging → `Page<ContentAttempt>` | `400`, `401`, `403`, `404` (unknown, foreign or inaccessible `contentItemId`) |
| `POST /api/v1/content-items` | M31 enabled, `m31.content.manage`, active caller profile | Strict `ContentLessonInput` with title, language, outcome IDs and 1–200 ordered blocks → `201 ContentItem`. Creates a version 1 draft lesson owned by the caller’s institution, with the caller’s creator profile, `aiAssisted: false` and `accessibility: null`. | `400` malformed JSON, `401`, `403`, `422 invalid_request` for invalid input or references |
| `PUT /api/v1/content-items/:id` | M31 enabled, `m31.content.manage` | Same input → `200 ContentItem`. Updates a draft lesson, keeps its creator and AI-assisted label, clears accessibility and refreshes `updatedAt`. | `400`, `401`, `403`, `404` unknown or foreign item, `409 conflict` for another kind or status, `422 invalid_request` for invalid input or references |
| `POST /api/v1/content-items/:id/accessibility-check` | M31 enabled, `m31.content.manage` | Empty body or strict `{}` (send `Idempotency-Key` for offline L2 replay) → `200 ContentItem` with recomputed `accessibility` (`checkedAt` = now; video item/block without captions → `missing_captions` error; audio item without transcript → `missing_transcript` error; image block without alt text → `missing_alt_text` error; markdown heading skipping a level → `heading_order` warning) and new `updatedAt` | `400 invalid_request` (non-empty/extra body fields), `401`, `403 module_disabled` or `forbidden`, `404 not_found` (unknown or foreign item), `409 conflict` (path `accessibility` if a published item fails with errors) |
| `POST /api/v1/content-items/:id/publish` | M31 enabled, `m31.content.publish` | Empty body or strict `{}` (send `Idempotency-Key` for offline L2 replay) → `200 ContentItem` (`status: "published"`, recomputed `accessibility`, new `updatedAt`, parsed with `ContentItemSchema`; warnings allowed; human caller publishes `aiAssisted` items too) | `400 invalid_request`, `401`, `403 module_disabled` or `forbidden`, `404 not_found` (unknown or foreign item), `409 conflict` (path `status` if already `published` or `archived`; path `accessibility` if the recomputed check has any `error`, storing the check on the item and returning no item text) |

A repeated `Idempotency-Key` for the same tenant, item, caller and action returns the stored `201` / `200` `ContentItem` without re-running the check or failing with a status conflict. Error details carry field paths only, never item titles, block text or personal data (V-7).

Lesson creates and edits accept an `Idempotency-Key` for offline replay. Outcomes and all referenced assets must belong to the caller’s tenant. Image, video and caption references must match their asset kinds. Pending assets are treated as unknown references. Items that already reference a pending asset are hidden from reads, accessibility checks and publishing until the asset is stored. Validation details identify the affected fields without echoing submitted content.

Asset uploads are online only. Use a plain file name, a size of 1–2,000,000,000 bytes and a 64-character lowercase hexadecimal SHA-256 digest. Allowed types are `image/jpeg`, `image/png`, `image/webp` and `image/svg+xml` for images, `video/mp4` and `video/webm` for video, `audio/mpeg`, `audio/mp4` and `audio/webm` for audio, `application/pdf` for documents, `application/zip` for packages, and `text/vtt` for captions. An upload replay returns the original signed form to the same uploader. If the form expires, start a new upload with a new key. An asset stays pending after unsuccessful verification, and the submitted object is deleted.

Each route runs under the tenant's row-level security, and lists are ordered by ID. Storage keys appear only inside signed forms or URLs. Asset metadata, error details and logs omit storage keys. Logs also omit signed artifacts and file names. Audit `m31.contentAsset.uploaded` records asset ID, kind and size. Audit `m31.contentAsset.fetched` records asset ID. Item writes record `m31.contentItem.created`, `…updated`, `…accessibilityChecked` or `…published` with field names. A publish refused for accessibility errors stores the check, records `m31.contentItem.accessibilityChecked`, and frees any `Idempotency-Key` for a retry.

## Assignments (M32) — real backend (NEX-283, NEX-339) and mock (NEX-223, NEX-229)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/assignments` · `/assignments/:id` | M32 enabled, `m32.assignment.read` (`m32.assignment.manage` sees all tenant assignments; others see `published` and `closed` assignments of published spaces they teach or are enrolled in) | Optional `courseSpaceId` + paging → `Page<Assignment>` · `Assignment` | `400`, `401`, `403`, `404` (unknown, foreign or inaccessible space or assignment) |
| `GET /api/v1/assignments/:id/submissions` | M32 enabled, `m32.assignment.read` + assignment access (space teachers and non-learner managers see every submission; learners see submissions where they are the author or in `groupLearnerIds`; `?author=self` restricts to the signed-in learner’s own `learnerId`) | Optional `author=self` + paging → `Page<AssignmentSubmission>` | `400`, `401`, `403`, `404` |
| `POST /api/v1/assignments/:id/submissions` | M32 enabled, `m32.assignment.read`, non-staff learner with an active enrolment in the assignment’s published course space | Strict JSON `{ clientId, text, linkUrl, submit }` (UUID `clientId`, text ≤ 20,000 UTF-16 code units without NUL, or null; HTTPS URL or null, boolean `submit`; send `clientId` as `Idempotency-Key` for offline L2 replay) → `200 AssignmentSubmission` | `400 invalid_request` (invalid body, extra fields, disallowed answer kind, empty final answer), `401`, `403 module_disabled` or `forbidden`, `404 not_found` (staff, unenrolled or inactive learner, unknown, foreign or draft-space assignment), `409 conflict` (not `published`, outside `openAt`–`lateUntil`, or latest attempt already `submitted` or `late`) |
| `GET /api/v1/submissions/:id/feedback` | M32 enabled, `m32.assignment.read` + submission access (staff see all feedback; authors and group members see only feedback with `releasedAt` set) | Paging → `Page<SubmissionFeedback>` | `400`, `401`, `403`, `404` |
| `GET /api/v1/submissions/:id/peer-reviews` | M32 enabled, `m32.assignment.read` + submission access (staff see every reviewer ID; authors and group members receive `reviewerLearnerId: null` on anonymous reviews) | Paging → `Page<PeerReview>` | `400`, `401`, `403`, `404` |
| `GET /api/v1/submissions/:id/originality` · `/submissions/:id/ai-suggestions` | M32 enabled, `m32.assignment.read` + `m32.submission.mark` + submission access | Paging → `Page<OriginalitySignal>` · `Page<AiMarkingSuggestion>` (`aiGenerated` is always `true`; marking stays a human decision) | `400`, `401`, `403`, `404` |

On the real backend (NEX-283) every route runs under the tenant’s row-level security and lists are ordered by id. `POST /api/v1/assignments/:id/submissions` checks the module, permission, staff `404`, published space and active enrolment `404`, body `400`, `clientId` replay `200`, assignment status and open/late window `409`, allowed submission kinds and non-empty final answer `400`, then latest attempt `409`. Saving updates the latest draft in place; submitting sets `submittedAt` to the receipt time and the status to `submitted`, or `late` after `dueAt`. A `returned` or `resubmission_requested` attempt starts a new attempt.

Send the operation’s `clientId` as the `Idempotency-Key` header: replays inside 24 hours return the stored `200` response through the idempotency guard, and later replays with the same `clientId` return the stored row without another write or audit event. Each write records `m32.submission.saved` or `m32.submission.submitted` with field names only (`text` and `linkUrl` marked sensitive). Failure to decrypt or store sealed submission, feedback or peer-review text returns `500` with a generic message. Error responses omit answer text and links (V-7).

## Online tests (M33) — real backend reads (NEX-284, NEX-304) and learner attempts (NEX-269, NEX-303)

| Method & path | Permission | Input / Output | Errors |
|---|---|---|---|
| `GET /api/v1/question-banks` · `/question-items` | M33 enabled, `m33.test.read` + `m33.bank.manage`, caller with no learner record | Optional `bankId` (items) + paging → `Page<QuestionBank>` · `Page<QuestionItem>` | `400`, `401`, `403`, `404` (unknown or foreign `bankId`) |
| `GET /api/v1/online-tests` · `/online-tests/:id` | M33 enabled, `m33.test.read` (`m33.test.manage` sees all tenant tests incl. drafts and space-less tests; others see non-draft tests of published spaces they teach or are enrolled in) | Optional `courseSpaceId` + paging → `Page<OnlineTest>` · `OnlineTest` | `400`, `401`, `403`, `404` (unknown, foreign or inaccessible space or test) |
| `GET /api/v1/online-tests/:id/attempts` | M33 enabled, `m33.test.read` + test access (space teachers and non-learner managers see every attempt unchanged; learners see own attempts with `scorePoints: null` and `marked` shown as `submitted` until results are released: `showResults` is `immediately`, `after_close` on a `closed` test, or the attempt is `released`; D100) | Paging → `Page<TestAttempt>` (includes `clientId` and signed `scorePoints` when visible) | `400`, `401`, `403`, `404` |
| `GET /api/v1/attempts/:id/responses` | M33 enabled, `m33.test.read` + attempt access (space teachers and non-learner managers see scores; learners see scores only once results are released — `showResults` is `immediately`, `after_close` on a `closed` test, or the attempt is `released` — otherwise `autoScore`, `manualScore` and `markedByStaffProfileId` are `null`; D100) | Paging → `Page<TestResponse>` (signed `autoScore` / `manualScore` in 0.01 steps) | `400`, `401`, `403`, `404` |
| `GET /api/v1/online-tests/:id/item-statistics` | M33 enabled, `m33.test.read` + `m33.test.manage` + test access | Paging → `Page<ItemStatistic>` (ordered by `itemId`, for this test only) | `400`, `401`, `403`, `404` |

On the real backend (NEX-284, NEX-304) every read runs under the tenant’s row-level security, lists are ordered by `id` (`itemId` for item statistics), and no route outside the two question-bank routes exposes correctness flags, accepted answers, numeric solutions or explanations.

### Learner attempts (mock NEX-269; real backend NEX-303, D99, D100)

These routes require M33 enabled, `m33.test.read` and the signed-in learner’s own enrolment in the published course space (on the real backend an active enrolment). Paths below are relative to `/api/v1`.

| Method and path | Request | Success |
|---|---|---|
| `POST /online-tests/:id/attempts` | Strict JSON `{ clientId: UUID }`. Starting requires a connection. | `201 AttemptDelivery` for a new attempt. Replaying the same client ID returns the same attempt with `200`. |
| `GET /attempts/:id/delivery` | No body. Only the learner’s own in-progress attempt is available. | `200 AttemptDelivery` with the original question and option order and saved answers. |
| `PUT /attempts/:id/responses/:itemId` | Send an `Idempotency-Key` header and all four fields: `selectedOptionIds` (unique option IDs, in answer order for ordering questions), `textAnswer` (string of at most 20,000 characters or null), `numericAnswer` (number or null), and `flagged` (boolean). | `200 TestResponse`. Upserts one response for the item, with its IDs, answer fields, `answeredAt`, and null scoring and marker fields. |
| `POST /attempts/:id/submit` | Empty JSON object `{}`. Supports an `Idempotency-Key` for offline replay. | `200 TestAttempt` including `submittedAt`, `maxPoints`, nullable `scorePoints` and status `submitted` or `auto_submitted` at expiry. Repeating the request returns `200` with the learner view: `scorePoints: null` and `marked` shown as `submitted` until results are released (`showResults` is `immediately`, `after_close` on a `closed` test, or the attempt is `released`; D100). |

`AttemptDelivery` contains `attempt`, nullable UTC `deadlineAt`, ordered `sections: [{ id, title, items }]`, and `answers: TestResponse[]`. Each item exposes only its ID, kind, stem, language, options (ID and text), maximum points and negative points. Delivery excludes correctness flags, accepted answers, numeric solutions and explanations. The attempt carries its ID, tenant, test and learner IDs, attempt number, status, start and submission times, score and maximum points, client ID and nullable device ID. Submission returns a score only when results are visible and no essay requires marking.

On the real backend (NEX-303) the delivered paper — drawn items, option order and deadline — is stored with the attempt, so delivery stays the same across reads, replays and restarts; a pool draws its items at random from approved items of its banks (and outcomes, when set), and options are shuffled when `shuffleOptions` is on and always for ordering questions. A start, answer and submit each write one audit event (`m33.attempt.started`, `m33.response.saved`, `m33.attempt.submitted`) with field names only. An answer replayed with the key of the item’s latest save returns that saved response even after the 24 h key window. Scoring at submit: exact option set for choice questions, numeric tolerance, trimmed case-insensitive text, partial credit per correctly placed option for ordering questions, minus the item’s `negativePoints` for a wrong non-empty answer, essays left for a person, rounded to 0.01.

Written answers are sealed at rest. An unreadable sealed answer returns a generic `500` when the request
needs its text for a response or for scoring (NEX-345).

Missing permission returns `403`. Unknown, foreign or inaccessible tests, attempts or items return `404`, as do staff attempts to use these learner routes (guardians lack `m33.test.read`: `403`). Start returns `409 conflict` outside the open window or when the test is not `open`, after the learner has used the allowed attempts, while another attempt is in progress, or when the paper cannot be built (a pool with too few approved items, or a fixed question that is not approved; the mock returns `404` for the latter). Answer writes at or after the deadline return `409`. Invalid option IDs return `422` with field paths only. Errors omit answer content. The deadline is the earlier of the closing time and the end of the learner’s time allowance, when present.

## Proctoring (M34) — real backend (NEX-285, NEX-338; mock NEX-271, NEX-231)

Paths are relative to `/api/v1`. Every route requires M34 to be enabled. Reads are tenant-wide, ordered by `id`, and lists accept `page` and `pageSize`. No response carries an image, face template, match score, gaze, emotion or behaviour inference, or a recording storage key or URL.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /online-tests/:id/proctoring` | `m34.proctoring.manage` | `200 ProctoringSettings` (provider key, identity check, browser lock, recording, retention days, AI flagging, notice version, last editor and UTC time). An unknown or foreign test, or a test without settings, returns `404`. |
| `GET /proctoring-sessions` | `m34.flag.review` or `m34.proctoring.manage` | Optional `testId` → `Page<ProctoringSession>`. An unknown or foreign `testId` returns `404`. |
| `GET /proctoring-sessions/:id/flags` | `m34.flag.review` or `m34.proctoring.manage` | `Page<ProctoringFlag>`: observable events only, AI flags with `confidenceBps`, review state, reviewer and note. |
| `GET /proctoring-sessions/:id/recordings` | `m34.flag.review` or `m34.proctoring.manage` | `Page<RecordingSegment>`: kind, UTC start and end, size in bytes and `deleteOn` date. |
| `PATCH /proctoring-flags/:id/review` | `m34.flag.review` or `m34.proctoring.manage`, active staff profile | `{ review, note }`. Use `dismissed` or `upheld`. A note is trimmed to 1–1,000 characters; an upheld flag needs one, a dismissal also accepts `null`. → `200 ProctoringFlag` with the decision, note, reviewer’s staff profile ID and UTC review time. Audit `m34.flag.reviewed` (field names only; the note is marked sensitive). |
| `PATCH /proctoring-sessions/:id/identity` | `m34.proctoring.manage`, active staff profile | `{ result }`. Use `verified` or `not_verified`. → `200 ProctoringSession` with the identity result, deciding staff profile ID and UTC decision time. Audit `m34.identity.decided`. |

Both decisions need an `Idempotency-Key` header (missing: `400`) and a connection. Checks run in this order: module and permission (`403`), key (`400`), record (`404` for an unknown or foreign flag or session), active staff profile (`403`), replay, state (`409`), body (`422`). The same staff member replaying the decision’s key gets the stored row, also after the 24 h key window. A flag that is no longer `pending`, a session whose identity is not `pending`, or a test whose settings have no identity check (or no settings) returns `409 conflict`. Validation errors list field paths only (`body` for a malformed or non-object body or an unknown key) and never echo note text. A decision never changes the attempt or its score: an upheld flag only starts a person’s academic-integrity process outside M34. Non-empty pages of `GET /proctoring-sessions/:id/flags` record one audit event with identifiers only (`m34.flag.sensitiveRead`, target `proctoringSession`). Failure to decrypt or store sealed flag text returns `500` with a generic message. Missing authentication returns `401`; invalid paging returns `400`.

## AI tutor and learning paths (M35) — real backend (NEX-286, NEX-338; mock NEX-262, NEX-272, NEX-232)

Paths are relative to `/api/v1`. Every route requires M35 to be enabled. Lists accept `page` and `pageSize`. No route calls an AI model: starting tutor sessions and sending messages come with the M11 gateway later.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /mastery` | `m35.mastery.read` | Optional `learnerId` and `courseSpaceId` → `Page<MasteryRecord>`, ordered by learner and outcome. A space filter keeps the space’s enrolled learners and its modules’ outcomes. |
| `GET /learning-paths` | `m35.mastery.read` | Optional `learnerId` → `Page<LearningPath>` (ordered by `id`) with step numbers, kinds, statuses and reasons. |
| `GET /course-spaces/:id/tutor` | `m35.tutor.manage` | `200 TutorSettings` for a tenant space. An unknown or foreign space, or a space without settings, returns `404`. |
| `PUT /course-spaces/:id/tutor` | `m35.tutor.manage`, active staff profile | Send an `Idempotency-Key` header and all six settings fields. Creates or updates the space’s settings → `200 TutorSettings` with the saving staff profile and UTC time. Audit `m35.tutor.settings.saved` (field names only). |
| `GET /tutor-sessions` | `m35.transcript.read` | Optional `courseSpaceId` → `Page<TutorSession>` (ordered by `id`) for the caller’s staff spaces. |
| `GET /tutor-sessions/:id/messages` | `m35.transcript.read` | `Page<TutorMessage>` in time order when the session allowed staff visibility at its start or was flagged for review; a private session returns `403`. Tutor answers are always `aiGenerated: true` and cite their sources unless blocked. |

Tutor managers without a learner record (or with a staff profile) read the whole tenant. Teachers read the learners enrolled in the spaces they teach, and transcripts of those spaces only. A learner granted `m35.mastery.read` reads their own records and may filter by a space they are actively enrolled in. An inaccessible learner, space or session returns `404`. Non-empty pages of `GET /tutor-sessions/:id/messages` record one audit event with identifiers only (`m35.tutorMessage.sensitiveRead`, target `tutorSession`). Failure to decrypt stored message text returns `500` with a generic message. Missing authentication returns `401`; a missing permission or a disabled module returns `403` (before the body is read); invalid paging returns `400`.

The settings body contains `enabled` and `transcriptsVisibleToStaff` (booleans), `mode` (`hints_only`, `explain` or `socratic`), `audience` (`children`, `teens` or `adults`), `sourceContentIds` (up to 200 distinct IDs of published tenant content) and `dailyMessageLimit` (integer 1–200). Checks run in this order: module and permission (`403`), key (`400`), space (`404`), active staff profile (`403`), replay, body (`422`), AI (`409`), sources (`422`, paths `sourceContentIds.N`). The same staff member replaying the last save’s key gets the stored settings, also after the 24 h key window. Enabling the tutor while the tenant AI switch is off, or M35 is not switched on for AI or is blocked, returns `409 conflict`. Validation errors list field paths only (`body` for a malformed or non-object body or an unknown key).

## Live classes (M36) — real backend (NEX-287, NEX-340; mock NEX-224, NEX-273, NEX-233)

Paths are relative to `/api/v1`. Every route requires M36 to be enabled. Reads require `m36.live.read`; writes require `m36.live.host`. Lists accept `page` and `pageSize` and are ordered by `id`. Responses contain no join links, meeting passwords, provider secrets or recording storage keys. The provider is always `demo`: no route calls a meeting provider or an AI model.

| Method and path | Request and response |
|---|---|
| `GET /live-sessions` | Optional `courseSpaceId` (an inaccessible space returns `404`) → `Page<LiveSession>` for accessible spaces. Institution-wide sessions (`courseSpaceId: null`) are visible to host administrators with `m30.course.manage`. |
| `GET /live-sessions/:id` | `LiveSession` with title, course space, hosts, scheduled and actual UTC times, status, recording and attendance settings, `provider`. |
| `GET /live-sessions/:id/joins` | `Page<LiveJoin>` with profile, join and leave times and duration in seconds. Session staff see every join; other viewers receive their own profiles' rows only. |
| `GET /live-sessions/:id/recordings` | `Page<LiveRecording>` with status, duration in seconds, size in bytes, `deleteOn` calendar date, visibility and participant notice (always `true`). Viewers who are not session staff receive only `ready` recordings marked visible to learners. |
| `GET /live-sessions/:id/summary` | `LiveSummary` with recording reference, AI label (always `true`), tier, language, summary text, chapters (title, start offset in seconds), publication status and publisher. A missing summary, or a draft for a viewer who is not session staff, returns `404`. |
| `POST /live-sessions` | Send an `Idempotency-Key` header and `{ courseSpaceId, title, scheduledStart, scheduledEnd, hostStaffProfileIds, recordingEnabled, attendanceFromJoins }` → `201 LiveSession` with status `scheduled` and `provider: "demo"`. Audit `m36.session.scheduled` (field names only, never the title). |
| `POST /live-sessions/:id/summary/publish` | Send an `Idempotency-Key` header and an empty body → `200 LiveSummary` with status `published`, the publisher's active staff profile and UTC time. Audit `m36.summary.published` (field names only, never the summary). |

Session staff are host administrators (`m36.live.host` and `m30.course.manage`), teachers of the session's space and its listed hosts. Holders of `m36.live.host` see the sessions of every tenant space; others see the published spaces they teach or are enrolled in. Guardians have no M36 permission.

Scheduling checks run in this order: module and permission (`403`), key (`400`), an active staff profile on the institution's date (`403`), replay, body (`422`), space (unknown or foreign `404`; not taught without `m30.course.manage`, or `courseSpaceId: null` without it, `403`), a start before now (`422 scheduledStart`) and hosts that are not active staff of the tenant on the institution's date (`422 hostStaffProfileIds.N`). Use a trimmed title of 1–200 characters, UTC times with `Z`, an end after the start and 1–10 distinct host profile IDs. A replay of the same request and key inside the 24 h key window returns the stored `201` response; after it, the same staff member's key returns the stored session with `200` once the space is checked again.

Publishing checks run in this order: module and permission (`403`), key (`400`), session (`404`), the caller's active staff profile that is staff of the session (`403`), summary (`404`), a non-empty body (`422 body`), AI (`409` when the tenant AI switch is off or M36 is not switched on, entitled or allowed for AI), replay (the same publisher and key → the stored summary), then `409` when the summary is already published. Failure to decrypt a stored live summary returns `500` with a generic message. Missing authentication returns `401`; invalid paging returns `400`. Validation errors list field paths only (`body` for a malformed or non-object body or an unknown key).

## Early years diary (M37) — real backend (NEX-288, NEX-337; mock NEX-264, NEX-274, NEX-234)

Paths are relative to `/api/v1`. Every route requires M37 to be enabled. Lists accept `page` and `pageSize`. No route calls an AI model: day summaries are read only, and no route records medication or health data (M61).

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /diary-entries` | `m37.diary.read` | Optional `learnerId` and `date` (`YYYY-MM-DD`) → `200 Page<DiaryEntry>` ordered by `id`. |
| `GET /observations` | `m37.diary.read` | Optional `learnerId` → `200 Page<Observation>` ordered by `id` (learners, time, text, accepted and AI-suggested milestone outcome ids, media item ids, sharing). |
| `GET /milestone-progress` | `m37.diary.read` | Optional `learnerId` → `200 Page<MilestoneProgress>` ordered by learner and outcome (status, achieved date, evidence observation ids, assessor). |
| `GET /day-summaries` | `m37.diary.read` | Optional `learnerId` → `200 Page<DaySummary>` ordered by `id`: AI label (always `true`), tier, locale, text, sources, `draft` or `sent`, sender and time. |
| `GET /pickup-checks` | `m37.pickup.check` | Optional `learnerId` (any learner of the tenant) and `date` → `200 Page<PickupCheck>` ordered by `id`, including a refusal reason. |
| `GET /ratio-snapshots` | `m37.pickup.check` | `200 Page<RatioSnapshot>` ordered by time and class group. |
| `POST /diary-entries` | `m37.diary.record` | Send an `Idempotency-Key` header and `{ clientId, deviceId, learnerId, kind, occurredAt, amount, napEndedAt, nappyState, note, sharedWithFamily }` → `201 DiaryEntry` with `id`, `date` (the calendar day of `occurredAt` in the institution's time zone), the caller's staff profile and `createdAt`. Audit `m37.diary.recorded` (field names only, never the note). |

Holders of `m37.diary.record` or `m37.pickup.check` see every learner of the tenant. Everyone else sees only their own learner record and the children they are a guardian of, and of those only diary entries and observations shared with the family and day summaries a person has sent; an observation of several children lists only the viewer's own children. A `learnerId` the viewer may not see returns `404`.

`kind` is `meal`, `drink`, `nap`, `nappy`, `toilet`, `activity` or `note`. `amount` (`none`, `some`, `most`, `all`) is set exactly for meals and drinks, `napEndedAt` (UTC, after `occurredAt`) exactly for naps, and `nappyState` (`wet`, `dirty`, `dry`) exactly for nappy changes. `clientId` is a UUID; `note` is trimmed, up to 500 characters or `null`.

Non-empty pages of observations and day summaries record one audit event with identifiers only (`m37.observation.sensitiveRead` and `m37.daySummary.sensitiveRead`). Failure to decrypt stored text returns `500` with a generic message.

Recording checks run in this order: module and permission (`403`), an active staff profile on the institution's date (`403`), key (`400`), replay, body (`422`), learner (unknown or another tenant's `404`), then `occurredAt` more than 5 minutes ahead or more than 7 days old (`422 occurredAt`). A replay of the same request and key inside the 24 h key window returns the stored `201` response; any later `POST` with a `clientId` already saved in the tenant returns the saved entry with `200`, so an outbox replay creates no second row or audit entry.

A missing idempotency key or an invalid `date` (`400`, path `date`) or invalid paging returns `400`. Missing authentication returns `401`. Validation errors list field paths only (`body` for a malformed or non-object body or an unknown key) with the message `Invalid diary entry field`; the note is never echoed.

## Inclusion support (M38) — real backend (NEX-305, NEX-336, NEX-342; mock NEX-264, NEX-275, NEX-235)

Paths are relative to `/api/v1`. Every route requires M38 to be enabled and `m38.plan.read`. Lists accept `page` and `pageSize` and are ordered by `id`. No route calls an AI model: AI goal drafts are read only. A viewer sees the plans where one of their staff profiles active on the institution's date is the coordinator or on the team; `m38.plan.manage` holders see every tenant plan. Guardians and learners hold no M38 permission. Plan records are restricted personal data: `needsSummary`, strengths and notes are never echoed in errors, logged or audited.

| Method and path | Request and response |
|---|---|
| `GET /support-plans` | Optional `learnerId` → `200 Page<SupportPlan>` with learner, kind, status, start / review / end dates, coordinator, team, guardian participation, strengths and `needsSummary`. |
| `GET /support-plans/:id` | `200 SupportPlan`. |
| `GET /support-plans/:id/goals` | `200 Page<SupportGoal>` with area, statement, measure, target date, outcomes, `source` (`manual` or `ai_draft`), the original AI wording, status and approval. A goal leaves `draft` only with a person's approval. |
| `GET /support-plans/:id/accommodations` | `200 Page<Accommodation>` with category, details, `appliesTo`, `extraTimePercent` (extra time only), active flag and dates. |
| `GET /support-plans/:id/sessions` | `200 Page<SupportSession>` with goal (or `null`), date, minutes, delivering staff profile and note. |
| `GET /support-plans/:id/progress` | `200 Page<GoalProgress>` for the plan's goals with recorded date, rating and note. |
| `POST /support-plans/:id/sessions` | Send `{ goalId, date, minutes, note }`. Returns `201 SupportSession` delivered by the caller's staff profile. Audit `m38.session.recorded` (ids and field names only). |
| `POST /support-plans/:id/goals/:goalId/progress` | Send `{ recordedOn, rating, note }`. Returns `201 GoalProgress` recorded by the caller's staff profile. Audit `m38.progress.recorded` (ids and field names only). |

Pages that return sealed text record one audit event with identifiers only. The actions are `m38.goal.sensitiveRead`,
`m38.accommodation.sensitiveRead`, `m38.session.sensitiveRead` and `m38.progress.sensitiveRead`. Failure to decrypt
returns `500` with a generic message.

Writes run their checks in this order: module and permission (`403`), an active staff profile on the institution's date (`403`), a plan the caller may see (`404`), `Idempotency-Key` (`400`), plan not `active` (`409`), replay, then for progress the goal (not in the plan `404`, not `active` `409`), the body (`422`), then `goalId` that is not an active goal of the plan (`422 goalId`) or `date` / `recordedOn` before the plan's start or after today in the institution's time zone (`422`). A replay inside the 24 h key window rechecks plan access and reads the saved record, returning the original status. A later request with a key the same staff profile used on that plan or goal returns the saved record with `200`. Replays create no second row or audit entry. `minutes` is 1–600; `rating` is `not_started`, `emerging`, `progressing` or `achieved`; notes are trimmed, up to 2,000 characters or `null`.

A missing idempotency key or invalid paging returns `400`. Missing authentication returns `401`. Missing permission,
entitlement or active staff profile returns `403`. A plan, learner or goal the viewer may not see returns `404`. If a
claimed key's original record is unavailable for replay, or if a note write hits a destroyed `field_health` key (writes
with `note: null` still succeed), the request returns `409`; when a tenant has no `field_health` key yet, the first
note write provisions it (`m83.key.created`). Invalid fields return `422` with field paths only (`body` for a malformed
or non-object body or an unknown key) and the message `Invalid support record field`.

## Media, portfolios & learning evidence (M91) — real backend (NEX-289, NEX-327, NEX-330; mock NEX-264, NEX-276, NEX-278, NEX-236)

Paths are relative to `/api/v1`. Every route requires M91 to be enabled. Lists accept `page` and `pageSize` and are
ordered by `id` (media-consent rows by learner). Staff portfolio access requires `m91.media.read` or
`m91.media.manage`. Items with unfinished uploads are hidden from reads, including staff portfolio entries.

A media item's consent state is worked out on every read, never stored: `cleared` when at least one learner is tagged and every tagged learner's answer is `allowed` with a granted `media_sharing` consent of that learner; `blocked` when any tagged learner opted out or their consent is withdrawn; otherwise `pending` (deny by default). An item that is not `cleared` is returned with visibility `staff_only`, so a guardian's opt-out hides it from families at once. Captions and reflections are personal data: never logged or audited.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /media-items` | `m91.media.read` | `200 Page<MediaItem>` (stored and not deleted): kind, file name, content type, size, hash, capture time, uploader, tagged learners, visibility, consent state, caption, AI caption with tier, outcomes, status. |
| `POST /media-items/uploads` | `m91.media.manage`, staff profile | Send `Idempotency-Key` and `{kind, fileName, contentType, sizeBytes, sha256, capturedAt, taggedLearnerIds, visibility, caption, outcomeIds}`. Returns `201 {mediaItemId, upload: {url, fields, expiresAt}}`. Send a multipart POST with those fields and the file to the signed URL within the expiry (up to 15 minutes). |
| `POST /media-items/:id/complete` | `m91.media.manage`, staff of the uploader's institution | Verifies a private copy of the uploaded bytes, deletes the upload object and returns `200 MediaItem`. A missing object or a size, content type or SHA-256 mismatch returns `422` at `file` and leaves the item pending. Audit `m91.media.uploaded` records the item ID, kind and size. |
| `GET /media-items/:id/file` | `m91.media.read` or `m91.portfolio.read` | Returns `200 {url, expiresAt}`, an attachment download valid for up to five minutes. Staff with `m91.media.read` can fetch any stored, non-deleted file. Portfolio readers can fetch only cleared files in a visible portfolio. Missing, hidden, deleted or metadata-only items return `404`. Audit `m91.media.fetched` records the item ID and viewer role. |
| `GET /learner-media-consents` | `m91.media.read`, or `m91.portfolio.read` as a guardian | Optional `learnerId` → `200 Page<LearnerMediaConsent>` (`status` `allowed`, `opted_out` or `pending`, linked consent, update time). Staff read every tenant row; a guardian only rows of children they hold parental responsibility for on the institution's date (D93, D103); anyone else `403`. |
| `GET /portfolios` | `m91.portfolio.read` | Optional `learnerId` → `200 Page<Portfolio>`. Staff see every tenant portfolio. Learners see their own `learner_and_family` portfolios, and guardians see those of children for whom they hold parental responsibility on the institution's date. |
| `GET /portfolios/:id` | `m91.portfolio.read` | `200 Portfolio`. |
| `GET /portfolios/:id/entries` | `m91.portfolio.read` | `200 Page<PortfolioEntry>`. For non-staff, a media entry is listed only while its media item is stored, not deleted and `cleared`. |
| `GET /portfolios/:id/exports` | `m91.portfolio.read` | `200 Page<PortfolioExport>` with format, status, request, ready and expiry times; never a download URL. |
| `POST /portfolios/:id/exports` | `m91.portfolio.read`, profile in the learner's institution | Send `Idempotency-Key` and `{format}` (`zip` or `pdf`). Returns `201 PortfolioExport`. A ZIP is `ready` for seven days after production, or `failed` if storage could not complete it. A PDF stays `queued`. Audit `m91.portfolio.exported` records the export ID, format, entry count and size. |
| `GET /portfolio-exports/:id/file` | `m91.portfolio.read` | Returns `200 {url, expiresAt}` for an attachment named `portfolio-<export id>.zip` with a link valid for up to five minutes. The caller must be able to read the portfolio, and the export must be ready, unexpired and backed by a storage key, otherwise `404`. Audit `m91.portfolio.exportFetched` records the export ID and viewer role. |
| `PUT /learners/:learnerId/media-consent` | `m91.portfolio.read`, responsible guardian | Send an `Idempotency-Key` header and `{ status }` (`allowed` or `opted_out`). Updates the learner's `media_sharing` consent (granted, or withdrawn with its withdrawal time; given in app by the caller; created when the learner has none) and returns `200 LearnerMediaConsent`. Audit `m91.consent.answered` (learner id and field names only). |

The `PUT` runs its checks in this order: module and permission (`403`), a learner the caller holds parental responsibility for on the institution's date (`404`), `Idempotency-Key` (`400`), replay, the body (`422`). A replay of the same request and key inside the 24 h key window returns the stored response; a later request with a key the same user already used for that learner returns the current row with `200`, so no second change or audit entry is written.

Uploads accept at most 200,000,000 bytes. Allowed types are `image/jpeg`, `image/png`, `image/webp` for photos,
`video/mp4`, `video/webm` for videos, `audio/mpeg`, `audio/mp4`, `audio/webm` for audio, and `application/pdf` for
documents. Upload initiation checks module and permission (`403`), staff profile (`404`), idempotency key (`400`),
replay, then body (`422`). The same caller, key and body replay the original form for 24 hours. A different body with
the same key returns `409`. A replay does not renew the signed form. File routes return `503` if object storage is
unavailable. A key appears only inside signed storage artifacts. Logs and audit entries omit the artifacts,
file names and captions.

Export requests check module and permission (`403`), portfolio visibility and the caller's staff, guardian or learner
profile in the learner's institution (`404`), the idempotency key (`400`), replay, then the body and ZIP limits
(`422`). The same caller, key and request replay the original export response within 24 hours. Reusing the key
with a different request returns `409`. A ZIP's `manifest.json` lists the requester's visible entries. Media entries
require cleared consent, stored bytes, a non-deleted item and only the portfolio learner tagged. The manifest adds a
`file` path to each included media entry. Files are stored without compression as `media/<entry id>.<extension>`.
More than 200 media files or 500,000,000 total media bytes returns `422` at `portfolio` without creating an export.
Export metadata omits the key and URL. Logs and audit records omit signed links, keys, captions and reflections.

On a self-hosted Docker Compose install, signed upload and download links for content assets, media and portfolio ZIPs
use the app origin under `/nexus-files/`. The API uses the private object storage endpoint for server-side file
operations. Other installs can set `NEXUS_S3_PUBLIC_URL` for browser links or leave it empty to sign against
`NEXUS_S3_ENDPOINT_URL`.

Missing authentication returns `401`. Missing permission or entitlement returns `403`. A learner, portfolio or child the viewer may not see returns `404`. A missing idempotency key or invalid paging returns `400`. An invalid media-consent or export body returns `422` with field paths only (`body` for a malformed or non-object body or an unknown key) and the respective message `Invalid media consent field` or `Invalid portfolio export field`. Failure to seal or unseal stored captions or reflections returns `500` with a generic message.

## Learning analytics & early warning (M46) — real backend (NEX-290, NEX-346; mock NEX-224, NEX-277, NEX-237)

Paths are relative to `/api/v1`. Every route requires M46 to be enabled and `m46.risk.read`. Lists accept `page` and `pageSize` and are ordered by `id`. No route calls an AI model: scores are read only. A viewer sees learners enrolled (class group and academic year) in course spaces where one of their staff profiles active on the institution's date teaches; `m46.intervention.manage` holders with such an active staff profile see every tenant learner; nobody without one sees any risk data. Families and learners hold no M46 permission and never receive risk data (A-3). Review notes, plans, titles and outcomes are personal data: never echoed in errors, logged or audited.

| Method and path | Request and response |
|---|---|
| `GET /engagement` | Optional `learnerId` → `200 Page<EngagementSnapshot>` (logins, active minutes, completed items, on-time / late / missing submissions, attendance and average score in basis points; course space or `null` for all courses). |
| `GET /risk-scores` | Optional `learnerId` and `level` (`low`, `medium`, `high`) → `200 Page<RiskScore>` of scores still valid (`validUntil` now or later): AI label, tier, model version, score in basis points, level, factors (code, weight, detail, source module, highest weight first), review status, reviewer, review time and note. |
| `GET /risk-scores/:id` | `200 RiskScore`; an expired score returns `404`. |
| `GET /interventions` | Optional `learnerId` → `200 Page<Intervention>`. |
| `POST /risk-scores/:id/review` | Send `{ status, reviewNote }` (`confirmed` or `dismissed`; a dismissal needs a note of up to 1,000 characters). Returns `200 RiskScore` reviewed by the caller's staff profile now; the score and its factors do not change. Audit `m46.risk.reviewed` (ids and field names only). |
| `POST /interventions` | Needs `m46.intervention.manage`. Send `{ learnerId, riskScoreId, kind, title, plan, ownerStaffProfileId, startOn, reviewOn }`. Returns `201 Intervention` with status `planned`, created by the caller's staff profile. Audit `m46.intervention.created`. |
| `PATCH /interventions/:id` | Needs `m46.intervention.manage`. Send `{ status, reviewOn, outcome }`; `completed` needs an outcome. Returns `200 Intervention`. Audit `m46.intervention.updated`. |

Writes run their checks in this order: module and permission (`403`), an active staff profile on the institution's date and, for interventions, `m46.intervention.manage` (`403`), the score, learner (`learnerId` of a new intervention) or intervention the caller may see (`404`), `Idempotency-Key` (`400`), replay, a score that has expired or is no longer `open` or an intervention that is `completed` or `cancelled` (`409`), the body (`422`), then `reviewOn` before `startOn`, a `riskScoreId` that is not a valid score of the same learner, or an owner that is not a staff profile active on the institution's date (`422`). A replay of the same request and key inside the 24 h key window returns the stored response; a later request with a key the same user already used on that score or intervention (or to create one) returns the saved row with `200`, so no second change or audit entry is written.

An invalid `level`, invalid paging or a missing idempotency key returns `400`. Missing authentication returns `401`. Missing permission, entitlement or active staff profile returns `403`. A learner, score or intervention the viewer may not see returns `404`. Invalid fields return `422` with field paths only (`body` for a malformed or non-object body or an unknown key) and the message `Invalid early warning field`. Reads that return a review note or intervention text record one audit event per request with identifiers only (`m46.riskScore.sensitiveRead` and `m46.intervention.sensitiveRead`). Failure to seal or unseal stored notes or intervention text returns `500` with a generic message.

## Library (M39) — real backend (NEX-295, mock NEX-238 and NEX-291)

Paths are relative to `/api/v1`. Every route requires an enabled M39 entitlement and `m39.library.read`. Lists are ordered by ID and accept `page` and `pageSize`. Reading history is private (G-6): a borrower sees their own loans, holds, fines and suggestions; a guardian of a minor learner sees that child's active or overdue loans and their fines only; `m39.circulation.manage` holders see every borrower.

| Method and path | Request and response |
|---|---|
| `GET /catalogue-records` | `200 Page<CatalogueRecord>`: kind, title, authors, ISBN, publisher, year, language, subjects, classification, summary, digital access, source (`manual`, `isbn_lookup`, `ai_photo`) and the staff profile that confirmed a looked-up or AI record. |
| `GET /catalogue-records/:id` | `200 CatalogueRecord`. |
| `GET /library-copies` | Optional `recordId` → `200 Page<LibraryCopy>` (barcode, campus, shelf, status, acquisition date, price). |
| `GET /loans` | Optional `borrowerProfileId` → `200 Page<Loan>` the viewer may see: copy, borrower, issue time, due date, renewals, status, return time. |
| `GET /holds` | Optional `borrowerProfileId` → `200 Page<Hold>` of the viewer's own holds (all holds for circulation staff): record, queue position, status, ready-until time. |
| `GET /library-fines` | Optional `borrowerProfileId` → `200 Page<LibraryFine>`: loan, reason, amount and currency, status, fee invoice or desk receipt, waiver. |
| `GET /reading-recommendations` | Optional `borrowerProfileId` → `200 Page<ReadingRecommendation>` of the viewer's own AI suggestions (all for circulation staff), each with its reason and AI label. |
| `POST /loans` | Needs `m39.circulation.manage` and an active staff profile. Body `LoanIssueInput` (`clientId`, `deviceId`, `copyId`, `borrowerProfileId`, `dueOn`) → `201 Loan`. Sent through the L2 outbox (NEX-291, D106), so a loan recorded offline is sent once when back online. The due date must be on or after both the institution’s current date and the UTC issue date, and at most 120 days after the institution’s current date. Lending a copy kept for the borrower's ready hold fulfils that hold. |
| `POST /loans/:id/return` | Needs `m39.circulation.manage` and an active staff profile; no body → `200 Loan`. The copy goes to the next waiting hold (now `ready`) or back on the shelf. |
| `POST /loans/:id/renew` | Circulation staff for any borrower, everyone else for their own learner or staff profile; no body → `200 Loan` with the due date moved on by the original loan length. At most three renewals. |
| `POST /holds` | Own learner or staff profile (any borrower for circulation staff). Body `{ recordId, borrowerProfileId }` → `201 Hold` with its queue position. Only for a record that is not digital and has no copy on the shelf. |
| `POST /holds/:id/cancel` | Own hold (any for circulation staff); no body → `200 Hold`. The queue behind it moves up; a copy kept for a ready hold passes on. |

Invalid paging returns `400`. Missing authentication returns `401`. Missing permission or entitlement returns `403`. A record, or a `recordId` / `borrowerProfileId` the viewer may not see, returns `404`. Writes check entitlement and read permission first. Issue and return also require circulation permission and an active staff profile. An inaccessible loan, hold, copy, catalogue record or hold borrower returns `404` before the key check. For issue with a visible copy, a missing `Idempotency-Key` returns `400` before borrower validation.

The real backend's shared idempotency guard returns the original response to an identical request within its 24-hour window, including `201` for issue and hold placement. A changed body under the same key during the window returns `409`. After the window, M39 returns the stored row with `200` for the same tenant, user, path and key. Retrying an issue with a fresh key and the original `clientId` also returns the original loan with `200`. Replays do not create audit events.

After the key and replay checks, an invalid body returns `422` with field paths and a fixed message. On issue, an unknown, foreign, inactive or ineligible borrower returns `422` on `borrowerProfileId`. A copy unavailable to the borrower, a return on a closed loan, or a renewal on a non-active loan, after three renewals, or with a waiting hold returns `409`. Placing a hold on a digital title, a title with an available copy, or a title on which the borrower already has an open hold also returns `409`, as does cancelling a closed hold. A returned copy is reserved for the next waiting hold for three days.

Successful writes append `m39.loan.issued`, `m39.loan.returned`, `m39.loan.renewed`, `m39.hold.placed` or `m39.hold.cancelled` to the tenant audit chain with the actor and circulation row IDs. Catalogue titles, borrower names and reading details stay out of audit events.

## Coaching & test prep (M40) — real backend (NEX-319) and mock (NEX-239, NEX-308)

Paths are relative to `/api/v1`. Every route requires an enabled M40 entitlement (test-prep institutes) and `m40.series.read`, which only staff roles hold in the prototype. Lists accept `page` and `pageSize`.

| Method and path | Request and response |
|---|---|
| `GET /test-series` | `200 Page<TestSeries>`: code, name, target exam, class groups, M33 tests in order, status. |
| `GET /test-series/:id/ranks` | `200 Page<TestRank>`: test, learner, signed score and maximum, participants, rank, percentile in basis points, section scores, publish time. |
| `GET /doubts` | Optional `learnerId` → `200 Page<Doubt>`: course space, question item, subject, text, attachment count, status. |
| `GET /doubts/:id/answers` | `200 Page<DoubtAnswer>`: `ai` answers are labelled, tiered and cite sources and may carry the checking teacher; `staff` answers name their author. |
| `GET /weak-topic-plans` | Optional `learnerId` → `200 Page<WeakTopicPlan>` (AI-generated): series, topics with outcome, reason and suggested item count, status `draft` or `shared` with who shared it and when. |
| `GET /parent-reports` | Optional `learnerId` → `200 Page<ParentReport>`: series, period, tests taken, average percentile and attendance in basis points, teacher comment, status `draft` or `sent`. |
| `POST /doubts/:id/answers` | Body `{ text }` (1–8000 characters; the screen allows 4000) → `201 DoubtAnswer` of kind `staff` naming the teacher; the doubt becomes `answered`. |
| `POST /doubts/:doubtId/answers/:answerId/verify` | No body → `200 DoubtAnswer`: an AI answer marked as checked by the teacher. |
| `POST /doubts/:id/close` | No body → `200 Doubt` with status `closed`; no more answers can be added. |
| `POST /weak-topic-plans/:id/share` | No body → `200 WeakTopicPlan` with status `shared`, who shared it and when — the human action that shows an AI plan to the learner (A-4). |

Invalid paging returns `400`. Missing authentication returns `401`. Missing permission or entitlement returns `403`.
An unknown series, doubt or `learnerId` returns `404`. Writes are online only. M40 checks entitlement first (`403 module_disabled`),
then `m40.series.read`, `m40.doubt.answer` and an active staff profile on the institution's date (`403`, D107).
A doubt, answer or plan in another tenant returns `404`. A missing `Idempotency-Key` returns `400`.

The real backend's shared idempotency guard returns the original response to an identical retry within 24 hours,
including `201` for a staff answer. Reusing the key with a different body or path during that window returns `409`.
After the window, M40 returns the stored row with `200` for the same tenant, user, path and key before validating the
body. The mock (NEX-308) returns `200` for these same-path replays immediately. Replays create no additional audit events.

After the key and replay checks, an invalid body returns `422` with field paths and a fixed message. A closed doubt,
a staff or already-checked answer, or an already-shared plan returns `409`. The real backend pages by ID and audits
`m40.doubt.answered`, `m40.answer.verified`, `m40.doubt.closed` and `m40.plan.shared` with IDs only.
Doubts, their answers and teacher comments on parent reports are sealed at rest. An unreadable sealed
field returns a generic `500` (NEX-345).

## Courses, sessions & packages (M41) — real backend (NEX-296; mock NEX-240, NEX-309)

Paths are relative to `/api/v1`. Every route requires an enabled M41 entitlement (skill and online institutes) and `m41.course.read`. Lists accept `page` and `pageSize` and are ordered by ID. Session bounds are inclusive. Date-only bounds cover the entire UTC date.

| Method and path | Request and response |
|---|---|
| `GET /catalogue-courses` | `200 Page<CatalogueCourse>`: code, name, program, delivery mode, session minutes, age range, status. |
| `GET /session-packs` | `200 Page<SessionPack>`: course, name, sessions, validity days, price in minor units and currency, trial, active. |
| `GET /pack-purchases` | Optional `learnerId` → `200 Page<PackPurchase>`: pack, learner, purchase time, expiry date, sessions used of total, M18 invoice, status. |
| `GET /class-sessions` | Optional `from` / `to` (`YYYY-MM-DD` or UTC ISO-8601, compared with the start time) → `200 Page<ClassSession>`: course, teacher, kind, start and end, room, live session, capacity, status. |
| `GET /session-bookings` | Optional `sessionId` → `200 Page<SessionBooking>`: session, learner, purchase, status, whether a pack session is used, the booking a make-up replaces, client id. |
| `GET /level-exams` | Optional `learnerId` → `200 Page<LevelExam>`: course, learner, level, date, external board, examiner, result, M45 credential. |
| `GET /practice-feedback` | Optional `learnerId` → `200 Page<PracticeFeedback>` (AI-generated): course, M91 recording, tier, feedback, focus points, status `draft` or `shared` with who shared it and when. |

| `POST /pack-purchases` | Body `PackPurchaseInput` (`packId`, `learnerId`, `feeInvoiceId`) → `201 PackPurchase` with sessions used `0`, status `active` and the expiry worked out from the institution's date. A paid pack names an unused M18 invoice of that learner in the pack's currency that is not draft, void or written off; a free pack names none (`null`). M41 never takes a payment (D87). |
| `POST /session-bookings` | Body `SessionBookingInput` (`clientId`, `deviceId`, `sessionId`, `learnerId`, `purchaseId`, `makeUpForBookingId`) → `201 SessionBooking`. Sent through the L2 outbox, so a booking recorded offline is sent once when back online; the same `clientId` never books twice. Uses one pack session unless it is a make-up for the learner's own no-show or institution-cancelled booking of the same course. |
| `POST /session-bookings/:id/cancel` | Body `{ by: "learner" \| "institution" }` → `200 SessionBooking`. An institution cancellation always returns a deducted session to the pack. A learner cancellation returns it when there are at least 24 hours until the start, measured in UTC. |

Invalid paging, a malformed `from` / `to`, or `to` before `from` returns `400`. Missing authentication returns `401`. Missing permission or entitlement returns `403`. An unknown `learnerId` or `sessionId` returns `404`. Writes (NEX-309, D108) check, in order: module off `403 module_disabled`; no `m41.course.read`, no `m41.booking.manage` or no active staff profile on the institution's date `403` (learners and families never write); no `Idempotency-Key` `400`; the same key again (tenant, user, path) returns the stored row with `200`; an invalid body, or an invoice that cannot pay for the pack, `422` with field paths and a fixed message, never the input; a pack, learner, invoice, session, purchase or booking in another tenant `404`; an inactive pack or a second trial for the same course, a full, started or unscheduled session, a pack that does not fit the session, a learner already booked, a make-up already used, or a booking that is not booked or has started `409`.

Cancellation resolves the booking in the tenant before checking its key. For purchase and booking, body references
are looked up after body validation. A booking also replays by the tenant's `clientId` before body validation.
M41 handles replays in its own transaction, so a retry returns the current stored row with `200` even when the
retry body differs. The backend audits successful changes as `m41.pack.purchased`, `m41.session.booked` and
`m41.session.cancelled` with IDs only. Replays do not add audit events.

Practice feedback and its focus points are sealed at rest. An unreadable sealed field returns a generic
`500` (NEX-345).

## Higher-ed academics (M42) — real backend (NEX-297) and mock (NEX-241, NEX-292)

Paths are relative to `/api/v1`. Every route requires an enabled M42 entitlement for higher-ed and vocational
institutions. Lists accept `page` and `pageSize` and the backend orders results by ID. Default staff roles hold
`m42.registration.read` and `m42.audit.read` as applicable, and administrators hold `m42.registration.decide`.

| Method and path | Request and response |
|---|---|
| `GET /program-requirements` | Needs `m42.registration.read` → `200 Page<ProgramRequirement>`: programme, name, category, credit system, minimum and maximum credits, subjects, effective year. |
| `GET /registration-windows` | Needs `m42.registration.read` → `200 Page<RegistrationWindow>`: programme, year level, year and period, opening and closing times, credit range, status. |
| `GET /elective-registrations` | Needs `m42.registration.read`; optional `learnerId`, `windowId` → `200 Page<ElectiveRegistration>`: window, learner, choices by priority, status, who decided and when, client id. |
| `GET /degree-audits` | Needs `m42.audit.read`; optional `learnerId` → `200 Page<DegreeAudit>`: credits earned and required, GPA and scale, progress per requirement, eligibility to graduate. |
| `GET /theses` | Needs `m42.audit.read`; optional `learnerId` → `200 Page<Thesis>`: title, supervisors, stage, milestones, external examiner, originality signal. |
| `GET /path-advice` | Needs `m42.audit.read`; optional `learnerId` → `200 Page<PathAdvice>` (AI-generated): suggestions with reasons, warnings, `draft` or `reviewed` with reviewer and time. Draft advice is returned only to viewers with `m42.registration.decide`. |
| `POST /elective-registrations/:id/decision` | Needs `m42.registration.read`. Body `{ status }` (`confirmed`, `waitlisted` or `rejected`) → `200 ElectiveRegistration`; confirming or rejecting records who decided and when, waitlisting does not. |
| `POST /path-advice/:id/review` | Needs `m42.audit.read`; no body → `200 PathAdvice` with status `reviewed`, the reviewer and time — the human check on AI advice (A-4). It never registers a learner. |

Invalid paging returns `400`. Missing authentication returns `401`. Missing permission or entitlement returns `403`.
An unknown `learnerId` or `windowId` returns `404`. Writes (NEX-292, D95) are online only and perform these checks in order.

1. A disabled module returns `403 module_disabled`.
2. A caller needs the read permission, `m42.registration.decide`, and an active staff profile on the institution's date. Otherwise the write returns `403 forbidden`.
3. An unknown or out-of-tenant registration or advice ID returns `404 not_found`.
4. A missing or blank `Idempotency-Key` returns `400 invalid_request`.
5. Repeating a key for the same tenant, user and path returns the current stored row with `200` and skips the audit.
6. An invalid decision body returns `422 invalid_request` with field paths and a fixed message.
7. A registration outside the submitted and waitlisted states, a second waitlist decision, a registration in a draft window, or already reviewed advice returns `409 conflict`.

The backend locks the target row and writes the change and its audit event in one transaction. The audit actions
are `m42.registration.decided` and `m42.advice.reviewed`, with IDs only.

## Online academy store (M43) — real backend (NEX-320) and mock (NEX-242, NEX-310)

Paths are relative to `/api/v1`. Every route requires an enabled M43 entitlement (test-prep, skill and online institutes). Lists are ordered by ID and accept `page` and `pageSize`. Staff roles hold `m43.store.read` and `m43.order.read`. Administrators hold `m43.store.manage`.

| Method and path | Request and response |
|---|---|
| `GET /store-products` | Needs `m43.store.read` → `200 Page<StoreProduct>`: kind, included items, slug, title, description, copy source (`manual` or `ai_draft`), price, earlier price, billing interval, trial days, status, publisher. |
| `GET /store-products/:id` | Needs `m43.store.read` → `200 StoreProduct`. |
| `GET /coupons` | Needs `m43.store.read` → `200 Page<Coupon>`: code, percent or amount, products, validity, redemptions and limit, active. |
| `GET /store-orders` | Needs `m43.order.read` → `200 Page<StoreOrder>`: buyer and buyer e-mail (personal data), learner, lines, coupon, subtotal, discount, tax, total, status, provider and payment reference (never card data), affiliate, payment time. |
| `GET /store-orders/:id` | Needs `m43.order.read` → `200 StoreOrder`. |
| `GET /store-subscriptions` | Needs `m43.order.read` → `200 Page<StoreSubscription>`: product, learner, status, current period, cancels at period end, provider subscription id. |
| `GET /affiliates` | Needs `m43.store.manage` → `200 Page<Affiliate>`: name, code, commission rate in basis points, payout e-mail, status. |
| `GET /affiliate-conversions` | Needs `m43.store.manage` → `200 Page<AffiliateConversion>`: affiliate, order, commission, status. |

| Method and path | Request and response |
|---|---|
| `POST /store-products/:id/publish` | Needs `m43.store.read`; no body → `200 StoreProduct` with status `published` and the publisher — the human action for AI-drafted copy (A-4). A bundle is published only when all its items are, in the same currency. |
| `POST /store-products/:id/archive` | Needs `m43.store.read`; no body → `200 StoreProduct` with status `archived`. Not for a product inside a published bundle. |
| `POST /coupons/:id/active` | Needs `m43.store.read`. Body `{ active }` → `200 Coupon`. Switching on needs an unexpired coupon with redemptions left. |
| `POST /store-orders/:id/refund` | Needs `m43.order.read`; no body → `200 StoreOrder` with status `refunded` (full refunds only). Only a demo provider (`demo_` prefix) can refund. Other providers return `409 conflict` with detail path `provider` and message `provider_unavailable`. On the real backend, the same transaction reverses the order's affiliate conversion if one exists. Coupon redemptions are retained. |

Invalid paging returns `400`. Missing authentication returns `401`. Missing permission or entitlement returns `403`. An unknown product or order returns `404`. The API returns buyer and payout e-mails as stored. The screens shorten e-mail addresses for viewers without `m43.store.manage`.

Writes are online only and check in this order (D110):

1. A disabled module returns `403 module_disabled`.
2. Missing route permission, `m43.store.manage` or an active staff profile on the institution's date returns `403 forbidden`.
3. A missing target in the tenant returns `404`.
4. A missing or blank `Idempotency-Key` returns `400`.
5. Reusing a successful key for the same tenant, user and path returns the current stored row with `200`.
6. An invalid coupon body returns `422` with field paths and a fixed message.
7. Publishing requires a draft with tenant-local references. A bundle's items must also be published in its currency. Archiving requires a published product outside any published bundle. Coupon switches must change the active flag, and activation requires an unexpired coupon with redemptions left. Refunds require a paid or fulfilled order and a demo provider. These conflicts return `409`.

The real backend audits successful changes as `m43.product.published`, `m43.product.archived`, `m43.coupon.switched` and `m43.order.refunded` with actor and target IDs only.

## Surveys & feedback (M44) — real backend (NEX-321, NEX-340)

Paths are relative to `/api/v1`. Every route requires an enabled M44 entitlement. Lists accept `page` and `pageSize`. Staff, learners and guardians hold `m44.survey.read`; only staff hold `m44.results.read` (D114).

| Method and path | Request and response |
|---|---|
| `GET /surveys` | Needs `m44.survey.read` → `200 Page<Survey>`. Viewers with `m44.survey.manage` get every survey; others only `open` or `closed` surveys whose audience matches one of their own role profiles (learners, guardians or staff). |
| `GET /surveys/answered` | Needs `m44.survey.read` → `200 SurveysAnswered` (`{ surveyIds }`): the viewer's own answered markers only, never anyone else's (including anonymous surveys, kept separate from responses). |
| `GET /surveys/:id` | Needs `m44.survey.read` → `200 Survey` under the same visibility. |
| `GET /surveys/:id/results` | Needs `m44.results.read` → `200 Page<QuestionResult>`: response count, minimum to show, `suppressed`, distribution and average (both `null` when suppressed). |
| `GET /surveys/:id/themes` | Needs `m44.results.read` → `200 Page<ThemeSummary>` (AI-generated): themes with mention count and sentiment, summary, responses used, `draft` or `published`. Only summaries based on at least the survey's minimum responses are returned. |
| `POST /surveys/:id/responses` | Needs `m44.survey.read`. Body `SurveyResponseInput` (`clientId`, `deviceId`, `answers`; each answer fills exactly one of `rating`, `optionIndexes` or `text`) → `201 SurveyResponse` (`200` on idempotent replay). Sent through the L2 outbox so answers saved offline send once on reconnect; an anonymous response keeps no respondent profile, no device id and only the institution's day (`YYYY-MM-DDT00:00:00Z`), with a separate unjoined marker preventing repeats (G-6, V-7). |

Lists are ordered by ID. Survey questions use their configured order in survey details and question ID order in results.
Results count the responses to each question and apply the minimum separately to each count. Rating distributions use
rating values as keys and include an arithmetic mean. Choice distributions count each selected zero-based index.
Text results show the response count and an empty distribution when the threshold is met. Result and theme endpoints
return `404` for unknown surveys. For faculty feedback they also return `404` unless the viewer has a listed staff
profile for that survey, such as the subject or their manager (D120).

Invalid paging returns `400`. Missing authentication returns `401`. The response write checks the following in order.

1. M44 off returns `403 module_disabled`. Missing `m44.survey.read` returns `403 forbidden`.
2. A survey outside the tenant returns `404`. Missing an active profile for the audience on the institution's date
   returns `403`. For targeted surveys, a learner needs an active enrolment in a listed class group or in a group
   belonging to a listed course space. A guardian qualifies through a linked learner's enrolment.
3. A draft or archived survey returns `404`. A missing `Idempotency-Key` returns `400`.
4. The same key for the same tenant, user and path, or the same `clientId` on the survey, returns the stored
   response with `200`. On named and confidential surveys, `clientId` replay requires the original user.
5. An invalid body returns `422` with field paths and a fixed message. A survey that is closed or outside
   `[opensAt, closesAt)`, an existing answered marker or a conflicting client ID, a missing required answer,
   or an answer that does not fit its question returns `409`.

Each new response records `m44.response.recorded` with the survey as its target. Anonymous writes record a system
actor and use an ID whose timestamp encodes only the institution's submission day. Free-text answers are sealed under the
tenant's `tenant_data` key before storage (without adding any person link to anonymous rows); failure to store or read
sealed answer text returns `500` with a generic message.

## Credentials & badges (M45) — real backend (NEX-322, NEX-323) and mock

Paths are relative to `/api/v1`. Every route except public verification requires an enabled M45 entitlement and `m45.credential.read`, which staff, learners and guardians hold in the prototype. Administrators hold `m45.credential.issue`. Lists accept `page` and `pageSize` and the real backend orders them by ID.

| Method and path | Request and response |
|---|---|
| `GET /credential-templates` | `200 Page<CredentialTemplate>`: code, kind, name, description, criteria, outcomes, image, format, validity months, status. |
| `GET /issued-credentials` | `200 Page<IssuedCredential>`: template, learner, format, credential id, issuer, recipient hash, issue and expiry times, status, revocation time and reason, verification code, status-list index, proof (a public-key reference only), evidence. Issuers get every credential; learners their own; guardians their linked minors' credentials except those the learner hid. |
| `GET /issued-credentials/hidden` | `200 HiddenCredentials` (`{ credentialIds }`): ids of the signed-in learner's own credentials currently hidden from the family view. |
| `GET /issued-credentials/:id` | `200 IssuedCredential` under the same visibility. |
| `POST /issued-credentials` | Needs `m45.credential.issue` and an active staff profile on the institution's date, plus `Idempotency-Key`. Body `CredentialIssueInput` (`templateId`, `learnerId`, `evidenceEntryIds` ≤ 10) → `201 IssuedCredential` (`200` on replay). Creates a credential with a salted SHA-256 recipient hash and a `valid` public verification record. For verifiable formats, OpenBao signs the credential with the institution's Ed25519 key and the response proof carries the versioned public-key reference. |
| `POST /issued-credentials/:id/revoke` | Needs `m45.credential.issue` and an active staff profile on the institution's date, plus `Idempotency-Key`. Body `CredentialRevokeInput` (`reason`, 1–300 chars) → `200 IssuedCredential`. Marks an `issued` credential `revoked`, records `revokedAt` and `revokedReason`, and updates its public verification record to `revoked`. |
| `POST /issued-credentials/:id/share` | Needs `m45.credential.read` and an active learner profile on the institution's date, plus `Idempotency-Key`; own credentials only. Body `CredentialShareInput` (`shared: boolean`) → `200 HiddenCredentials`. Hides (`shared: false`) or shows (`shared: true`) the credential in the family view. |
| `GET /credential-verifications/:code` | Public, no session → `200 CredentialVerification`: `valid`, `revoked`, `expired` or `not_found`, with kind, credential name, institution and dates when found. Unknown, malformed and over-long codes return the same `not_found` response with `verificationCode: "UNKNOWN"` and null details on the real backend. |

Invalid paging returns `400`. Authenticated reads check the session (`401`), the M45 entitlement (`403 module_disabled`), then the read permission (`403 forbidden`). A credential outside the viewer's scope returns `404`. The real backend calculates expiry from the stored UTC expiry time on each read. Public checks count against a Valkey limit of 60 per socket IP per 10 minutes before looking up the code. Exceeding the limit or losing Valkey returns `429 rate_limited` with `Retry-After` in seconds.

M45 writes are online only (D111). The real backend checks the session (`401`), entitlement (`403 module_disabled`), read permission, issue permission for staff writes and an active staff or learner profile on the institution's date (`403 forbidden`). A missing `Idempotency-Key` returns `400`. A successful key replay for the same tenant, user and path returns the current credential or hidden set with `200`. Replaying an issue requires the same validated input, including evidence order. Reusing the key with different valid issue input returns `409 conflict`. The credential row stores the scoped key digest. M45 serves replay responses from current records.

An invalid body returns `422` with field paths and fixed messages. An unknown template, learner or credential, including another learner's credential on `/share`, returns `404`. An inactive template, evidence outside the learner's portfolio, or a revocation of a credential that has expired or been revoked returns `409`.

Each successful write records `m45.credential.issued`, `m45.credential.revoked` or `m45.credential.shared` with IDs only. The private key stays in OpenBao and the signature stays in the credential database. The authorized `IssuedCredential` response includes the verification code.

## HR & recruitment (M47) — mock (NEX-368, NEX-415, NEX-416, NEX-417, NEX-418); staff records and recruitment real backend (NEX-439, NEX-440, NEX-464)

Paths are relative to `/api/v1`. Every route requires an enabled M47 entitlement and is limited to institution owners and administrators in the prototype (`m47.staff.read` for staff, onboarding and positions; `m47.staff.manage` for onboarding task completion, position status and employment status writes; `m47.recruitment.read` for recruitment reads; `m47.recruitment.manage` for job post, applicant, offer and interview writes; `m47.screening.decide` for human CV screening decisions). Lists accept `page` and `pageSize`. Writes are online only (L1) and require an `Idempotency-Key` header.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /positions` | `m47.staff.read` | `?page=&pageSize=` → `200 Page<Position>`: code, title, department, employment type, headcount, filled count, status. |
| `GET /staff-employments` | `m47.staff.read` | `?page=&pageSize=` → `200 Page<StaffEmployment>`: staff profile, position, employee number, type, start/end/probation dates, status, left reason, line manager, last-4 payroll hints only. |
| `GET /staff-employments/:id` | `m47.staff.read` | `200 StaffEmployment` for a record in the viewer's tenant. |
| `GET /onboarding-tasks` | `m47.staff.read` | `?staffEmploymentId=&page=&pageSize=` → `200 Page<OnboardingTask>`: checklist title, kind, owner, due date, completion time and completer. |
| `GET /job-posts` | `m47.recruitment.read` | `?page=&pageSize=` → `200 Page<JobPost>`: position, title, description, closing date, status, published time, external channel references (no secrets), `aiDrafted`. |
| `GET /job-posts/:id` | `m47.recruitment.read` | `200 JobPost` for a post in the viewer's tenant. |
| `GET /applicants` | `m47.recruitment.read` | `?jobPostId=&page=&pageSize=` → `200 Page<Applicant>`: name, email, phone, source, stage, rejection reason, CV file metadata only, retention date. |
| `GET /applicants/:id` | `m47.recruitment.read` | `200 Applicant` for an applicant in the viewer's tenant. |
| `GET /interviews` | `m47.recruitment.read` | `?applicantId=&page=&pageSize=` → `200 Page<Interview>`: scheduled time, duration, mode, panel, status, scores, recommendation, notes. |
| `GET /offers` | `m47.recruitment.read` | `?applicantId=&page=&pageSize=` → `200 Page<Offer>`: applicant, position, start date, annual salary (minor units + currency), status, sent and response times. |
| `GET /cv-screening-suggestions` | `m47.recruitment.read` | `?applicantId=&page=&pageSize=` → `200 Page<CvScreeningSuggestion>`: `aiGenerated: true`, match band, criteria/evidence reasons, bias check flag, human decision, decider and decision time. |
| `POST /onboarding-tasks/:id/done` | `m47.staff.manage` + active staff profile | `Idempotency-Key`, no body → `200 OnboardingTask` (open task only; records `doneAt` and the caller's `doneByStaffProfileId`). |
| `POST /positions/:id/status` | `m47.staff.manage` | `Idempotency-Key`, body `PositionStatusInput` (`{ status }`: `open`, `frozen` or `closed`) → `200 Position` (`open` → `frozen` / `closed`, `frozen` → `open` / `closed`; `closed` is final). |
| `POST /staff-employments/:id/status` | `m47.staff.manage` | `Idempotency-Key`, body `EmploymentStatusInput` (`{ status, leftReason, endDate }`; `leftReason` and `endDate` required iff `left`, `endDate` on or after `startDate`) → `200 StaffEmployment` (`onboarding` → `active`, `active` → `on_notice` / `left`, `on_notice` → `left`; `left` is final). |
| `POST /job-posts/:id/publish` | `m47.recruitment.manage` | `Idempotency-Key`, no body → `200 JobPost` (`draft` → `published`, sets `publishedAt`). |
| `POST /job-posts/:id/close` | `m47.recruitment.manage` | `Idempotency-Key`, no body → `200 JobPost` (`published` → `closed`). |
| `POST /applicants/:id/stage` | `m47.recruitment.manage` | `Idempotency-Key`, body `ApplicantStageMoveInput` (`{ stage, rejectionReason }`) → `200 Applicant`: advances one stage (`applied` → `screening` → `interview` → `offer` → `hired`, with `hired` requiring an `accepted` offer), or moves from an active stage to `rejected` (with `rejectionReason`) or `withdrawn`. |
| `POST /cv-screening-suggestions/:id/decision` | `m47.screening.decide` + active staff profile | `Idempotency-Key`, body `CvScreeningDecisionInput` (`{ decision }`: `accepted` or `overridden`) → `200 CvScreeningSuggestion` (`pending` only; records the caller's staff profile and time, never changes the applicant's stage, A-4). |
| `POST /offers/:id/send` | `m47.recruitment.manage` | `Idempotency-Key`, no body → `200 Offer` (`draft` → `sent`, sets `sentAt`). |
| `POST /offers/:id/response` | `m47.recruitment.manage` | `Idempotency-Key`, body `OfferResponseInput` (`{ status }`: `accepted` or `declined`) → `200 Offer` (`sent` only, sets `respondedAt`). |

**Real backend (NEX-439) and mock:** `GET /positions`, `GET /staff-employments`, `GET /staff-employments/:id`,
`GET /onboarding-tasks` and the three staff writes (`onboarding-tasks/:id/done`, `positions/:id/status`,
`staff-employments/:id/status`) are served by the real backend with the same shapes, order of checks and errors:
`400` without `Idempotency-Key` (path `Idempotency-Key`), `422` with field paths only (`body` for a non-object body or an
unknown key), `404` for another tenant's ID (also as the `staffEmploymentId` filter), `409` for a move the status does
not allow, `403` without the permission, without the caller's own active staff profile (task completion), or with M47
switched off (`module_disabled`). The same key and body replays the first result once. Each write is audited
(`m47.onboardingTask.completed`, `m47.position.statusChanged`, `m47.staffEmployment.statusChanged`) with field names
only. The recruitment reads (`GET /job-posts`, `/job-posts/:id`, `/applicants`, `/applicants/:id`, `/interviews`,
`/offers`, `/cv-screening-suggestions`) are also real (NEX-440): `m47.recruitment.read`, `jobPostId` / `applicantId`
filters answer `404` for an unknown or other-tenant ID, and interview notes are decrypted for the response (an
unreadable value is returned as `null`). The eight recruitment writes are real too (NEX-464): job post publish / close, applicant stage, offer send /
response / withdraw and interview outcome need `m47.recruitment.manage`; the CV screening decision needs
`m47.screening.decide` and the caller's own active staff profile, and never moves the applicant's stage. Order: `404`
→ `Idempotency-Key` (`400`) → body (`422`, field paths only; unknown fields answer `body`) → state (`409`; `hired`
needs an accepted offer). Interview scores only from panel members (`422` `scores`); the response carries the
decrypted notes, and notes never appear in audit rows.
| `POST /offers/:id/withdraw` | `m47.recruitment.manage` | `Idempotency-Key`, no body → `200 Offer` (`sent` only → `withdrawn`). |
| `POST /interviews/:id/outcome` | `m47.recruitment.manage` | `Idempotency-Key`, body `InterviewOutcomeInput` (`{ status, scores, recommendation }`; `done`, `cancelled` or `no_show`; `recommendation` required iff `done`; `scores` empty unless `done` and every scorer on the panel) → `200 Interview` (`scheduled` only). |

Status codes: `200` on success (including idempotent replay of the same `Idempotency-Key` for the same tenant, user and path), `400` (`invalid_request`) when `Idempotency-Key` is missing or paging is invalid, `401` without a session, `403` when M47 is disabled (`module_disabled`) or the caller lacks the required permission or an active staff profile for onboarding completion or CV screening decisions (`forbidden`), `404` (`not_found`) for an unknown or other tenant's `:id` or filter ID (`staffEmploymentId`, `jobPostId`, `applicantId`), `409` (`conflict`) for a disallowed transition (such as skipping a stage, hiring without an accepted offer, acting on a completed onboarding task, closed position or `left` employment, or acting on an already decided or closed record), and `422` (`invalid_request`, field paths with a fixed message, never echoing input) for an invalid write body (including missing `leftReason` / `endDate` for `left`, or `endDate` before `startDate`).

## Staff attendance & leave (M49) — real backend (NEX-405, NEX-372, NEX-419, NEX-420, NEX-441, NEX-465)

Paths are relative to `/api/v1`. Every route requires an enabled M49 entitlement. Attendance and shift reads require `m49.attendance.read`; leave reads require `m49.leave.request`. Writes require an `Idempotency-Key` header and an active staff profile on the institution's date: clock in/out is L2 offline-queued (`m49.attendance.clock`, deduplicated by `clientId`), and leave apply/cancel (`m49.leave.request`) and decision (`m49.leave.approve`) are L1 online-only. Lists accept `page` and `pageSize`.

The nine reads run on the real backend (NEX-441) with the mock's rules: attendance rows (`/shift-assignments`,
`/staff-clock-events`, `/staff-attendance-days`) are everyone's with `m49.policy.manage`, else the caller's own staff
profile only; leave balances and requests are everyone's with `m49.policy.manage` or `m49.leave.approve`. A
`staffProfileId` filter the caller may not use, or an unknown one, answers `404`; a caller without a staff profile gets
an empty list. A leave request's `reason` (sealed, `field_health` key, D175) and `document` are `null` unless the
caller owns the request or holds `m49.leave.approve`. The four writes are real too (NEX-465), with the rules and
status codes below; leave balances move in the same transaction, the reason is sealed before it is stored, and stored
replies of M49 writes are sealed under the `field_health` key (D175).

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /shifts` | `m49.attendance.read` | `?page=&pageSize=` → `200 Page<Shift>`: institution/campus shift name, start and end clock times, break and grace minutes, ISO weekdays (`1`–`7`). |
| `GET /shift-assignments` | `m49.attendance.read` | `?staffProfileId=&page=&pageSize=` → `200 Page<ShiftAssignment>`: staff profile, shift, effective date range. |
| `GET /staff-clock-events` | `m49.attendance.read` | `?staffProfileId=&page=&pageSize=` → `200 Page<StaffClockEvent>`: `in` / `out`, UTC time, capture method (`app`, `kiosk_qr`, `nfc`, `manual`), geofence result (`inside`, `outside`, `not_checked`), recorder and manual reason (manual only). |
| `GET /staff-attendance-days` | `m49.attendance.read` | `?staffProfileId=&page=&pageSize=` → `200 Page<StaffAttendanceDay>`: calendar date, shift, status (`present`, `late`, `half_day`, `absent`, `on_leave`, `holiday`, `weekly_off`), first in, last out, worked minutes, late minutes. |
| `GET /leave-types` | `m49.leave.request` | `?page=&pageSize=` → `200 Page<LeaveType>`: code, name, paid, document required, sensitive, half-day allowed, active. |
| `GET /leave-policies` | `m49.leave.request` | `?page=&pageSize=` → `200 Page<LeavePolicy>`: leave type, employment types, accrual, days per year, carry-forward max, effective date. |
| `GET /leave-balances` | `m49.leave.request` | `?staffProfileId=&page=&pageSize=` → `200 Page<LeaveBalance>`: staff profile, leave type, year, granted, carried forward, taken, pending, available (`granted + carriedForward − taken − pending`). |
| `GET /staff-leave-requests` | `m49.leave.request` | `?staffProfileId=&page=&pageSize=` → `200 Page<StaffLeaveRequest>`: leave type, dates, half-day, days, status, cover flag, decider, decision time and note; `reason` and `document` metadata are redacted to `null` unless the viewer is the requester or holds `m49.leave.approve` (V-2). |
| `GET /staff-leave-requests/:id` | `m49.leave.request` | `200 StaffLeaveRequest` under the same own-scope and redaction rules. |
| `POST /staff-clock-events` | `m49.attendance.clock` + active staff profile | `Idempotency-Key`, body `StaffClockEventInput` (`{ clientId, kind, at, method, deviceId }`; `method` excludes `manual`; `at` at most 5 minutes ahead) → `201 StaffClockEvent` (`geofence: "not_checked"`, `recordedByStaffProfileId: null`, `manualReason: null`). Replaying a saved `clientId` for the same tenant and staff profile returns the saved event with `200`; another staff profile's `clientId` returns `409`. |
| `POST /staff-leave-requests` | `m49.leave.request` + active staff profile | `Idempotency-Key`, body `StaffLeaveRequestInput` (`{ leaveTypeId, from, to, halfDay, reason, coverNeeded }`; active leave type, `to >= from`, `halfDay` only when `from = to` and allowed, ≤ 365 days) → `201 StaffLeaveRequest` (`status: "pending"`, adds days to `pending` and subtracts from `available`). Replaying the same `Idempotency-Key` returns the stored `201`. |
| `POST /staff-leave-requests/:id/cancel` | `m49.leave.request` + active staff profile (own request only) | `Idempotency-Key`, no body → `200 StaffLeaveRequest` (`pending` → `cancelled`, returns `days` from `pending` to `available`). Replaying the same `Idempotency-Key` returns the stored `200`. |
| `POST /staff-leave-requests/:id/decision` | `m49.leave.approve` + active staff profile (not the requester) | `Idempotency-Key`, body `LeaveDecisionInput` (`{ decision, note }`: `approved` or `rejected`; `note` required when `rejected`) → `200 StaffLeaveRequest` (`pending` → `approved` or `rejected`, records decider, time and note; removes `days` from `pending` and adds to `taken` on approval). Replaying the same `Idempotency-Key` returns the stored `200`. |

Own-scope rules: for shift assignments, clock events and attendance days, holders of `m49.policy.manage` may read any tenant staff member (or all rows when `staffProfileId` is omitted); everyone else sees only their own staff profile's rows. For leave balances and leave requests, holders of `m49.policy.manage` or `m49.leave.approve` may read any tenant staff member (or all rows when `staffProfileId` is omitted); everyone else sees only their own rows. Passing a `staffProfileId` or `:id` outside the viewer's scope or tenant returns `404`.

Status codes: `200` on reads, `clientId` replay of an existing clock event, leave cancel/decision and their `Idempotency-Key` replays; `201` on new clock events and new leave requests (and `Idempotency-Key` replay of leave apply); `400` (`invalid_request`) when `Idempotency-Key` is missing or paging is invalid; `401` without a session; `403` when M49 is disabled (`module_disabled`), the caller lacks the required permission or an active staff profile, or an approver attempts to decide their own leave request (`forbidden`); `404` (`not_found`) for an unknown, out-of-tenant or out-of-scope `staffProfileId` or `:id`; `409` (`conflict`) for a `clientId` belonging to another staff member, an overlapping pending/approved leave request, insufficient available balance, or cancelling/deciding a request that is not `pending`; and `422` (`invalid_request`, field paths with a fixed message, never echoing input) for an invalid body (including `at` more than 5 minutes ahead, an inactive or unknown `leaveTypeId`, disallowed `halfDay`, `to` before `from`, > 365 days, or a missing rejection `note`).

## Payroll (M48) — reads, filings, bank files, flags, flag decisions and pay run writes real (NEX-406, NEX-421, NEX-422, NEX-442, NEX-443, NEX-466)

Paths are relative to `/api/v1`. Every route requires an enabled M48 entitlement. Payroll is online only (L0): client queries and mutations opt out of the persisted cache (`NO_PERSIST`) so salary data and signed file links never stay on the device. Writes require an `Idempotency-Key` header and an active staff profile on the institution's date. Lists accept `page` and `pageSize`.

Seven reads run on the real backend (NEX-442): `/payroll-rule-packs` (global per country, D176), `/salary-structures`,
`/pay-runs`, `/pay-runs/:id` (`m48.payroll.read`), and `/payslips`, `/payslips/:id`, `/payslips/:id/file`
(`m48.payroll.read` or `m48.payslip.read`; without `m48.payroll.read` only the caller's own published payslips, anything
else `404`). The file route answers a short-lived signed link only when a PDF is stored (the payslip's server-side
storage key); without one it answers `404`.

The five pay run writes run on the real backend (NEX-466) with the mock's rules: `m48.payroll.run`, then the
caller's own active staff profile (`403`), the pay run (`404`), the `Idempotency-Key` (`400`), then the state (`409`).
`calculate` sums the run's existing payslips (no calculation from salary structures or rule packs yet). One audit row
per write (`m48.payRun.calculated`, `approved`, `paid`, `cancelled`, `payslipsPublished`) with field names only, never
amounts.

Filings, bank payment files, anomaly flags and the flag decision run on the real backend too (NEX-443):
`/statutory-filings` needs `m48.payroll.read` or `m48.filing.manage` (`403` otherwise); flag notes are sealed under
the tenant's `tenant_data` key, returned decrypted (`null` when unreadable) and never logged or audited (field names
only). A decision never moves the pay run. There is no bank file download route (D176).

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /payroll-rule-packs` | `m48.payroll.read` | `?page=&pageSize=` → `200 Page<PayrollRulePack>`: versioned country rule packs with effective dates, source, `demo` flag and pay components. |
| `GET /salary-structures` | `m48.payroll.read` | `?staffEmploymentId=&page=&pageSize=` → `200 Page<SalaryStructure>`: employment salary structure lines (minor units or percent of basic) and currency. |
| `GET /pay-runs` | `m48.payroll.read` | `?page=&pageSize=` → `200 Page<PayRun>`: pay period, pay date, currency, status (`draft`, `calculated`, `approved`, `paid`, `cancelled`), staff count, gross / deduction / net totals (minor units), approver and approval time. |
| `GET /pay-runs/:id` | `m48.payroll.read` | `200 PayRun` for a pay run in the viewer's tenant. |
| `GET /payslips` | `m48.payroll.read` or `m48.payslip.read` | `?payRunId=&staffProfileId=&page=&pageSize=` → `200 Page<Payslip>`: earning/deduction lines, gross, deductions, net (minor units), paid and loss-of-pay days, `bankAccountLast4` (4 digits only), opaque file id, `publishedAt`. |
| `GET /payslips/:id` | `m48.payroll.read` or `m48.payslip.read` | `200 Payslip` under the same own-scope rules. |
| `GET /payslips/:id/file` | `m48.payroll.read` or `m48.payslip.read` | `200 FileLink` (`{ url, expiresAt }`, 5-minute TTL, never cached or persisted) under the same own-scope rules; returns `404` when the payslip has no attached `file`. |
| `GET /statutory-filings` | `m48.payroll.read` or `m48.filing.manage` | `?page=&pageSize=` → `200 Page<StatutoryFiling>`: country code, kind, rule pack, period, linked pay runs, status (`draft`, `generated`, `submitted`, `accepted`, `rejected`), opaque file id, submission metadata and rejection note. |
| `GET /bank-payment-files` | `m48.payroll.read` | `?payRunId=&page=&pageSize=` → `200 Page<BankPaymentFile>`: provider key, format (`csv`, `fixed_width`, `xml`), currency, line count, total amount, SHA-256, opaque file id, status (`generated`, `downloaded`, `confirmed_paid`, `cancelled`) and download metadata (never file contents or bank account numbers). |
| `GET /payroll-anomaly-flags` | `m48.payroll.read` | `?payRunId=&page=&pageSize=` → `200 Page<PayrollAnomalyFlag>`: `aiGenerated: true`, kind, severity (`info`, `warning`, `critical`), field-level reasons, human resolution (`open`, `confirmed_issue`, `dismissed`), resolver, time and note. |
| `POST /pay-runs/:id/calculate` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, no body → `200 PayRun` (`draft` or `calculated` → `calculated`; recomputes `staffCount`, `grossTotal`, `deductionTotal`, `netTotal` from the run's payslips; requires at least one payslip). |
| `POST /pay-runs/:id/approve` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, no body → `200 PayRun` (`calculated` → `approved`, records `approvedByStaffProfileId` and `approvedAt`; returns `409` while any `open` `critical` AI anomaly flag exists for the run). |
| `POST /pay-runs/:id/pay` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, no body → `200 PayRun` (`approved` → `paid`). |
| `POST /pay-runs/:id/cancel` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, no body → `200 PayRun` (`draft` or `calculated` → `cancelled`). |
| `POST /pay-runs/:id/publish-payslips` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, no body → `200 Page<Payslip>` (`approved` or `paid` run; sets `publishedAt` on any unpublished payslips in the run). |
| `POST /payroll-anomaly-flags/:id/decision` | `m48.payroll.run` + active staff profile | `Idempotency-Key`, body `AnomalyFlagDecisionInput` (`{ resolution, note }`: `confirmed_issue` or `dismissed`; `note` 1–500 chars required when `dismissed`) → `200 PayrollAnomalyFlag` (`open` only; records `resolvedByStaffProfileId`, `resolvedAt` and `resolutionNote`). |

Own-scope rules: holders of `m48.payroll.read` may read all tenant payslips and fetch their file links, and filter by `payRunId` or any tenant `staffProfileId`. Holders of `m48.payslip.read` without `m48.payroll.read` see only their own published payslips (`publishedAt` non-null) and may fetch file links only for those payslips; requesting another `staffProfileId`, another staff member's payslip `:id`, or an unpublished payslip `:id` returns `404`.

Status codes: `200` on reads, file links, writes and `Idempotency-Key` replays (replaying the same `Idempotency-Key` for the same tenant, user and path returns the stored `200` response without re-applying the change); `400` (`invalid_request`) when `Idempotency-Key` is missing or paging is invalid; `401` without a session; `403` when M48 is disabled (`module_disabled`) or the caller lacks the required permission or an active staff profile for writes (`forbidden`); `404` (`not_found`) for an unknown, other-tenant or out-of-scope `:id` or filter ID (`staffEmploymentId`, `payRunId`, `staffProfileId`), or a payslip with `file: null`; `409` (`conflict`) for a disallowed pay-run state transition, calculating a pay run with no payslips, approving a run with an `open` `critical` AI anomaly flag, or deciding a flag that is not `open`; and `422` (`invalid_request`, field paths with a fixed message, never echoing input) for an invalid decision body (including a missing or over-long `note` when dismissing).

## Appraisal & development (M50) — real reads and writes (NEX-407, NEX-423, NEX-444, NEX-467)

Paths are relative to `/api/v1` and require an enabled M50 entitlement. POST routes require an active staff profile. Lists accept `page` and `pageSize` and use the standard page envelope. The campus client leaves observation, review and AI suggestion responses out of the device's persisted cache.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /appraisal-cycles` | `m50.appraisal.read` or `m50.appraisal.manage` | `200 Page<AppraisalCycle>` with names, calendar ranges, review deadlines and status. |
| `GET /staff-goals` | `m50.appraisal.read` or `m50.appraisal.manage` | Optional `staffEmploymentId` → `200 Page<StaffGoal>` with titles, cycle links, due dates and status. |
| `GET /staff-observations` | `m50.appraisal.read` or `m50.appraisal.manage` | `200 Page<StaffObservation>` with observation focus, ratings, comments and sharing status. |
| `GET /staff-observations/:id` | `m50.appraisal.read` or `m50.appraisal.manage` | `200 StaffObservation` under the same observation scope. |
| `GET /appraisal-reviews` | `m50.appraisal.read` or `m50.appraisal.manage` | Optional `appraisalCycleId` and `staffEmploymentId` → `200 Page<AppraisalReview>` with reviewer, rating, comments, status and completion dates. |
| `GET /appraisal-reviews/:id` | `m50.appraisal.read` or `m50.appraisal.manage` | `200 AppraisalReview` under the same employment scope. |
| `GET /pd-courses` | `m50.pd.read` | `200 Page<PdCourse>` with titles, providers, delivery modes, hours and dates. |
| `GET /staff-certifications` | `m50.appraisal.read` or `m50.appraisal.manage` | Optional `staffProfileId` → `200 Page<StaffCertification>` with issuers, issue dates and optional expiry dates. |
| `GET /appraisal-ai-suggestions` | `m50.appraisal.manage` | Optional `observationId` and `appraisalReviewId` → `200 Page<AppraisalAiSuggestion>` with kind, text, reasons and human decision status. |
| `POST /staff-goals` | `m50.appraisal.read` for own employment, or `m50.appraisal.manage` for a selected employment | `StaffGoalInput` (employment, title, optional due date and a cycle that is not closed) → `201 StaffGoal` in draft. |
| `POST /staff-goals/:id/status` | `m50.appraisal.manage` | `StaffGoalStatusInput` → `200 StaffGoal`. A draft can be agreed or dropped. An agreed goal can be achieved, partly achieved, not achieved or dropped. |
| `POST /staff-observations` | `m50.appraisal.manage` | `StaffObservationInput` (another staff profile, observation timestamp, focus, ratings, optional class group and comments) → `201 StaffObservation` in draft. |
| `POST /staff-observations/:id/share` | Appraisal read or manage permission and the draft's observer | No body → `200 StaffObservation` in shared status. |
| `POST /staff-observations/:id/acknowledge` | Appraisal read or manage permission and the observed staff member | No body → `200 StaffObservation` in acknowledged status. |
| `POST /appraisal-reviews/:id/self-review` | Appraisal read or manage permission and the reviewed staff member | `SelfReviewInput` (comments) for a not-started or self-review record in an open cycle → `200 AppraisalReview`. |
| `POST /appraisal-reviews/:id/manager-review` | `m50.appraisal.manage` and the assigned reviewer | `ManagerReviewInput` (comments and a rating from 1 to 5) for a record at manager review → `200 AppraisalReview`. |
| `POST /appraisal-reviews/:id/sign-off` | Appraisal read or manage permission and the reviewed staff member | No body for a completed review → `200 AppraisalReview` in signed-off status. |
| `POST /appraisal-ai-suggestions/:id/decision` | `m50.appraisal.manage` | `AppraisalAiDecisionInput` (accepted or rejected) for a pending suggestion → `200 AppraisalAiSuggestion`. The decision updates the suggestion record. |

All records are tenant-scoped. Managers with `m50.appraisal.manage` can read all tenant goals, observations, reviews and certifications on the corresponding read routes. Other appraisal readers can see only goals and reviews for their own employment and certifications for their own staff profile. They can read observations they authored and shared or acknowledged observations about them. Cycles and the separately permissioned course catalogue are tenant-wide.

Observation comments, self-review comments, manager comments and AI suggestion text are sealed at rest. The real API returns `null` when a sealed field is unreadable. Certifications expose the optional opaque file ID.

Each POST requires `Idempotency-Key`. The two creates replay their original response. The seven record actions recheck current access on replay and return the current record with the saved status, without another write or audit event. Using another person's record-action key returns `409 conflict`. Successful writes audit field names only under `m50.staffGoal.*`, `m50.staffObservation.*`, `m50.appraisalReview.*` and `m50.appraisalAiSuggestion.decided`.

Errors use `ApiError`. A missing or malformed key returns `400`, a missing or invalid session returns `401`, and a disabled module, missing permission, missing active staff profile or disallowed action on a visible record returns `403`. Unknown, out-of-tenant and hidden records return `404`, as does an AI decision attempted without manage permission. A conflicting state or key reuse for a different request returns `409`. Invalid write input returns `422` with field paths.

State as of 2026-12-10.

## Substitute & cover (M51) — real reads and writes (NEX-445, NEX-468)

Paths are relative to `/api/v1`. An enabled M51 entitlement is required and records are scoped to the viewer's tenant. Lists accept `page` and `pageSize` and use the standard page envelope. Cover requests carry the absent staff profile, date, periods and status. Absence reasons are excluded.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /cover-requests` | `m51.cover.read` or `m51.cover.manage` | Optional `date` (YYYY-MM-DD) → `200 Page<CoverRequest>`. |
| `GET /cover-requests/:id` | `m51.cover.read` or `m51.cover.manage` | `200 CoverRequest`. |
| `GET /cover-assignments` | `m51.cover.read` or `m51.cover.manage` | Optional `coverRequestId` → `200 Page<CoverAssignment>` with substitute, source, status and notification timestamp. |
| `GET /cover-proposals` | `m51.cover.manage` | Optional `coverRequestId` → `200 Page<CoverProposal>` with candidate, rank, reasons and human decision. |
| `GET /cover-fairness-rules` | `m51.cover.manage` | `200 Page<CoverFairnessRule>` with limits, exclusions and effective dates. |
| `GET /cover-loads` | `m51.cover.manage` | Optional `weekStart` (YYYY-MM-DD) → `200 Page<CoverLoad>` with cover counts and minutes by staff member. |
| `POST /cover-proposals/:id/accept` | `m51.cover.manage` | No body → `200 CoverProposal` in accepted status. Creates a proposal-sourced assignment. |
| `POST /cover-proposals/:id/override` | `m51.cover.manage` | `CoverOverrideInput` with `chosenStaffProfileId` → `200 CoverProposal` in overridden status. Creates a manual assignment. |
| `POST /cover-assignments` | `m51.cover.manage` | `CoverManualAssignInput` with `coverRequestId`, `timetableSlotId` and `coverStaffProfileId` → `201 CoverAssignment`. |
| `POST /cover-assignments/:id/notify` | `m51.cover.manage` | No body → `200 CoverAssignment` with notification timestamp. Records notification once per assigned duty without sending a message. |
| `POST /cover-assignments/:id/cancel` | `m51.cover.manage` | No body → `200 CoverAssignment` in cancelled status. Recalculates request coverage. |
| `POST /cover-assignments/:id/done` | `m51.cover.read` or `m51.cover.manage`, own assignment only | No body → `200 CoverAssignment` in done status. Repeating completion of a done duty returns the done record. The client queues offline completion. |

The real API returns `400 invalid_request` for malformed calendar dates. It computes cover loads from assigned and completed duties using the duration of the matching request period. Weeks start on Monday. Results are ordered by week and staff profile.

Writes require the caller's own active staff profile on the tenant's date (`403`) and an `Idempotency-Key` (`400` if missing). The real API uses the standard replay window for the original request and response. A proposal decision requires a pending proposal and an available period. Cover must be assigned to active staff who differ from the absent staff member.

Writes return `404` for missing or out-of-tenant records, `422` for invalid body fields, and `409` for state or slot conflicts. For completion of someone else's assignment, managers receive `403` and readers receive `404`. The real API records one field-name-only audit event per change under `m51.coverProposal` or `m51.coverAssignment`. Repeating a completed duty does not add an event.

Errors use `ApiError`. A missing or invalid session returns `401`. Missing permission, a disabled module or no active staff profile for a write returns `403`. Unknown or out-of-tenant records and filters return `404`. For completion on another person's assignment, managers receive `403` and other readers receive `404`. A conflicting state such as an occupied period, an already decided proposal or a second notification returns `409`. Invalid body fields return `422`; a missing `Idempotency-Key` returns `400`.

State as of 2026-12-10.

## Inventory & assets (M57) — real reads (NEX-446, NEX-469) and writes (NEX-470)

Paths are relative to `/api/v1` and require an enabled M57 entitlement. Lists accept `page` and `pageSize` and use the standard page envelope.
Lists for counts, count lines, audits, audit lines and reorder suggestions are ordered by ID.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /inventory-stores` | `m57.inventory.read` | `200 Page<InventoryStore>` with store names, codes, custodian links and active status. |
| `GET /stock-items` | `m57.inventory.read` | `200 Page<StockItem>` with SKUs, names, units, reorder levels, reorder quantities and unit costs. |
| `GET /stock-movements` | `m57.inventory.read` | Optional `storeId` and `stockItemId` → `200 Page<StockMovement>` with kind, quantity, counterpart store, recipient, reason and occurrence timestamp. |
| `GET /stock-levels` | `m57.inventory.read` | Optional `storeId` → `200 Page<StockLevel>` with stored on-hand quantities and `belowReorder` flags calculated from the current item thresholds. |
| `GET /assets` | `m57.inventory.read` | `200 Page<Asset>` with tags, names, categories, locations, custodians, purchase dates, costs, depreciation settings and status. |
| `GET /assets/:id` | `m57.inventory.read` | `200 Asset` for a single tenant-scoped asset. |
| `GET /stock-counts` | `m57.inventory.read` | Optional `storeId` → `200 Page<StockCount>` with store links, scheduled dates, workflow timestamps and status. |
| `GET /stock-count-lines` | `m57.inventory.read` | Optional `stockCountId` → `200 Page<StockCountLine>` with expected, counted and variance quantities, notes and timestamps. |
| `GET /asset-audits` | `m57.inventory.read` | `200 Page<AssetAudit>` with start dates, close dates and status. |
| `GET /asset-audit-lines` | `m57.inventory.read` | Optional `assetAuditId` → `200 Page<AssetAuditLine>` with asset links, audit results, moved locations, notes and check timestamps. |
| `GET /asset-depreciations` | `m57.inventory.manage` | Optional `assetId` → `200 Page<AssetDepreciation>` with `asOf` dates, purchase cost, residual value, accumulated depreciation and book value. |
| `GET /stock-reorder-suggestions` | `m57.inventory.manage` | Optional `storeId` → `200 Page<StockReorderSuggestion>` with AI-generated suggested quantities, plain-language reasons and human decision status. |

All records are tenant-scoped. On the real API, `m57.inventory.read` or `m57.inventory.manage` grants access to standard reads. Depreciation (`GET /asset-depreciations`) and AI reorder suggestions (`GET /stock-reorder-suggestions`) require `m57.inventory.manage` (MANAGE). Real depreciation uses whole months as of the asset's institution date or earlier disposal date, caps the calculation at the useful life, and rounds half up to the minor currency unit. Only straight-line assets appear. Asset and asset audit line responses expose the opaque `photoFileId` when present. Reorder suggestions always include `aiGenerated: true`.

Successful reads return `200`. A missing or invalid session returns `401`. A disabled module or missing permission returns `403`. An unknown or out-of-tenant filter ID (`storeId`, `stockItemId`, `assetId`, `stockCountId`, `assetAuditId`) or detail ID (`/assets/:id`) returns `404`.

Writes require the caller's own active staff profile on the tenant's date and an `Idempotency-Key` header. MANAGE means `m57.inventory.manage` and COUNT means `m57.stockcount.record`.

| Method and path | Permission | Request and response |
|---|---|---|
| `POST /stock-movements` | MANAGE | `StockMovementInput` → `201 StockMovement`. Transfers record both sides. Returns `409` for insufficient stock. |
| `POST /stock-counts` | MANAGE | `StockCountInput` (store and scheduled date) → `201 StockCount` with planned status. |
| `POST /stock-counts/:id/status` | MANAGE or COUNT to start or submit, MANAGE to approve or cancel | `StockCountStatusInput` → `200 StockCount`. Returns `409` for an invalid transition or self-approval. Approval applies stock corrections. |
| `POST /stock-count-lines` | MANAGE or COUNT | `StockCountLineInput` → `201 StockCountLine`. Returns `409` if the count is no longer counting or the item already has a line. A variance requires a note. |
| `POST /stock-reorder-suggestions/:id/decision` | MANAGE | `StockReorderDecisionInput` → `200 StockReorderSuggestion`. Returns `409` for an already decided suggestion. Records the human decision without raising a requisition. |
| `POST /assets/:id/status` | MANAGE | `AssetStatusInput` → `200 Asset`. Disposal requires a date on or after purchase. Returns `409` if already disposed. |

Writes return `403` for a missing grant, active staff profile or entitlement, `404` for an unknown or out-of-tenant path ID, and `422` for invalid input or body references. A missing `Idempotency-Key` returns `400`. Within 24 hours, an authorized retry with the same key and request returns the original response for that tenant, viewer and path. Reusing a key for a different request on the same path returns `409`. Approving or cancelling a count requires MANAGE on every retry.

Stock movements and count lines support L2 offline writes through the outbox. The outbox reuses the idempotency key on reconnect, and the body `clientId` also deduplicates the record. An existing record returned by client ID has status `200`. All other writes require a connection.

Stock movements and count approvals update stock levels atomically. Insufficient stock returns `409` and rolls back the transaction. Each applied write records one audit event with field names only.

State as of 2026-12-11.

## Procurement & vendors (M58)

Paths are relative to `/api/v1` and require an enabled M58 entitlement. Lists accept `page` and `pageSize` and use the standard page envelope.
All GET routes below run on the real backend (NEX-447, NEX-471). The POST routes are available in mock mode (NEX-435, NEX-462).

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /vendors` | READ or MANAGE | `200 Page<Vendor>` with vendor names, codes, optional contact and masked tax/bank last-4 fields, e-invoice provider keys and active/blocked status. |
| `GET /purchase-requisitions` | READ or MANAGE | `200 Page<PurchaseRequisition>` with requisition numbers, purposes, lines, workflow timestamps and status. Scoped to the viewer's own staff profile unless the viewer holds `m58.procurement.manage`. |
| `GET /purchase-requisitions/:id` | READ or MANAGE | `200 PurchaseRequisition` for a single tenant-scoped requisition; returns `404` for another staff member's requisition unless the viewer holds `m58.procurement.manage`. |
| `GET /vendor-quotes` | `m58.procurement.manage` | Optional `requisitionId` → `200 Page<VendorQuote>` with quote references, vendor links, validity dates, line prices/lead times, totals and receipt timestamps. |
| `GET /procurement-quote-comparisons` | `m58.procurement.manage` | Optional `requisitionId` → `200 Page<ProcurementQuoteComparison>` with AI-generated ranked quote IDs, recommended quote, plain-language reasons, human decision status and optional chosen quote. |
| `GET /purchase-orders` | `m58.procurement.manage` | `200 Page<PurchaseOrder>` with order numbers, requisition and vendor links, lines, totals, issuance timestamps, cancel reasons and status. |
| `GET /purchase-orders/:id` | `m58.procurement.manage` | `200 PurchaseOrder` for a single tenant-scoped purchase order. |
| `GET /goods-receipts` | `m58.procurement.manage` | Optional `purchaseOrderId` → `200 Page<GoodsReceipt>` with receipt timestamps, store links, line received/accepted quantities and rejection notes. |
| `GET /vendor-invoices` | `m58.procurement.manage` or `m58.invoice.match` | Optional `purchaseOrderId` → `200 Page<VendorInvoice>` with invoice numbers, vendor links, invoice and due dates, subtotal/tax/total amounts, status and approval or rejection details. |
| `GET /purchase-three-way-matches` | `m58.procurement.manage` or `m58.invoice.match` | Optional `purchaseOrderId` → `200 Page<PurchaseThreeWayMatch>` with the stored invoice-time result, amounts, per-line quantities and computation time. |
| `POST /purchase-requisitions` | `m58.requisition.create` or `m58.procurement.manage` | Purpose, currency and 1–50 lines → `201 PurchaseRequisition` in draft. |
| `POST /purchase-requisitions/:id/status` | `m58.requisition.create` or `m58.procurement.manage` | `submitted` by the requester on a draft, or `cancelled` by the requester or a manager on a draft or submitted row → `200 PurchaseRequisition`. |
| `POST /purchase-requisitions/:id/decision` | `m58.procurement.manage` | `approved` or `rejected` on another person's submitted request. Rejection requires a note → `200 PurchaseRequisition`. |
| `POST /vendor-quotes` | `m58.procurement.manage` | Approved requisition, active vendor, reference, validity date, and prices and optional lead times for each line → `201 VendorQuote` with the computed total. |
| `POST /procurement-quote-comparisons/:id/decision` | `m58.procurement.manage` | Accept, reject or override a pending comparison. An override requires a ranked alternative quote → `200 ProcurementQuoteComparison`. |
| `POST /purchase-orders` | `m58.procurement.manage` | Approved requisition and an unexpired quote from an active vendor. Requires the quote chosen in any accepted or overridden comparison. Pending comparisons and existing non-cancelled orders block creation → `201 PurchaseOrder` in draft. |
| `POST /purchase-orders/:id/status` | `m58.procurement.manage` | Issue a draft or cancel a draft or issued order with no receipts. Cancellation requires a reason → `200 PurchaseOrder`. |
| `POST /goods-receipts` | `m58.procurement.manage` | Issued or partially received order, active store, UTC receipt time and line quantities. Rejected quantities require a note. Accepted stock quantities create inventory receipt movements, and the order becomes partially or fully received → `201 GoodsReceipt`. |
| `POST /vendor-invoices` | `m58.procurement.manage` or `m58.invoice.match` | Issued, partially received or received order, vendor invoice number, dates, tax and quantity and price for every line. Computes the totals and three-way match → `201 VendorInvoice`. The Campus recording form is available to managers. |
| `POST /vendor-invoices/:id/decision` | `m58.procurement.manage` or `m58.invoice.match` | Approve a matched invoice whose three-way result is `match`, or reject a received, matched or mismatched invoice with a note → `200 VendorInvoice`. |

All records are tenant-scoped. Vendor and requisition reads accept `m58.procurement.read` (READ) or `m58.procurement.manage` (MANAGE). Without MANAGE, readers see requisitions linked to their own staff profiles and receive an empty page if they have no staff profile. Quotes, AI quote comparisons, purchase orders and goods receipts require MANAGE. Vendor invoices and three-way matches accept MANAGE or `m58.invoice.match`. Lists are ordered by ID, with match snapshots ordered by `vendorInvoiceId`. Nested lines are ordered by `lineNo`. Quotes and invoices can expose an opaque `fileId`, and receipts can expose an opaque `deliveryNoteFileId`.

Successful reads return `200`. A missing or invalid session returns `401`. A disabled module or missing permission returns `403`. An unknown, out-of-tenant, or non-owned (without MANAGE) filter ID (`requisitionId`, `purchaseOrderId`) or detail ID (`/purchase-requisitions/:id`, `/purchase-orders/:id`) returns `404`.

Writes require an active staff profile. Each POST requires an `Idempotency-Key` (missing key → `400`). For the same tenant, viewer, path and key, an authorized retry replays the stored result without applying the change twice. Writes return `403` for a disabled module, missing grant or forbidden actor, `404` for unavailable path records, `409` for workflow conflicts and `422` for invalid fields or body references.

State as of 2026-12-11.

## Facilities & bookings (M59) — mock (NEX-410, NEX-437)

Paths are relative to `/api/v1` and require the M59 entitlement. Lists accept `page` and `pageSize` and use the standard page envelope.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /facility-bookings` | BOOKING_READ | `200 Page<FacilityBooking>` with room, purpose, times, attendee count, status and rejection note. |
| `GET /maintenance-tickets` | TICKET_READ | `200 Page<MaintenanceTicket>` with tenant-scoped maintenance tickets. |
| `GET /maintenance-tickets/:id` | TICKET_READ | `200 MaintenanceTicket` with the selected ticket, including its description and opaque photo file IDs. |
| `GET /maintenance-plans` | MANAGE | `200 Page<MaintenancePlan>` with room or asset, frequency, due date, last completion and active status. |
| `GET /maintenance-ai-triages` | MANAGE | Optional `ticketId` filters the `200 Page<MaintenanceAiTriage>` to one ticket. The result includes AI-suggested category and priority, reasons and the human decision status. |
| `POST /facility-bookings` | BOOK | `FacilityBookingInput` (room, purpose, start, end, optional attendees). `201 FacilityBooking` with status `requested`, booked by the caller. `409` on a clash with a confirmed booking or the room's timetable; `422` for a past start or attendees over capacity. |
| `POST /facility-bookings/:id/decision` | MANAGE | `FacilityBookingDecisionInput` (`confirmed` or `rejected` with a rejection note). `200 FacilityBooking`. Only `requested` bookings; confirming re-checks clashes (`409`). |
| `POST /facility-bookings/:id/cancel` | Booker or MANAGE | Empty body. `200 FacilityBooking` with status `cancelled` for a requested or confirmed booking that has not ended; else `409`. Another person's booking returns `404` without MANAGE. |
| `POST /maintenance-tickets` | REPORT | `MaintenanceTicketInput` with `clientId`, a room, asset or place, category, priority, description and report time. `201 MaintenanceTicket` with status `open`; the same `clientId` again returns `200` with the stored ticket (offline replay). |
| `POST /maintenance-tickets/:id/status` | MANAGE | `MaintenanceTicketStatusInput`: `assigned` (active staff assignee), `in_progress`, `on_hold`, `resolved` (resolution note) or `closed`, only along the allowed moves; else `409`. `200 MaintenanceTicket`. |
| `POST /maintenance-ai-triages/:id/decision` | MANAGE | `MaintenanceTriageDecisionInput`: `accepted`, `edited` (final category and priority) or `rejected`. `200 MaintenanceAiTriage`. Only `pending` triages of open tickets; it changes only the ticket's category and priority and never assigns or closes it. |

BOOK accepts `m59.booking.create` or `m59.facility.manage`. REPORT accepts `m59.ticket.create` or `m59.facility.manage`. BOOKING_READ requires `m59.booking.read`. TICKET_READ accepts `m59.ticket.create` or `m59.facility.manage`. MANAGE requires `m59.facility.manage`. All records are tenant-scoped. Without MANAGE, booking and ticket reads return only records belonging to the caller.

Successful reads return `200`. A missing or invalid session returns `401`. A disabled module or missing permission returns `403`. An unknown or out-of-tenant ticket ID in a detail path or triage filter returns `404`. Ticket details for another person also return `404` without MANAGE. Every POST takes an `Idempotency-Key`; the same key again replays the first result. Write errors carry fixed messages and never echo a purpose, description or note. Manager actions need the caller's own active staff profile (`403` otherwise).

## Labs, workshops & equipment (M89) — mock (NEX-410, NEX-426)

Paths are relative to `/api/v1` and require the M89 entitlement. List endpoints accept `page` and `pageSize` and return the standard page envelope. All records are tenant-scoped.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /lab-safety-log-entries` | READ | `200 Page<LabSafetyLogEntry>` with activity type, room, time and any quantity and unit. |
| `GET /lab-risk-checks` | READ | Optional `roomId`. Returns `200 Page<LabRiskCheck>` with room, outcome and individual check results. |
| `GET /equipment-calibrations` | READ | Optional `assetId`. Returns `200 Page<EquipmentCalibration>` with asset, type, result and validity date. |
| `GET /practical-competencies` | READ | `200 Page<PracticalCompetency>` with competency definitions and requirements. |
| `GET /practical-log-entries` | SIGNOFF | Optional `learnerId`. Returns `200 Page<PracticalLogEntry>` with entries and their status. |
| `GET /practical-progress` | SIGNOFF | Optional `learnerId`. Returns `200 Page<PracticalProgress>` with signed-off counts, hours and completion. |
| `POST /practical-log-entries` | SIGNOFF | Accepts `PracticalLogEntryInput` with client, competency and learner IDs, UTC start/end times, optional asset and note, and opaque evidence file IDs. Returns `201 PracticalLogEntry` for a new submission or `200` for an existing accessible client ID. |
| `POST /practical-log-entries/:id/sign-off` | SIGNOFF | No body. Sets a submitted entry to signed off and recomputes progress. Returns `200 PracticalLogEntry` for a successful sign-off or an already signed-off entry. |
| `POST /practical-log-entries/:id/reject` | SIGNOFF | Requires a `note` of 1–500 characters. Returns `200 PracticalLogEntry` with the rejected status and note. The campus screen requires a connection. |

READ requires `m89.lab.read`. SIGNOFF accepts `m89.signoff.record` or `m89.lab.manage`. Writes also require an active staff profile. The recorder becomes the supervisor. Only that supervisor or a holder of `m89.lab.manage` can sign off or reject the entry. All writes require an `Idempotency-Key` header. Repeating a key for the same viewer and path replays the prior successful response. Record and sign-off requests can be sent by the outbox.

A missing or invalid session returns `401`. A disabled module, missing permission or missing active staff profile on a write returns `403`. Unknown or out-of-tenant filter IDs and missing or inaccessible decision entries return `404`. A conflicting decision or a client ID belonging to another supervisor returns `409`. Invalid request data, including unavailable record references, invalid times, a missing idempotency key or a missing rejection note, returns `422`.

## Service desk & grievances (M63) — mock (NEX-411, NEX-427)

Paths are relative to `/api/v1` and require the M63 entitlement. List endpoints accept `page` and `pageSize` and return the standard page envelope. All records are tenant-scoped.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /service-catalogue-items` | READ | `200 Page<ServiceCatalogueItem>`. The raise form offers active services for the viewer’s audience. |
| `GET /service-requests` | READ | `200 Page<ServiceRequest>` in the viewer’s scope. |
| `GET /service-requests/:id` | READ | `200 ServiceRequest` for a visible request. |
| `GET /service-request-events` | READ | Optional `serviceRequestId`. Returns `200 Page<ServiceRequestEvent>`. Internal events are visible to managers only. |
| `GET /service-desk-ai-suggestions` | MANAGE | Optional `serviceRequestId`. Returns `200 Page<ServiceDeskAiSuggestion>` for visible non-grievances. |
| `POST /service-requests` | CREATE or MANAGE | `ServiceRequestInput` includes a client UUID, kind, subject and body. A catalogue item is required for a request. Returns `201 ServiceRequest` or `200` for an existing client UUID owned by the viewer. Requests and complaints can replay from the outbox. Grievances require a connection. |
| `POST /service-requests/:id/comments` | CREATE or MANAGE | `ServiceCommentInput` contains text and visibility. Only managers can choose internal visibility. Returns `201 ServiceRequestEvent`. |
| `POST /service-requests/:id/assign` | MANAGE | `ServiceAssignInput` identifies an active staff profile. Assignment to a named person is invalid. Returns `200 ServiceRequest`. |
| `POST /service-requests/:id/status` | CREATE or MANAGE | `ServiceStatusInput` contains a target status and optional note. Requesters can only withdraw an open or waiting request. Returns `200 ServiceRequest`. |
| `POST /service-desk-ai-suggestions/:id/decision` | MANAGE | `ServiceAiDecisionInput` records acceptance, an edit with text, or rejection of a pending suggestion after confirmation. Also requires an active staff profile. Returns `200 ServiceDeskAiSuggestion`. The mock updates stored draft text for answer drafts. |

READ, CREATE and MANAGE refer to `m63.ticket.read`, `m63.ticket.create` and `m63.ticket.manage`. Without MANAGE, scope is the viewer’s own non-anonymous requests. Anonymous grievances store no requester person ID and are visible to managers only. A grievance naming the viewer is hidden regardless of permissions. All writes need an `Idempotency-Key` header. A successful response is replayed for the same tenant, viewer, path and key.

A missing or invalid session returns `401`. A disabled module, missing permission, or no active staff profile when deciding a suggestion returns `403`. An unknown or inaccessible request, suggestion or filter ID returns `404`. A disallowed status transition, assignment or comment on a closed or withdrawn request, or repeat decision on a decided suggestion returns `409`. Invalid inputs, including a missing idempotency key, invalid assignment or invalid comment visibility, return `422`.

## Scholarships & aid (M87) — mock (NEX-370, NEX-428)

Paths are relative to `/api/v1`. All endpoints are tenant-scoped and require the M87 entitlement. List endpoints accept `page` and `pageSize` and return the standard page envelope.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /aid-sponsors` | READ | `200 Page<AidSponsor>`. |
| `GET /aid-programmes` | READ or APPLY | `200 Page<AidProgramme>`. Active programmes are open from `opensOn` through `closesOn` in the tenant’s time zone. |
| `GET /aid-applications` | READ or APPLY | `200 Page<AidApplication>` in the viewer’s scope. |
| `GET /aid-applications/:id` | READ or APPLY | `200 AidApplication` for an application in scope. |
| `GET /aid-means-tests` | MANAGE | Optional `applicationId`. Returns `200 Page<AidMeansTest>`. |
| `GET /aid-eligibility-matches` | MANAGE | Optional `applicationId`. Returns `200 Page<AidEligibilityMatch>`. |
| `GET /aid-awards` | MANAGE | Optional `programmeId`. Returns `200 Page<AidAward>`. |
| `GET /aid-renewal-checks` | MANAGE | Optional `awardId`. Returns `200 Page<AidRenewalCheck>`. |
| `GET /aid-disbursements` | MANAGE | Optional `awardId`. Returns `200 Page<AidDisbursement>`. |
| `GET /aid-sponsor-reports` | MANAGE | Optional `sponsorId`. Returns `200 Page<AidSponsorReport>` with counts and totals. |
| `POST /aid-applications` | APPLY | `AidApplicationInput` includes a client UUID, open programme, own learner, academic year, optional statement and document file IDs. Returns `201 AidApplication` in draft, or `200` for an existing application created by this viewer with the same client UUID. |
| `POST /aid-applications/:id/submit` | APPLY | Empty body. Submits an own-scope draft and returns `200 AidApplication`. |
| `POST /aid-applications/:id/withdraw` | APPLY | Empty body. Withdraws an own-scope draft, submitted or under-review application and returns `200 AidApplication`. |
| `POST /aid-applications/:id/review` | MANAGE | Empty body. Moves a submitted application to review and returns `200 AidApplication`. |
| `POST /aid-applications/:id/decision` | MANAGE | `AidApplicationDecisionInput` approves or rejects an application under review. Rejection requires a note. Returns `200 AidApplication`. |
| `POST /aid-eligibility-matches/:id/decision` | MANAGE | `AidMatchDecisionInput` records acceptance or rejection of a pending match. Returns `200 AidEligibilityMatch`. |

READ, APPLY and MANAGE refer to `m87.aid.read`, `m87.application.submit` and `m87.aid.manage`. For application reads, MANAGE can see applications across the tenant. Other viewers can see applications for themselves as learners or for learners linked to them as guardians. Apply, submit and withdraw always use own-learner scope. Application and match decisions require an active staff profile.

All writes require a connection and an `Idempotency-Key` header. A successful response is replayed for the same tenant, viewer, path and key. A missing or invalid session returns `401`. A disabled module, missing permission or missing active staff profile for a decision returns `403`. An unknown or out-of-scope record or filter returns `404`. A duplicate active application, invalid transition or repeat decision on a decided match returns `409`. Invalid inputs, including a missing idempotency key, an ineligible learner, a closed programme or an omitted rejection note, return `422`.

## Archive & statutory returns (M88) — mock (NEX-412, NEX-429)

Paths are relative to `/api/v1`. All endpoints require the M88 entitlement. Return packs are global and records, runs, issues and versions are tenant-scoped. List endpoints accept `page` and `pageSize` and return the standard page envelope.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /statutory-return-packs` | RETURN MANAGE | `200 Page<StatutoryReturnPack>` with effective dates and eligible institution types. |
| `GET /statutory-return-runs` | RETURN MANAGE | Optional `packId`. Returns `200 Page<StatutoryReturnRun>`. |
| `GET /statutory-return-runs/:id` | RETURN MANAGE | `200 StatutoryReturnRun`. |
| `GET /statutory-return-issues` | RETURN MANAGE | Optional `runId`. Returns `200 Page<StatutoryReturnIssue>`. |
| `GET /archive-records` | ARCHIVE READ or ARCHIVE MANAGE | `200 Page<ArchiveRecord>`. |
| `GET /archive-records/:id` | ARCHIVE READ or ARCHIVE MANAGE | `200 ArchiveRecord`. |
| `GET /archive-record-versions` | ARCHIVE READ or ARCHIVE MANAGE | Optional `recordId`. Returns `200 Page<ArchiveRecordVersion>` with opaque file IDs. |
| `POST /statutory-return-runs` | RETURN MANAGE | `StatutoryReturnRunInput` includes a client UUID, pack, institution and 1–40 character period. Returns `201 StatutoryReturnRun` in draft or `200` for a successful start already recorded with this viewer’s client UUID. |
| `POST /statutory-return-runs/:id/validate` | RETURN MANAGE | Empty body. Checks unresolved issues on a draft or run that needs fixes. Returns `200 StatutoryReturnRun` with counts and status `needs_fixes` or `ready`. |
| `POST /statutory-return-runs/:id/submit` | RETURN MANAGE | `StatutoryReturnSubmitInput` records that a person submitted a ready run, with a nullable 1–100 character authority reference. Returns `200 StatutoryReturnRun`. No outbound submission is made. |
| `POST /statutory-return-runs/:id/outcome` | RETURN MANAGE | `StatutoryReturnOutcomeInput` records acceptance or rejection of a submitted run. Rejection requires a 1–1000 character note. Returns `200 StatutoryReturnRun`. |
| `POST /archive-records/:id/legal-hold` | ARCHIVE MANAGE | `ArchiveLegalHoldInput` sets or lifts a hold. Setting a hold requires a 1–300 character note. Lifting a hold takes a null note. Returns `200 ArchiveRecord`. |

ARCHIVE READ, ARCHIVE MANAGE and RETURN MANAGE refer to `m88.archive.read`, `m88.archive.manage` and `m88.return.manage`. Starting a run and recording submission also require an active staff profile. A start uses a pack effective on the tenant’s current date and a tenant institution of an eligible type.

Writes are online only and require an `Idempotency-Key`. A successful response is replayed for the same tenant, viewer, path and key. A missing or invalid session returns `401`. A disabled module, missing permission or required active staff profile returns `403`. Unknown or out-of-scope records or filters return `404`. A duplicate non-rejected run for the same pack, institution and period, an invalid status transition, a repeated hold state or a hold change on a crypto-shredded record returns `409`. Invalid input, including a missing idempotency key, an ineligible institution, an ineffective pack or a missing required note, returns `422`.

## Governance & policies (M90) — mock (NEX-413, NEX-430)

Paths are relative to `/api/v1`. All endpoints require the M90 entitlement and are tenant-scoped. List endpoints accept `page` and `pageSize` and return the standard page envelope. File IDs are opaque.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /governance-bodies` | GOVERNANCE READ or MANAGE | `200 Page<GovernanceBody>`. |
| `GET /governance-meetings` | GOVERNANCE READ or MANAGE | Optional `bodyId`. Returns `200 Page<GovernanceMeeting>`. |
| `GET /governance-meetings/:id` | GOVERNANCE READ or MANAGE | `200 GovernanceMeeting` with its ordered agenda. |
| `GET /governance-resolutions` | GOVERNANCE READ or MANAGE | Optional `meetingId`. Returns `200 Page<GovernanceResolution>`. |
| `GET /governance-minutes` | GOVERNANCE READ or MANAGE | Optional `meetingId`. Returns `200 Page<GovernanceMinutes>`. Readers see approved minutes, and managers also see drafts. |
| `GET /governance-minutes/:id` | GOVERNANCE READ or MANAGE | `200 GovernanceMinutes` with the same visibility rules. |
| `GET /governance-minutes-ai-summaries` | GOVERNANCE MANAGE | Optional `minutesId`. Returns `200 Page<GovernanceMinutesAiSummary>`. |
| `GET /policies` | POLICY READ or MANAGE | `200 Page<Policy>`. Readers see active policies. Managers can also retrieve inactive policies. |
| `GET /policies/:id` | POLICY READ or MANAGE | `200 Policy` with the same visibility rules. |
| `GET /policy-versions` | POLICY READ or MANAGE | Optional `policyId`. Returns `200 Page<PolicyVersion>`. Only managers see drafts. |
| `GET /policy-acknowledgements` | POLICY READ, ACKNOWLEDGE or MANAGE | Optional `policyVersionId`. Returns `200 Page<PolicyAcknowledgement>` for visible versions. Viewers see their own rows. Managers can read all rows. |
| `POST /governance-meetings` | GOVERNANCE MANAGE | `GovernanceMeetingInput` includes a client UUID, a tenant body, times and ordered agenda. Returns `201 GovernanceMeeting` or `200` for a previously recorded client UUID. |
| `POST /governance-meetings/:id/hold` | GOVERNANCE MANAGE | Empty body. Marks a scheduled meeting whose start has arrived as held. Returns `200 GovernanceMeeting`. |
| `POST /governance-meetings/:id/cancel` | GOVERNANCE MANAGE | `GovernanceMeetingCancelInput` includes a 1–300 character reason. Returns `200 GovernanceMeeting`. |
| `POST /governance-resolutions` | GOVERNANCE MANAGE | `GovernanceResolutionInput` includes a client UUID, held meeting, agenda order, unique number, text, votes and outcome. Returns `201 GovernanceResolution` or `200` for a previously recorded client UUID. |
| `POST /governance-minutes/:id/approve` | GOVERNANCE MANAGE | Empty body. Approves draft minutes. Returns `200 GovernanceMinutes`. |
| `POST /governance-minutes-ai-summaries/:id/decision` | GOVERNANCE MANAGE | `GovernanceAiSummaryDecisionInput` accepts, edits or rejects a pending summary. Editing requires 1–2,000 characters. Returns `200 GovernanceMinutesAiSummary`. |
| `POST /policy-versions/:id/approve` | POLICY MANAGE | `PolicyVersionApproveInput` requires the effective date and accepts an optional later review date and approving body. Approves the draft and supersedes the current approved version. Returns `200 PolicyVersion`. |
| `POST /policy-acknowledgements` | POLICY ACKNOWLEDGE | `PolicyAcknowledgementInput` includes a client UUID and version ID. The service determines the viewer's subject from the policy audience and their active profile. Returns `201 PolicyAcknowledgement` or `200` if already recorded with this client UUID. |

GOVERNANCE READ and MANAGE refer to `m90.governance.read` and `m90.governance.manage`. POLICY READ, ACKNOWLEDGE and MANAGE refer to `m90.policy.read`, `m90.policy.acknowledge` and `m90.policy.manage`. Recording resolutions, approving minutes or policy versions, and deciding on AI summaries require an active staff profile. Policy acknowledgements apply to active policies with an approved version that requires acknowledgement for the viewer's audience.

POSTs require `Idempotency-Key`. Successful responses replay for the same tenant, viewer, path and key. Governance and policy management writes require a connection. Acknowledgements can queue offline. An invalid session returns `401`. Missing entitlement, permission or a qualifying profile returns `403`. Unknown, hidden or out-of-tenant records and filters return `404`. An invalid state transition, duplicate resolution number, duplicate acknowledgement with another client UUID, or scheduling for a body of an inactive institution returns `409`. Invalid input, including a missing idempotency key, an invalid agenda position or invalid dates or votes, returns `422`.

## Research & grants (M71) — mock (NEX-414, NEX-431)

| Method and path | Permission | Request and response |
| --- | --- | --- |
| `GET /research-projects` | RESEARCH READ or MANAGE | Returns `200 Page<ResearchProject>`. Readers see active and completed projects. Managers can also see proposed and withdrawn projects. |
| `GET /research-projects/:id` | RESEARCH READ or MANAGE | Returns `200 ResearchProject` with the same visibility rules. |
| `GET /research-grants` | RESEARCH READ or MANAGE | Optional `projectId`. Returns `200 Page<ResearchGrant>` for visible projects. Only managers see drafting grants. |
| `GET /research-budget-lines` | RESEARCH MANAGE | Optional `grantId`. Returns `200 Page<ResearchBudgetLine>` for tenant grants. |
| `GET /research-publications` | RESEARCH READ or MANAGE | Optional `projectId`. Returns `200 Page<ResearchPublication>`. Readers see accepted and published records for visible projects or without a project. |
| `GET /research-ethics-approvals` | RESEARCH MANAGE or ETHICS DECIDE | Optional `projectId`. Returns `200 Page<ResearchEthicsApproval>` for tenant projects. |
| `POST /research-projects` | RESEARCH MANAGE | `ResearchProjectInput` includes a client UUID, unique code, dates and team with one principal investigator. Returns `201 ResearchProject`, or `200` for a recorded client UUID. |
| `POST /research-projects/:id/status` | RESEARCH MANAGE | `ResearchProjectStatusInput` moves a proposed project to active or withdrawn, or an active one to completed or withdrawn. Completion requires an end date. Returns `200 ResearchProject`. |
| `POST /research-grants` | RESEARCH MANAGE | `ResearchGrantInput` includes a client UUID, proposed or active project, sponsor, currency and requested minor units. Returns `201 ResearchGrant`, or `200` for a recorded client UUID. |
| `POST /research-grants/:id/submit` | RESEARCH MANAGE | `ResearchGrantSubmitInput` takes an optional sponsor reference. Records an outside submission for a drafting grant. Returns `200 ResearchGrant`. |
| `POST /research-grants/:id/outcome` | RESEARCH MANAGE | `ResearchGrantOutcomeInput` records award details or a decline once. An award cannot exceed the requested amount. Returns `200 ResearchGrant`. |
| `POST /research-ethics-approvals/:id/submit` | RESEARCH MANAGE | Empty body. Records submission for a draft. Returns `200 ResearchEthicsApproval`. |
| `POST /research-ethics-approvals/:id/decision` | ETHICS DECIDE | `ResearchEthicsDecisionInput` records one decision on a submitted application. Approval requires validity dates. Conditional approval also requires conditions. Returns `200 ResearchEthicsApproval`. |

RESEARCH READ, RESEARCH MANAGE and ETHICS DECIDE refer to `m71.research.read`, `m71.research.manage` and `m71.ethics.decide`. A decision maker needs an active staff profile and cannot decide an ethics application for their own project. Writes require a connection. The app records submissions without contacting the sponsor or ethics committee.

Every POST needs an `Idempotency-Key`. A successful response replays for the same tenant, viewer, path and key. A missing key returns `400`. An invalid session returns `401`. Missing entitlement or permission and conflicts of interest return `403`. Unknown or inaccessible records return `404`. Wrong state or a duplicate project code returns `409`. Invalid fields return `422` with fixed messages.

## Accreditation & inspection (M72) — mock (NEX-414, NEX-432)

Paths are relative to `/api/v1`. All endpoints require the M72 entitlement. READ and MANAGE are `m72.accreditation.read` and `m72.accreditation.manage`. Frameworks can be shared or tenant-owned. Evidence and reports are tenant-scoped. Lists accept `page` and `pageSize` and return the standard page envelope. File IDs are opaque.

| Method and path | Permission | Request and response |
|---|---|---|
| `GET /accreditation-frameworks` | READ or MANAGE | `200 Page<AccreditationFramework>`. The mock API restricts draft frameworks to managers. The reader screen lists active frameworks. |
| `GET /accreditation-criteria` | READ or MANAGE | Optional `frameworkId`. Returns `200 Page<AccreditationCriterion>` from visible frameworks. |
| `GET /accreditation-evidence-links` | READ or MANAGE | Optional `criterionId`. Returns `200 Page<AccreditationEvidenceLink>`. Readers see accepted links. Managers also see proposed and rejected links. |
| `GET /accreditation-self-study-reports` | READ or MANAGE | Optional `frameworkId`. Returns `200 Page<AccreditationSelfStudyReport>`. Readers see approved and submitted reports. Managers also see drafting and in-review reports. |
| `POST /accreditation-evidence-links` | MANAGE | `AccreditationEvidenceLinkInput` includes a client UUID, eligible institution, criterion, tenant source record and 1–500 character summary. Returns `201 AccreditationEvidenceLink` in proposed status, or `200` for a previously recorded client UUID. |
| `POST /accreditation-evidence-links/:id/review` | MANAGE | `AccreditationEvidenceReviewInput` records acceptance or rejection of a proposed link. Returns `200 AccreditationEvidenceLink`. |
| `POST /accreditation-self-study-reports/:id/sections` | MANAGE | `AccreditationSectionInput` adds or replaces 1–20,000 characters of plain text for a criterion of a drafting report. Saves the section as human-authored and clears any previous review. Returns `200 AccreditationSelfStudyReport`. |
| `POST /accreditation-self-study-reports/:id/sections/review` | MANAGE | `AccreditationSectionReviewInput` records the human reviewer for a section of a drafting or in-review report. Returns `200 AccreditationSelfStudyReport`. |
| `POST /accreditation-self-study-reports/:id/status` | MANAGE | `AccreditationSelfStudyStatusInput` sends a draft to review, returns it to drafting, or approves it after each AI-drafted section has a human review. Returns `200 AccreditationSelfStudyReport`. |

Writes require a connection and an `Idempotency-Key`. A successful response replays with its original status for the same tenant, viewer, path and key. Evidence decisions, section review and approval require an active staff profile. The app records approval for the institution. External submission has no write endpoint.

A missing idempotency key returns `400`. An invalid session returns `401`. Missing entitlement, permission or required staff profile returns `403`. An unknown or inaccessible record or filter returns `404`. An inactive framework, an incompatible institution type, an already decided link, an invalid report transition or unreviewed AI drafts at approval returns `409`. Invalid input, including an unknown criterion on a report section update or a report's section limit, returns `422`.
