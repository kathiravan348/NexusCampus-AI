# Database

> State as of: 2026-12-11 (Stage 5 access, M47 staff records and recruitment, M49 attendance and leave, M48 payroll and outputs, M50 appraisal (NEX-444), M51 cover (NEX-445), M57 inventory (NEX-446, NEX-469), M58 procurement reads (NEX-447, NEX-471), NEX-439, NEX-440, NEX-441, NEX-442, NEX-443) · Migrations: product `0083_procurement_orders`, Nexus Control
> `c0021_payment_links`

PostgreSQL 16 with pgvector (D47). Migrations are hand-written Alembic files in `backend/migrations/versions/`;
`backend/tests/db/test_migrations.py` proves the SQLAlchemy models equal the migrated schema.

## Roles and tenant isolation
- **Owner** (`NEXUS_MIGRATE_DATABASE_URL`): runs migrations and the demo seed only.
- **`nexus_app`** (`NEXUS_DATABASE_URL`): the API's role — `LOGIN`, no superuser, **no `BYPASSRLS`**. Created by
  `0001_tenancy`; its password comes from `NEXUS_APP_DB_PASSWORD`. It may read and write tenant tables but cannot
  create or delete tenants: a SaaS cell's install agent creates them with the owner role on a signed command from
  Nexus Control (`tenant.provision`, NEX-127).
- **Row-Level Security** is enabled and **forced** on every table below. Policy `tenant_isolation`:
  `tenant_id = current_setting('app.tenant_id', true)` (on `tenants`: `id = …`) for reads and writes. Without a
  tenant context no rows match.
- The tenant context is set per transaction with `set_config('app.tenant_id', <id>, true)` (= `SET LOCAL`) by
  `nexus.core.tenancy.tenant_transaction`, from the signed session — never from a request header.
- **Region pinning (G-5, D45):** a cell serves only tenants whose `tenants.region` equals `NEXUS_REGION`; others get
  `503 internal` (logged, region not revealed).

## Tables (M01 — `0001_tenancy`)

| Table | Key columns | Rules |
|---|---|---|
| `tenants` | `id`, `name`, `type`, `region` | One per customer (a standalone institution or a group); region fixed |
| `groups` | `id`, `tenant_id`, `name`, `region` | Unique (`id`, `tenant_id`) for composite foreign keys |
| `institutions` | `id`, `tenant_id`, `group_id`, `name`, `type`, `region`, `status`, `default_locale`, `supported_locales[]`, `time_zone`, `currency`, `country`, `weekend_days[]` | Group must be in the same tenant (FK `group_id, tenant_id`); default locale ∈ supported; ≥ 1 supported locale; weekend days 0–6; `updated_at ≥ created_at` |
| `campuses` | `id`, `tenant_id`, `institution_id`, `code`, `name`, `time_zone` (null = institution's), `address` (JSONB, organisation address) | Institution in the same tenant; `code` `^[A-Z0-9-]{1,16}$`, unique per institution |
| `academic_calendars` | `id`, `tenant_id`, `institution_id`, `academic_year`, `starts_on`, `ends_on`, `display_calendar`, `periods` (JSONB), `holidays` (JSONB) | Institution in the same tenant; `ends_on ≥ starts_on`; period overlap and holiday range are checked by the API (NEX-047) |

All tables carry `created_at` / `updated_at` (UTC, `timestamptz`). Ids are text: demo rows keep the mock ids
(`ten-ls`, `ins-rv`, …); new rows use `<prefix>_<ULID>` (`nexus.core.ids.new_id`).

## Audit and events (core — `0002_audit_outbox`)

| Table | Key columns | Rules |
|---|---|---|
| `audit_events` | `id`, `tenant_id`, `seq`, `occurred_at`, `actor_kind`, `actor_id`, `grant_id`, `action`, `module_id`, `target_type`, `target_id`, `device_id`, `changes` (JSONB: `[{field, sensitive}]` — names only, never values), `prev_hash`, `hash` | **Append-only:** `nexus_app` has SELECT + INSERT only; a trigger refuses UPDATE and TRUNCATE for every role, and DELETE unless the owner set `nexus.audit_maintenance = on` (dev seed reset only). Gapless `seq` per tenant; `grant_id` iff `provider_grant`; `actor_id` null iff `system`; `action` starts with its module |
| `audit_chain_heads` | `tenant_id`, `last_seq`, `last_hash` | Locked `FOR UPDATE` by every writer, so concurrent writes never fork the chain |
| `audit_checkpoints` (`0016_audit_checkpoints`, NEX-065) | `id`, `tenant_id`, `day`, `head_seq`, `head_hash`, `signature` (`vault:v<N>:…`), `key_name`, `signed_at` | One per tenant per UTC day (UNIQUE); `nexus_app` SELECT + INSERT only. `nexus_audit_tenants()` (SECURITY DEFINER) gives the job tenant ids only. Ed25519 signature over the chain head, key in Vault |
| `domain_events_outbox` | `event_id`, `tenant_id`, `module_id`, `event_type`, `occurred_at`, `actor_id`, `correlation_id`, `schema_version`, `payload` (JSONB), `published_at`, `attempts` | Envelope of `event.ts`; written in the same transaction as the change; published by workers (NEX-056) |

**Hash chain:** `hash = sha256_hex(id|occurredAt|action|prevHash)` with `occurredAt` as `2026-05-04T06:00:00Z` (milliseconds
only when not zero) and `prevHash` empty for the first row — the same input as the mocks, so seeded demo chains verify.
It covers ids and metadata only, never personal values. Write with `nexus.core.audit.record_audit` and
`nexus.core.events.emit_event` inside the tenant transaction; check with `nexus.core.hashchain.verify_chain`.

## Identity (M02 — `0003_identity`, D25, D44)

| Table | Key columns | Rules |
|---|---|---|
| `people` | `id`, `tenant_id`, `legal_name`, `preferred_name`, `date_of_birth`, `is_minor`, `email`, `phone`, `preferred_locale`, `retention_state` | One human per tenant; phone E.164; retention `active` / `archived` / `crypto_shredded` |
| `users` | `id`, `tenant_id`, `person_id`, `email`, `status`, `mfa_enabled`, `passkey_count`, `sso_only`, `last_sign_in_at`, `idp_subject` | Person in the same tenant; email unique per tenant (case-insensitive); `idp_subject` = Keycloak `sub`, pinned at first sign-in, unique per tenant. **No passwords** (Keycloak holds credentials) |
| `role_profiles` | `id`, `tenant_id`, `person_id`, `institution_id`, `campus_id`, `kind`, `academic_year_id`, `effective_from`, `effective_to`, `status` | Membership of an institution (staff / guardian / learner / alumni / external); `effective_to ≥ effective_from` |
| `guardian_links` (`0005`) | `tenant_id`, `guardian_person_id`, `learner_person_id` | Both people in the same tenant; a guardian sees their learners unmasked and as family (G-6) |
| `sso_providers` (`0006`) | `id`, `tenant_id`, `institution_id`, `protocol`, `name`, `issuer_url`, `client_id`, `domains[]`, `scim_enabled`, `enabled` | `https://` issuer only; ≥ 1 domain; never a secret |
| `scim_tokens` (`0006`) | `id`, `tenant_id`, `token_hash`, `created_at`, `revoked_at` | Only `sha256(secret)` stored; token `<tenant>.<id>.<secret>` |
| `sessions` | `id`, `tenant_id`, `user_id`, `device_id`, `device_label`, `auth_method`, `mfa_verified`, `ip_address`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`, `token_hash` | Only `sha256(token)` is stored; demo sessions have none (never usable). The app may insert and revoke, never delete |

## Permissions and module switches (`0004_rbac_entitlements`, V-1)

| Table | Key columns | Rules |
|---|---|---|
| `permissions` | `code`, `module_id`, `sensitive`, `description_key` | Global catalogue (no tenant); `code` = `<module>.<resource>.<action>`, in its module. App: read only. Equals `nexus.core.permissions.CATALOGUE` and the mocks (parity test) |
| `roles` | `id`, `tenant_id`, `name`, `system`, `allowed_scope_kinds[]` | **System roles are read-only** for `nexus_app` (trigger), custom roles editable (NEX-048) |
| `role_permissions` | `role_id`, `permission_code`, `tenant_id` | Role in the same tenant; permission must exist in the catalogue |
| `role_assignments` | `id`, `tenant_id`, `user_id`, `role_id`, `scope_kind`, `scope_target_id`, `academic_year_id`, `effective_from`, `effective_to`, `granted_by` | Scope group / institution / campus / department / class / own (`target` null iff `own`); only assignments in force today grant anything (D25) |
| `entitlements` | `tenant_id`, `module_id`, `enabled`, `source`, `expires_at` | Module switch: off, expired or missing = `403 module_disabled`; core modules always on; trials need `expires_at`. App: read + switch (NEX-055) |

Every endpoint is guarded by `nexus.core.permissions.require(permission, module)`: module switch first, then the
permission in some scope; services narrow to the scopes with `Grants.allows` / `Grants.scopes`. A route-walk test
fails any non-public endpoint without a guard.

## Keys and field encryption (M83 — `0007_vault_keys`, D46)

| Table | Key columns | Rules |
|---|---|---|
| `vault_keys` | `id`, `tenant_id`, `purpose`, `custody`, `status`, `vault_key_name`, `created_at`, `rotated_at` | One per tenant + purpose (tenant data / health / identity / finance); custody platform / BYOK / HYOK; metadata only — key material stays in Vault |

Sensitive fields are stored as `v1:<keyVersion>:<wrapped data key>:<nonce+ciphertext>` (`nexus.core.fieldcrypto`):
AES-GCM with a data key wrapped by the tenant's Vault Transit key `tenant-<tenant>-<purpose>`, the field path bound as
associated data. Exact-match search uses blind indexes (Vault HMAC). Destroying a tenant's keys (offboarding,
`destroy_tenant_keys`) makes those values unreadable; the audit chain still verifies.

## Provider access (M83 — `0008_access_grants`, V-3/V-5)

| Table | Key columns | Rules |
|---|---|---|
| `access_requests` | `id`, `tenant_id`, `staff_ref`, `staff_display_name`, `reason`, `modules[]`, `mode`, `duration_hours`, `status`, `requested_at`, `decided_at`, `decided_by` | 1–72 h; `decided_*` set exactly when not `pending`; the deny reason is not stored |
| `access_grants` | `id`, `tenant_id`, `request_id` (unique), `modules[]`, `mode`, `starts_at`, `ends_at`, `revoked_at` | ends after start, ≤ 72 h; revoked only inside its window |
| `break_glass_notices` | `id`, `tenant_id`, `category`, `approver_refs[2]`, `occurred_at`, `notified_at`, `report_url` | two different approvers; `nexus_app` may only read (created by the provider plane, Stage 2) |

All three use forced RLS (`tenant_isolation`). No grant row is ever deleted; grant credentials are not stored.

## Privacy (M06 — `0009_privacy`, G-6)

| Table | Key columns | Rules |
|---|---|---|
| `consents` | `id`, `tenant_id`, `person_id`, `purpose`, `status`, `given_by_person_id`, `method`, `recorded_at`, `withdrawn_at` | `withdrawn_at` set exactly when withdrawn, not before `recorded_at`; unique `(id, tenant_id)` reference key (`0048_tutor`) |
| `data_subject_requests` | `id`, `tenant_id`, `person_id`, `kind`, `status`, `received_at`, `due_at`, `completed_at`, `handled_by`, `rejection_reason` | due after received; `completed_at` set exactly when completed or rejected; reason only when rejected |
| `tenant_compliance` | `tenant_id`, `pack_code` (PK) | Which packs a tenant follows; the app only reads it. Pack rules live in code (`m06/packs.py`, = mock fixtures) |

All three use forced RLS (`tenant_isolation`).

## Themes and fonts (M03 — `0010_themes_fonts`, C-1, D28/D29)

| Table | Key columns | Rules |
|---|---|---|
| `themes` | `id`, `tenant_id`, `scope_kind`, `scope_target_id`, `light`/`dark`/`radius` (JSON token maps), `fonts`, `density`, `assets` (JSON), `locked_tokens[]`, `version`, `updated_by`, `updated_at` | One layer per tenant + scope; `scope_target_id` NULL only for `platform`; forced RLS |
| `fonts` | `id`, `tenant_id` (NULL = shared library), `family`, `source`, `roles[]`, `scripts[]`, `file_url` | Library fonts are visible to every tenant, uploads (Stage 3) only to their own; the app only reads |

## Text overrides (M04 — `0011_text_overrides`, C-2, D28)

| Table | Key columns | Rules |
|---|---|---|
| `text_overrides` | `id`, `tenant_id`, `scope_kind`, `scope_target_id`, `locale`, `key`, `message`, `version`, `updated_by`, `updated_at`, `deleted_at` | One per tenant + scope + locale + key; a delete sets `deleted_at` (id and history kept); forced RLS |
| `text_override_revisions` | `override_id` + `version` (PK), `tenant_id`, `message` (NULL = deleted), `changed_by`, `changed_at` | Append-only for the app (SELECT, INSERT); rollback reads from here |

## Plans and usage (M05 — `0012_plans_usage`)

| Table | Key columns | Rules |
|---|---|---|
| `plans` | `id`, `code` (unique), `name_key`, `modules[]`, `ai_credits_per_month`, `learner_limit` | Platform reference data, no tenant column; the app only reads (changes: Nexus Control, Stage 2) |
| `tenant_plans` | `tenant_id` (PK), `plan_id` | A tenant's plan; forced RLS; read-only for the app |
| `usage_meters` | `tenant_id` + `metric` + `period_start` (PK), `period_end`, `used`, `limit` | Stored counters per period; forced RLS |

## Notifications (M07 — `0013_notifications`, G-1)

| Table | Key columns | Rules |
|---|---|---|
| `notification_templates` | `id`, `tenant_id`, `event_type`, `channel`, `locale`, `subject`, `body`, `version`, `enabled`, `updated_at` | One per tenant + event + channel + locale; `subject` only for email |
| `notification_deliveries` | `id`, `tenant_id`, `template_id`, `recipient_person_id`, `channel`, `status`, `reason`, `queued_at`, `sent_at`, `event_id` | Unique `event_id` + person + channel (each event delivered once); `reason` exactly for failed / suppressed |
| `notification_preferences` | `id`, `tenant_id`, `user_id`, `channel`, `event_type` (NULL = all), `enabled`, `quiet_start`, `quiet_end`, `time_zone` | One per user + channel + event (NULLs not distinct) |
| `idempotency_keys` | `tenant_id` + `key` (PK), `user_id`, `request_hash`, `status_code`, `response` | Offline replays; append-only for the app |

All four use forced RLS. `domain_events_outbox` gained `next_attempt_at` and `last_error` (retries with backoff).
`nexus_outbox_tenants()` (SECURITY DEFINER) returns only the ids of tenants with due events, so the worker stays
`nexus_app` under RLS and processes one tenant transaction at a time.

## Sync (M10 — `0014_sync`, O-2/O-3)

| Table | Key columns | Rules |
|---|---|---|
| `devices` | `id`, `tenant_id`, `user_id`, `label`, `platform`, `last_sync_at`, `pending_count`, `conflict_count`, `lost_write_count`, `status`, `revoked_at` | `revoked_at` exactly when revoked; counts ≥ 0 |
| `sync_conflicts` | `id`, `tenant_id`, `device_id`, `module_id`, `operation`, `merge_rule`, `summary_key`, `client_version`, `server_version`, `status`, `resolution`, `created_at`, `resolved_at` | No payload column (privacy); `resolution` / `resolved_at` exactly when resolved |

Both use forced RLS. `idempotency_keys.response` is nullable (a claimed key has `status_code = 0` until its
response is stored); the app may update and delete its keys. Migration `0065_idempotency_purge` (D133) adds
`ix_idempotency_keys_tenant_created` on `(tenant_id, created_at)` and deletes rows older than 24 h; stored 2xx
responses are sealed as one `FieldCipher` string under the tenant's key (`field_health` for M13 and M38 routes,
`tenant_data` otherwise; handler-replay routes, and a response the key service could not seal, store `null`), and
each claim purges that tenant's keys older than
24 h. `idempotency_keys` stays out of tenant export.

## AI (M11 — `0015_ai`, D47)

| Table | Key columns | Rules |
|---|---|---|
| `ai_settings` | `tenant_id` (PK), `enabled`, `modules` (JSON), `blocked_modules[]`, `safeguarding_enabled`, `default_tier`, `provider_kind`, `provider_label`, `updated_at` | `blocked_modules` always holds M61 and M83 (CHECK); no keys |
| `ai_credits` | `tenant_id` + `period_start` (PK), `period_end`, `granted`, `used`, `hard_cap` | Under a hard cap `used ≤ granted` (CHECK) |
| `ai_answer_log` | `id`, `tenant_id`, `user_id`, `locale`, `tier`, `model`, `outcome`, `source_count`, `credits_used`, token counts, `created_at` | Metadata only — never question or answer text; append-only |
| `ai_chunks` | `id`, `tenant_id`, `module_id`, `record_type`, `record_id`, `label`, `locale`, `content`, `embedding vector(1024)` | Never M61 / M83 (CHECK); one chunk per record + locale |

All four use forced RLS; the `vector` extension is created by the migration (pgvector image). The dev seed indexes
institution settings and calendars with the deterministic dev embedder.

## Install agent (M84 — `0017`–`0020`, NEX-105, NEX-112, NEX-114, NEX-129)

Install-wide tables (no `tenant_id`, no RLS) holding versions, counts and file names only — never institution data
(V-7).

| Table | Key columns | Rules |
|---|---|---|
| `install_status` (`0017`) | `id` (always 1), `install_id`, `version`, `channel`, `licence` (JSON), `licence_problem`, `air_gapped`, `telemetry_enabled`, `last_update_check_at`, `last_backup_at`, `update_offer` (JSON), `checked_at` | One row (CHECK `id = 1`); air-gapped means no telemetry and no online update check (CHECK) |
| `install_backups` (`0018`) | `id`, `kind` (`backup` / `tenant_export`), `status`, `encrypted`, `size_bytes`, `started_at`, `finished_at`, `file_name` | Always encrypted (CHECK); finished iff not running; size when done |
| `install_diagnostics` (`0018`) | `id`, `status` (`generating` → `ready_for_review` → `approved` → `sent` / `discarded`), `scrubbed`, `size_bytes`, `ticket_ref`, `created_at`, `reviewed_by`, `sent_at`, `file_name` | Always scrubbed of personal data (CHECK); approved or sent needs a reviewer; `sent_at` iff sent |
| `agent_commands` (`0020`) | `id` (Control's `cmd-…`), `kind`, `received_at`, `status` (`running` / `done` / `failed` / `rejected`), `finished_at` | The replay guard for signed Control commands (D60): an id is inserted before the command runs, so it never runs twice; finished iff not running |
| `broker_reports` (`0021`) | `request_id`, `last_status`, `reported_at` | Which M83 decisions on command-filed access requests were already reported to Control (NEX-131); `reported_at` iff `last_status` |

`nexus_app` may read, insert and update these tables. Three owner-owned `SECURITY DEFINER` functions give it one
narrow capability each: `nexus_install_entitle()` switches on the core `M84` module for the tenant in context
(`0017`); `nexus_install_active_users(since)` returns one install-wide count of active users for health reports
(`0019`); `nexus_broker_request_statuses(ids)` returns only request id, status and decision time for command-filed
access requests (`0021`) — never reason, modules or people.

## Tenant freeze (M01 — `0022_tenant_freeze`, D61, NEX-133)

`tenants.frozen_at` (nullable): set once by the owner role when an institution is offboarded or moved. A frozen tenant
refuses every write with `423 tenant_frozen` (one shared guard in `tenant_transaction(write=True)`, used by API writes,
SCIM, provider access and the outbox worker); reads, the export and the daily audit checkpoint keep working. `nexus_app`
has column `UPDATE` on `tenants (name, type, region, updated_at)` only, so the app can never unfreeze a tenant.

## Academic structure (M15 — `0024_academic_structure`)

Each table has an opaque primary key `id`, a required `tenant_id` and forced tenant isolation. Foreign keys include the tenant when referencing tenant-owned rows. The app can read all five tables and insert class groups. Programs, class groups, subjects and offerings also store UTC `created_at` and `updated_at`.

| Table | Academic columns | Rules |
|---|---|---|
| `programs` | `institution_id`, `code`, `name`, `kind`, `duration_years`, `active` | Unique code per institution. Duration is 1–10 years or NULL for a rolling course. |
| `year_levels` | `program_id`, `code`, `name`, `order` | Code and positive ordinal are each unique within a program. |
| `class_groups` | `institution_id`, `campus_id`, `academic_year_id`, `program_id`, `year_level_id`, `kind`, `code`, `name`, `capacity`, `homeroom_staff_profile_id` | Unique code per academic calendar. The program determines the institution. An optional year level must belong to the program. Campus, staff profile and capacity (1–2000) are nullable. |
| `subjects` | `institution_id`, `code`, `name`, `kind`, `credits`, `active` | Unique code per institution. Credits are NULL or 0–60 in half-credit increments. |
| `subject_offerings` | `academic_year_id`, `period_id`, `class_group_id`, `subject_id`, `staff_profile_ids[]`, `weekly_periods` | The class group belongs to the academic year. A NULL period covers the whole year. Up to ten distinct staff IDs. Weekly periods are NULL or 0–60. |

Academic code uniqueness is case-insensitive. Migration `0023_stage3_access` adds the Stage 3 permission catalogue. Demo seeding applies the exported system-role grants and module entitlements to each demo tenant. Academic tables start empty.

## Forms and fields (M08 — `0025_configuration`)

All four tables have an opaque primary key `id`, a foreign key `tenant_id` to `tenants.id`, a unique `(id, tenant_id)` pair for tenant-bound references, and a UTC `updated_at`. Field, form and workflow definitions also record `created_at`. Each table enables and forces the `tenant_isolation` policy. The `nexus_app` role can select from all four tables and insert custom field definitions.

| Table | Configuration columns | Rules |
|---|---|---|
| `custom_field_definitions` | `entity`, `key`, `label`, `type`, `required`, `sensitive`, `options`, `min`, `max`, `order`, `archived` | Keys are unique per tenant and entity, including archived rows. Localized labels and choice options use JSONB. Only numeric fields have bounds. |
| `form_definitions` | `entity`, `name`, `field_keys`, `public`, `published` | The ordered field keys use a JSONB array. Only enquiry and application forms may be public. |
| `workflow_definitions` | `subject`, `name`, `steps`, `active` | The JSONB array stores 1–10 ordered approval steps with role IDs, optional escalation and response times. |
| `numbering_formats` | `subject`, `pattern`, `resets_yearly`, `next_sequence` | The next sequence is a positive integer. |

## Learner records (M13 — `0026_learner_records`)

All three tables have an opaque primary key, forced tenant RLS and the `tenant_isolation` policy. The application role has SELECT access only. References to institution records include the tenant ID.

| Table | Contents and rules |
|---|---|
| `learners` | Institution, optional campus, person and matching role profile, learner number, admission and departure dates, status, retention state and UTC creation and update times. A departure date is required for withdrawn, transferred, graduated and alumni learners. |
| `enrolments` | Learner, academic year, program, optional year level, class group, optional roll number, status, effective dates and UTC creation and update times. The year level belongs to the referenced program and the class group to the academic year. |
| `learner_documents` | Learner, document kind, plain file name, MIME type, size in bytes, verification flag, verifying staff profile and UTC upload time. A verified document requires a verifier. The table holds metadata only. |

The `learners.health_flags` column holds an encrypted JSON array under the tenant's `field_health` key. The `learners.sensitive_custom_fields` column holds an encrypted JSON object under its `tenant_data` key. Each ciphertext is bound to its qualified column name. NULL represents an empty collection. Other values use the `custom_fields` JSONB object. The database rejects learner writes that put a field marked sensitive for learners in that object. Tenant export unwraps both encrypted columns inside the encrypted export stream.

## Families and guardians (M14 — `0027_families`)

The three tables use forced tenant RLS with the `tenant_isolation` policy. The application role has SELECT access. Each scalar person reference includes the tenant ID in its foreign key to `people`.

| Table | Columns | Constraints |
|---|---|---|
| `households` | `id`, `tenant_id`, `name`, nullable JSONB `address`, `learner_person_ids[]`, `guardian_person_ids[]`, nullable `primary_language`, `created_at`, `updated_at` | Each list contains distinct person IDs. A household has 1–20 learners and up to 10 guardians. An address requires a street line, city and country code. The second line, region and postal code are optional. Primary language accepts the same locale shape as M01. |
| `guardian_relationships` | `id`, `tenant_id`, `guardian_person_id`, `learner_person_id`, `kind`, `parental_responsibility`, `lives_with_learner`, `contact_priority`, `pickup_right`, `court_order_note`, `effective_from`, `effective_to`, timestamps | Distinct guardian and learner. Priority is 1–10. A court restriction requires a note, encrypted under the tenant data key with `guardian_relationships.court_order_note` as its field path. All other rights require a null note. |
| `authorised_pickups` | `id`, `tenant_id`, `learner_person_id`, `name`, E.164 `phone`, `relationship_label`, `valid_from`, `valid_to`, `added_by_person_id`, `created_at` | Each pickup names the person who added it. |

Relationship and pickup end dates are optional and must be on or after their start dates. Household and relationship update times must be on or after creation. Family visibility uses the existing M02 guardian links.

## Staff admissions (M12 — `0028_admissions`)

All four tables have an opaque `id`, a `tenant_id`, an insertion-order column for stable paging, and forced RLS with the `tenant_isolation` policy. The application role can read all four tables and insert enquiries. Scalar references include the tenant ID.

| Table | Columns and constraints |
|---|---|
| `enquiries` | Institution, optional campus, program and assigned staff profile, source, contact name, phone, email, learner name, follow-up date, campaign code, status, lost reason and timestamps. At least one contact method is required. Email addresses are limited to 254 characters. A lost enquiry requires a nonblank reason. Other statuses require a null reason. |
| `applications` | Institution, optional enquiry, application number, form, academic year, program, optional year level, applicant person, up to four distinct guardian person IDs, answers, up to 30 distinct document IDs, status, submission, decision and creation/update times. All statuses except draft require submission time. Offered, waitlisted, accepted, rejected and enrolled require decision time. |
| `admission_offers` | Application, optional class group, expiry date, status, response time and creation time. Only accepted and declined offers have a response time, which is required for both. |
| `waitlist_entries` | Application, program, position and time added. Positions start at one and are unique within the tenant and program. |

Ordinary application values are stored in the `answers` JSONB object. A database trigger rejects plaintext keys marked sensitive for applications in that tenant. Protected values are a JSON object encrypted with FieldCipher in `sensitive_answers`, bound to `applications.sensitive_answers` under the tenant's `tenant_data` key. NULL means there are no protected answers. Tenant export unwraps this column inside the encrypted export stream.

### Public enquiry forms (`0029_enquiry_forms`)

`enquiry_forms` holds one public form per institution: `id` (`pef-` + ULID, 80 random bits from `secrets`),
`tenant_id`, `institution_id` (composite reference, unique) and `created_at`. Forced RLS with `tenant_isolation`;
the application role can only read it. The migration backfills one form per existing institution. New institutions
get a form with the demo data (NEX-195). `nexus_public_enquiry_form(form_id)` is an owner-owned SECURITY DEFINER
function (`SET search_path = public`, no `PUBLIC` execute, granted to `nexus_app`) that returns only `tenant_id` and
`institution_id` for one form ID, so the public endpoint can open that tenant's RLS transaction without any
cross-tenant read access.

## Import jobs (M09 — `0030_import_jobs`)

All three tables have a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references.
The application role can read all three and insert import jobs only (no update or delete yet).

| Table | Columns and constraints |
|---|---|
| `import_jobs` | Entity, file name, source format, template version, status, total / valid / error rows, the creating staff role profile (`(id, tenant_id)` reference), roll-back deadline and timestamps. The file name must be a plain name: 1-200 characters, not blank, `.` or `..`, no `/ : \` and no control characters. Template version is at least 1; row counts are not negative and valid plus error rows never exceed the total; `rollback_until` is set exactly when the job is completed; `updated_at >= created_at`. |
| `column_mappings` | One row per job (`job_id` primary key): `columns`, a JSON array of 1-200 mapped columns. |
| `import_row_issues` | Job, row number (at least 1), optional column name, severity, a `snake_case` code and a catalogue message key. Issues never hold imported cell values (V-7). |

## Timetable (M16 — `0031_timetable`)

All three tables have an opaque `id`, a `tenant_id`, an insertion-order column for stable paging, timestamps
(`updated_at >= created_at`), forced RLS with the `tenant_isolation` policy and composite tenant references. The
application role can read all three and insert timetable slots only. The migration adds a unique `(id, tenant_id)`
index on `subject_offerings` for the slot reference.

| Table | Columns and constraints |
|---|---|
| `rooms` | Institution, optional campus, code, name, kind (classroom, lab, hall, library, sports, online, other), optional capacity 1-5000, active. |
| `bell_schedules` | Institution, name and `periods`, a JSON array of 1-20 periods (code, label, start, end, break flag). |
| `timetable_slots` | Academic year, optional academic period, subject offering, ISO weekday 1-7, `start` / `end` as `HH:MM` text with `end > start`, optional room, up to 10 distinct staff profile IDs, effective dates (`effective_to >= effective_from`, open when null). Clashes are API checks, not constraints. |

## Attendance (M17 — `0032_attendance`)

All three tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the
`tenant_isolation` policy and composite tenant references. The application role can read all three and insert
attendance marks only: marks are append-only (no update or delete).

| Table | Columns and constraints |
|---|---|
| `attendance_sessions` | Institution, mode (daily, period, session, event), date, optional class group, timetable slot exactly for `period`, event label exactly for `event`, optional taking staff profile, status (open, submitted, locked), `submitted_at` exactly when not open, timestamps. |
| `attendance_marks` | Session, learner, status, `minutes_late` (1-600) exactly when `late`, encrypted `note`, method, `marked_at`, optional staff profile and device ID. |
| `leave_requests` | Learner, requesting person, `from` / `to` dates (`to >= from`), encrypted `reason`, status, deciding staff profile and `decided_at` exactly when approved or rejected, timestamps. |

`attendance_marks.note` and `leave_requests.reason` are FieldCipher text under the tenant's `tenant_data` key (a CHECK
rejects plaintext) and are listed in `ENCRYPTED_COLUMNS` for tenant export.

## Fees and payments (M18 — `0033_fees`)

All six tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the `tenant_isolation`
policy and composite tenant references. Money is `bigint` minor units with a three-letter currency per row.
The application role reads all six, inserts payments, and may update only `paid`, `status` and `updated_at` on
invoices (applying a payment).

| Table | Columns and constraints |
|---|---|
| `fee_heads` | Institution, code, name, tax rate 0-10000 basis points, refundable, active. |
| `fee_plans` | Institution, academic year, optional program and year level (a year level needs its program), name, currency, `lines` (1-30) and `instalments` (1-24) as JSON arrays, timestamps. |
| `concessions` | Learner, fee plan, kind, mode (`percent` value 1-10000, `fixed` value in minor units), encrypted `reason`, optional approving staff profile, valid dates in order, creation time. |
| `fee_invoices` | Learner, invoice number (unique per tenant), currency, issue and due dates (`due_on >= issued_on`), `lines` (1-50), `total`, `paid <= total`, status that agrees with `paid` (`issued` = 0, `part_paid` between, `paid` = total), timestamps. |
| `fee_payments` | 1-20 distinct invoice IDs (`m18_ids_valid`), payer person, currency, positive amount, method, optional gateway reference, receipt number (unique per tenant), received time, status, optional device ID. |
| `fee_refunds` | Payment, positive amount, encrypted `reason`, status, deciding staff profile and time exactly when not `requested`, creation time. |

`concessions.reason` and `fee_refunds.reason` are FieldCipher text under the tenant's `tenant_data` key (a CHECK
rejects plaintext) and are listed in `ENCRYPTED_COLUMNS`.

## Accounting (M19 — `0034_accounting`)

All three tables have an opaque `id`, a `tenant_id`, an institution, an insertion-order column, forced RLS with the
`tenant_isolation` policy and composite tenant references. Money is `bigint` minor units. The application role reads
all three and inserts journal entries only; entries are never updated or deleted.

| Table | Columns and constraints |
|---|---|
| `ledger_accounts` | Code of 3-10 digits (unique per institution), name, kind (asset, liability, equity, income, expense), optional parent account in the same tenant (never itself), active. |
| `journal_entries` | Posting date, reference, currency, `lines` (JSON array), source (manual, fees, payroll, import), creation time. `m19_journal_lines_valid(lines)` requires 2-100 lines, each with exactly one positive side, and equal debit and credit totals. |
| `budgets` | Academic year, currency, `lines` (1-200 JSON lines of account and amount), status (draft, approved, closed), timestamps. |

## Gradebook (M20 — `0035_gradebook`)

All four tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the
`tenant_isolation` policy and composite tenant references. The application role reads all four, inserts mark
entries and may update only their entry columns (marks, absent, rubric scores, remark, staff profile, time, device).

| Table | Columns and constraints |
|---|---|
| `grading_schemes` | Institution, name, kind, `bands` (1-20 JSON bands), timestamps. |
| `rubrics` | Name and `criteria` (1-20 JSON criteria with levels). |
| `assessments` | Subject offering, name, kind, `max_marks` (1-1000 in halves), `weight_percent` (0-100), optional rubric, optional due date, status, timestamps. |
| `mark_entries` | Assessment, learner (one entry per assessment and learner), `marks` (≥ 0 in halves, null when absent), `absent`, optional `rubric_scores` JSON object, encrypted `remark`, staff profile, entry time, optional device. |

`mark_entries.remark` is FieldCipher text under the tenant's `tenant_data` key (a CHECK rejects plaintext) and is
listed in `ENCRYPTED_COLUMNS`.

## Exams (M21 — `0036_exams`)

All five tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the
`tenant_isolation` policy and composite tenant references. The application role reads all five and may insert and
delete seat assignments only (a new seat plan replaces the old one).

| Table | Columns and constraints |
|---|---|
| `exams` | Institution, academic year, name, start and end dates in order, status, timestamps. |
| `exam_papers` | Exam, subject offering, date, `start` / `end` as `HH:MM` with `end > start`, up to 20 distinct room IDs (`m21_room_ids_valid`), `max_marks` (1-1000 in halves). |
| `seat_assignments` | Paper, learner (one seat per learner and paper), room, seat label (unique per paper and room). |
| `hall_tickets` | Exam, learner, ticket number (unique per tenant), issue time, revoked. |
| `revaluation_requests` | Paper, learner, encrypted `reason`, status, `old_marks`, `new_marks` exactly when `changed` (marks ≥ 0 in halves), timestamps. |

`revaluation_requests.reason` is FieldCipher text under the tenant's `tenant_data` key (a CHECK rejects plaintext)
and is listed in `ENCRYPTED_COLUMNS`.

## Report cards and issued documents (M22, M23 — `0037_records`)

Both tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the `tenant_isolation`
policy and composite tenant references. The application role reads both and may update only a report card's
`status`, `published_at` and `updated_at`, and a document's `revoked` and `revoked_reason`.

| Table | Columns and constraints |
|---|---|
| `report_cards` | Learner, academic year, optional period, template, `lines` (1-60 JSON lines of subject, grade and marks percent), encrypted `line_remarks` (one JSON array of the line remarks), encrypted `overall_remark`, status, `published_at` exactly when published, timestamps. |
| `issued_documents` | Optional learner (null for staff letters), kind, number, template, issue date, `signatures` (at most 5), verification code `^[A-Z0-9]{10,16}$` (unique), `revoked` exactly when an encrypted `revoked_reason` is present. |

The three encrypted columns are FieldCipher text under the tenant's `tenant_data` key (a CHECK rejects plaintext) and
are listed in `ENCRYPTED_COLUMNS`.

## Communication (M24 — `0038_communication`)

All five tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the
`tenant_isolation` policy and composite tenant references. The application role reads all five, inserts thread
messages and may update only a thread's `last_message_at` and `updated_at`.

| Table | Columns and constraints |
|---|---|
| `message_threads` | Institution, kind, subject, up to 500 distinct participant person IDs (at least 2 unless `broadcast`; GIN index), class group exactly for `class_group`, last message time, archived, timestamps. |
| `thread_messages` | Thread, sender person, encrypted `body`, up to 10 attachment IDs, sent and edited times (`edited_at >= sent_at`), up to 500 reader IDs, optional device. |
| `notices` | Institution, title, body, `audience` (JSON kind and IDs), 1-5 distinct channels, acknowledgement flag, publish and expiry times (`expires_at > publish_at`), status, creating staff profile, timestamps. |
| `meeting_slots` | Staff profile, date, `HH:MM` start and end (`end > start`), mode, optional location, capacity 1-10. |
| `meeting_bookings` | Slot, guardian person, learner, status, encrypted `note`, timestamps. |

`thread_messages.body` and `meeting_bookings.note` are FieldCipher text under the tenant's `tenant_data` key (a
CHECK rejects plaintext) and are listed in `ENCRYPTED_COLUMNS`.

## Year-end rollover (M86 — `0039_rollover`, D84)

Both tables have an opaque `id`, a `tenant_id`, an insertion-order column, forced RLS with the `tenant_isolation`
policy and composite tenant references.

| Table | Columns and constraints |
|---|---|
| `rollover_runs` | Institution, from and to academic years (different), status, five count columns (≥ 0), carry-forward flag, `rollback_until` exactly when completed, creating staff profile, timestamps. A partial unique index allows one open run (draft, dry run ready, running) per tenant, institution and from-year. |
| `promotion_decisions` | Run, learner (one per run), action, target class group exactly for promote / detain, optional reason key, overriding staff profile; internal `previous_enrolment_id`, `new_enrolment_id`, `previous_learner_status`, `previous_left_on` for an exact roll-back (never returned). |

The application role may insert into both and update only run status, counts and window, and the decision columns.
For applying and reversing a run it may insert and delete enrolments and update their `status`, `effective_to` and
`updated_at`, and update a learner's `status`, `left_on` and `updated_at` (D84). Nothing else on those tables.

## Curriculum and lesson planning (M29 — `0040_stage4_access`, `0041_curriculum`)

Migration `0040_stage4_access` adds the 54 Stage 4 permissions (M29–M46, M91); demo seeding applies the exported
Stage 4 system-role grants and module entitlements (D96). Every M29 table has an opaque `id`, a `tenant_id`, forced RLS
with the `tenant_isolation` policy and composite tenant references. Id lists are checked by `m29_ids_valid` (no
duplicates, no empty ids, a maximum length).

| Table | Columns and constraints |
|---|---|
| `outcome_frameworks` | Optional institution, code, name, kind, source (`local` / `case_import`, the CASE document URI exactly for imports), version, active, timestamps. |
| `outcomes` | Framework, optional parent (never itself), code (unique per framework), statement (1–2,000), order ≥ 1, optional CASE item id, subject and year-level id lists (≤ 20 each), timestamps. |
| `outcome_mappings` | From and to outcome (different), strength 1–3, `created_at`. |
| `syllabus_units` | Subject, optional year level, code, title, order, planned hours 0–500, outcome ids (≤ 50), `topics` as a JSON array of `{ id, title, order, outcomeIds }`, timestamps. |
| `lesson_plans` | Subject offering, author staff profile, optional `date` and timetable slot, title, topic ids (1–20), outcome ids (≤ 20), objectives and resources (≤ 2,000), `activities` JSON array, source (`manual` / `ai_draft`), status (`draft`, `submitted`, `approved`, `returned`, `delivered`), reviewer and review time together, review note required when returned, timestamps. |
| `coverage_entries` | Subject offering and topic (unique together), status, `covered_on` exactly when covered, delivering lesson plan, `updated_at`. |

The application role reads every table and may insert and update `lesson_plans` and `coverage_entries`. Frameworks,
outcomes, mappings and syllabus units are read-only in this step.

## Courses and discussions (M30 — `0042_courses`, `0068_seal_courses_assignments`)

Every M30 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references; id
lists use `m29_ids_valid`. Staff profiles and class groups of a space are id lists (no foreign key), as in M15.
Discussion post bodies are sealed under the tenant's `tenant_data` key with a validated `v1:` ciphertext CHECK
(plaintext trimming and 1–5,000 length limits live in the API schemas; `course_spaces.summary` is a course description
and stays plaintext).

| Table | Columns and constraints |
|---|---|
| `course_spaces` | Institution, kind (`class`, `course`, `community`), subject offering exactly for a class, academic year (required for a class), code, title (1–200), summary (≤ 2,000), staff profile ids (1–20), class group ids (≤ 20), status (`draft`, `published`, `archived`), optional start and end (end not before start), `self_enrol` only for a course, timestamps. |
| `course_modules` | Space, title, order ≥ 1 (unique per space), optional unlock date, prerequisite module ids (≤ 10, never itself), outcome ids (≤ 20). |
| `course_items` | Module, kind (`page`, `file`, `link`, `content`, `assignment`, `test`, `live_session`, `discussion`), title, order, `ref_id` exactly for content, assignment, test, live session and discussion items, https `url` exactly for links, required, completion (`none`, `view`, `submit` for assignments, `pass` for tests, content and assignments with `pass_mark_bps` 1–10,000), optional due time, published. |
| `course_progress` | Space and learner (primary key), completed item ids, `percent_bps` 0–10,000, last activity time. |
| `discussion_threads` | Space, title, author profile, pinned, locked, `post_count` ≥ 0, last post time, `created_at`. |
| `discussion_posts` | Thread, optional parent post (never itself), author profile, `body` (sealed `tenant_data` ciphertext, plaintext trimmed 1–5,000), hidden exactly with the hiding profile, `created_at`, optional `edited_at` (not before creation), server-only `client_id` (the offline `Idempotency-Key`, unique per author). |

The application role reads every table, inserts `discussion_posts` and updates `discussion_threads` (post count and
last post time). Spaces, modules, items and progress are read-only in this step.

## Content studio (M31 — `0043_content`, `0062_content_asset_files`)

Every M31 table has an opaque `id`, a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant
references; id lists use `m29_ids_valid`.

| Table | Columns and constraints |
|---|---|
| `content_assets` | Kind (`image`, `video`, `audio`, `document`, `package`, `captions`), plain file name (1–200, no slash, colon, backslash or control characters), content type (1–100), `size_bytes` (1–2,000,000,000), `sha256` (64 lowercase hex), nullable `storage_key` (1–512 when set, used only in signed artifacts), `created_at`, and `upload_state` (`pending` or `stored`, defaults to `stored` for existing and new rows). A pending asset requires a storage key. |
| `content_items` | Institution, kind (`lesson`, `video`, `audio`, `document`, `scorm12`, `scorm2004`, `xapi`, `cmi5`), title (1–200), BCP 47 `language`, `outcome_ids` (≤ 20), status (`draft`, `in_review`, `published`, `archived`), `version` ≥ 1, `blocks` JSON array (1–200) exactly for lessons, `asset_id` exactly for video/audio/document, `text_track_asset_ids` (≤ 10, empty outside video/audio), `package` JSON object exactly for package kinds, nullable `duration_seconds` ≥ 0, `ai_assisted`, `accessibility` JSON object (required without `error` issues when `published`), `created_by_profile_id`, timestamps (`updated_at >= created_at`). |
| `content_attempts` | Content item, learner, UUID `registration`, status (`incomplete`, `completed`, `passed`, `failed`), optional `score_bps` (0–10,000), `time_spent_seconds` ≥ 0, `started_at`, `finished_at` (set exactly when not `incomplete` and not before `started_at`). |

The application role reads every table, may insert and update `content_items`, and may insert `content_assets`.
Its update grant on `content_assets` covers only `upload_state` and `storage_key`, so completion can replace the
upload key with the verified copy's key as it marks the asset stored. Attempts are read-only.

## Assignments (M32 — `0044_assignments`, `0068_seal_courses_assignments`)

Every M32 table has an opaque `id`, a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant
references (`course_spaces`, `assessments`, `rubrics`, `role_profiles`, `learners`); id lists use `m29_ids_valid`.
Submission text, teacher feedback comments and peer-review comments are sealed under the tenant's `tenant_data` key with
validated `v1:` ciphertext CHECKs (plaintext length limits and the non-empty submission rule live in the API schemas and
service; text is never logged or echoed in errors).

| Table | Columns and constraints |
|---|---|
| `assignments` | Course space, title (1–200), instructions (≤ 10,000), `outcome_ids` (≤ 20), optional M20 `assessment_id` and `rubric_id`, optional half-step `max_marks` (1–1,000), distinct `submission_kinds` (1–5 from `text`, `file`, `audio`, `photo`, `link`), `open_at`, `due_at > open_at`, optional `late_until >= due_at`, `group_work`, optional `peer_review` JSON object, `originality_check`, status (`draft`, `published`, `closed`, `archived`), creator staff profile, timestamps (`updated_at >= created_at`). |
| `assignment_submissions` | Assignment, learner, `group_learner_ids` (≤ 10, never includes `learner_id`), `attempt` ≥ 1 (unique per assignment and learner), status (`draft`, `submitted`, `late`, `returned`, `resubmission_requested`), nullable `text` (sealed `tenant_data` ciphertext, plaintext ≤ 20,000), `files` JSON array (≤ 10), optional https `link_url`, `submitted_at` set exactly when not a draft (non-draft requires non-blank text, a file or a link), UUID `client_id` (unique per assignment and learner, kept for offline replay), optional `device_id`, timestamps (`updated_at >= created_at`). |
| `submission_feedback` | Submission, optional half-step `marks` ≥ 0, optional `rubric_scores` JSON object, optional `comment` (sealed `tenant_data` ciphertext, plaintext ≤ 5,000), marking staff profile, `marked_at`, optional `released_at >= marked_at`. |
| `ai_marking_suggestions` | Submission, `ai_generated` (always `true`), `tier` (`fast`, `balanced`, `reasoning`, `embedding`, `multimodal`), optional half-step `suggested_marks` ≥ 0, optional `suggested_rubric_scores` JSON object, `reasons` text array (1–10), `created_at`, `decision` (`pending`, `accepted`, `edited`, `rejected`), deciding staff profile and `decided_at >= created_at` set together exactly when not `pending`. |
| `peer_reviews` | Assignment, submission, `reviewer_learner_id`, `anonymous`, status (`assigned`, `submitted`), optional `rubric_scores` JSON object, optional `comment` (sealed `tenant_data` ciphertext, plaintext ≤ 2,000), `submitted_at` set exactly when `submitted`. |
| `originality_signals` | Submission, `provider` (`^[a-z][a-z0-9_-]{1,31}$`), status (`pending`, `ready`, `failed`, `not_configured`), `similarity_bps` (0–10,000, set exactly when `ready`), optional `external_id` (1–200), `checked_at` set exactly when `ready` or `failed`. |

The application role reads every table and may insert and update `assignment_submissions` only. Assignments, feedback,
AI marking suggestions, peer reviews and originality signals are read-only in this step.

## Online tests (M33 — `0045_online_tests`, `0046_test_attempt_writes`, `0070_seal_tests_prep_practice`)

Every M33 table has an opaque `id`, a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant
references (`institutions`, `role_profiles`, `course_spaces`, `assessments`, `learners`); id lists use `m29_ids_valid`.

| Table | Columns and constraints |
|---|---|
| `question_banks` | Optional institution (null = group-shared), academic `code`, `name` (1–200), `subject_ids` (≤ 20), `editor_staff_profile_ids` (1–20), timestamps (`updated_at >= created_at`). |
| `question_items` | Bank, `kind` (`single_choice`, `multiple_choice`, `true_false`, `short_text`, `numeric`, `essay`, `order`), `stem` (1–10,000), BCP 47 `language`, `options` JSON array (count and `correct` flags checked per kind), `accepted_answers` JSON array (1–20 for `short_text`, empty otherwise), `numeric_answer` JSON object (`value`, `tolerance` ≥ 0, set exactly for `numeric`), half-step `max_points` (0.5–100), `negative_points` (0–100, ≤ `max_points`, 0 for `essay` and `order`), optional `difficulty`, `outcome_ids` (≤ 20), optional `qti_identifier` (1–200) and `explanation` (≤ 5,000), `source` (`manual`, `ai_generated`), `status` (`draft`, `in_review`, `approved`, `retired`), `version` ≥ 1, creator profile, timestamps (`updated_at >= created_at`). |
| `online_tests` | Optional course space and M20 `assessment_id`, `title` (1–200), `mode` (`practice`, `graded`, `adaptive`), `sections` JSON array (1–20; every section has a pool in `adaptive` mode), optional `time_limit_minutes` (1–600), `opens_at`, `closes_at > opens_at`, optional `attempts_allowed` (1–10; null only for `practice`), `shuffle_options`, `show_results` (`immediately`, `after_close`, `manual`), optional `pass_mark_bps` (1–10,000), `proctored` (never for `practice`), `status` (`draft`, `scheduled`, `open`, `closed`, `archived`), timestamps (`updated_at >= created_at`). |
| `test_attempts` | Test, learner, `attempt_number` ≥ 1 (unique per test and learner), `status` (`in_progress`, `submitted`, `auto_submitted`, `marked`, `released`), `started_at`, `submitted_at` (set exactly when not `in_progress`, ≥ `started_at`), signed `score_points` in 0.01 steps (null when `in_progress`, required when `marked` or `released`, within `−max_points`…`max_points`), half-step `max_points` ≥ 0.5, UUID `client_id` (unique per test and learner), optional `device_id`; server-only `delivery` JSON array (the delivered sections with learner-safe items and options in the delivered order, required while `in_progress`, never holding `correct`, `acceptedAnswers`, `numericAnswer` or `explanation` anywhere) and `deadline_at` (set together with `delivery`, after `started_at`; NEX-303, D99). |
| `test_responses` | Attempt, item (unique together), `selected_option_ids` (≤ 10), optional `text_answer` (≤ 20,000), optional finite `numeric_answer`, `flagged`, signed `auto_score` and `manual_score` in 0.01 steps, `marked_by_staff_profile_id` set together with `manual_score`, `answered_at`, server-only `request_key` (1–255, the `Idempotency-Key` of the latest save, for outbox replays after the 24 h key window; NEX-303, D99). |
| `item_statistics` | Surrogate server-only `id`, item, optional test (null = across all tests; unique `(item_id, test_id)` with `NULLS NOT DISTINCT`), `responses` ≥ 0, `facility_bps` (0–10,000), optional finite `discrimination` (−1…1), `option_counts` JSON object, `computed_at`. |

The application role has `SELECT` on all six tables and `INSERT`, `UPDATE` on `test_attempts` and `test_responses` (learner attempt writes, NEX-303); nothing is deleted.

`test_responses.text_answer` is nullable `text` sealed under the tenant's `tenant_data` key. A validated
`v1:` ciphertext CHECK guards storage. The API validates the limit of 20,000 UTF-16 code units before sealing and
unseals short answers before scoring.

## Proctoring (M34 — `0047_proctoring`, `0067_seal_tutor_proctoring`)

Every M34 table has an opaque `id`, a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant
references (`online_tests`, `test_attempts`, `learners`, `role_profiles`, `proctoring_sessions`). Nothing biometric is
stored: no image, face template, match score, gaze, emotion or behaviour inference, and no recording storage key or URL.
Flag `reason` (`text`) and `review_note` (`text`) are personal data sealed under the tenant's `tenant_data` key with
validated `v1:` ciphertext CHECKs (plaintext trimming and length limits live in the API schemas; never logged or audited).

| Table | Columns and constraints |
|---|---|
| `proctoring_settings` | Server-only `id`, test (unique per tenant and test), `provider` settings key (`^[a-z][a-z0-9_-]{1,31}$`, never a secret), `identity_check` (`none`, `staff_photo_match`, `id_document_view`), `browser_lock`, `recording` (`none`, `screen`, `screen_and_camera`), `retention_days` (1–365, set exactly when something is recorded), `ai_flagging` (only with a recording), `notice_version` (1–32), `updated_by_staff_profile_id`, `updated_at`. |
| `proctoring_sessions` | Test, attempt (unique), learner, `status` (`waiting`, `in_progress`, `ended`), `notice_version` (1–32), `notice_accepted_at` and `started_at` (set exactly when not `waiting`), `identity_result` (`not_required`, `pending`, `verified`, `not_verified`), `identity_checked_by_staff_profile_id` and `identity_checked_at` (set exactly when `verified` or `not_verified`), `ended_at` (set exactly when `ended`, ≥ `started_at`), server-only `identity_key` (1–255, the decision’s `Idempotency-Key`, only with a decider). |
| `recording_segments` | Session, `kind` (`screen`, `camera`), `started_at`, `ended_at > started_at`, `size_bytes` (1–10,000,000,000), `delete_on` (on or after the UTC start day). Metadata only. |
| `proctoring_flags` | Session, `kind` (`tab_switch`, `window_blur`, `copy_paste`, `device_disconnected`, `no_person_visible`, `another_person_visible`, `other_voices`, `other`), `source` (`browser`, `ai`, `staff`), `ai_generated` (true exactly for `ai`), `confidence_bps` (0–10,000, set exactly for `ai`), `reason` (`text`, sealed `tenant_data` ciphertext, plaintext trimmed 1–300), `occurred_at`, `offset_seconds` ≥ 0, `review` (`pending`, `dismissed`, `upheld`), `reviewed_by_staff_profile_id` and `reviewed_at` (set exactly when not `pending`, `reviewed_at >= occurred_at`), `review_note` (sealed `tenant_data` ciphertext, plaintext trimmed 1–1,000, required when `upheld`), server-only `decision_key` (1–255, only with a reviewer). |

The application role has `SELECT` on all four tables and column-level `UPDATE` only on the decision columns:
`proctoring_flags` (`review`, `reviewed_by_staff_profile_id`, `reviewed_at`, `review_note`, `decision_key`) and
`proctoring_sessions` (`identity_result`, `identity_checked_by_staff_profile_id`, `identity_checked_at`, `identity_key`).
Nothing is inserted or deleted by the API; recording deletion on `delete_on` is a later job (NEX-285).

## AI tutor and learning paths (M35 — `0048_tutor`, `0067_seal_tutor_proctoring`)

Every M35 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`learners`, `outcomes`, `course_spaces`, `role_profiles`, `consents`, `tutor_sessions`). Message text is the learner’s
personal data sealed under the tenant's `tenant_data` key with a validated `v1:` ciphertext CHECK (role-based plaintext
length limits live in the service and API schemas; never logged or audited).

| Table | Columns and constraints |
|---|---|
| `mastery_records` | Key `(learner_id, outcome_id)`, `level` (`not_started`, `emerging`, `developing`, `secure`, `mastered`; `not_started` exactly when `evidence_count` is 0), `score_bps` (0–10,000; 0 without evidence), `evidence_count` ≥ 0, `last_evidence_at` (set exactly when there is evidence), `updated_at`. |
| `learning_paths` | `id`, learner, course space, `source` (`teacher`, `adaptive`), `assigned_by_staff_profile_id` (set exactly for `teacher`), `status` (`active`, `paused`, `completed`), `steps` (JSONB array of 1–100 steps), `created_at`, `updated_at >= created_at`. |
| `tutor_settings` | Key `(tenant_id, course_space_id)`, `enabled`, `mode` (`hints_only`, `explain`, `socratic`), `audience` (`children`, `teens`, `adults`), `source_content_ids` (≤ 200 distinct), `daily_message_limit` (1–200), `transcripts_visible_to_staff`, `updated_by_staff_profile_id`, `updated_at`, server-only `request_key` (1–255, the last save’s `Idempotency-Key`). |
| `tutor_sessions` | `id`, learner, course space, `learner_is_minor`, `consent_id` (required for a minor: a guardian’s consent in the same tenant), `status` (`open`, `closed`), `started_at`, `ended_at` (set exactly when `closed`, ≥ `started_at`), `message_count` ≥ 0, `transcripts_visible_to_staff` (as shown to the learner at the start), `flagged_for_review`. |
| `tutor_messages` | `id`, session, `role` (`learner`, `tutor`), `text` (sealed `tenant_data` ciphertext, plaintext 1–4,000 for a learner and 1–8,000 for the tutor), `created_at`. Tutor rows only: `ai_generated` (always true), `tier`, `sources` (JSONB array ≤ 10, at least one unless `blocked`), `locale`, `blocked`, `safety_category` (set exactly when blocked), `feedback` (`helpful`, `not_helpful`). Learner rows leave the tutor columns empty. |

The application role has `SELECT` on all five tables and `INSERT` and `UPDATE` on `tutor_settings` only; nothing is
deleted by the API. Sessions, messages, mastery and paths are written by later tasks (M11 gateway, mastery jobs).

## Live classes (M36 — `0049_live_classes`, `0069_seal_live_surveys`)

Every M36 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`course_spaces`, `timetable_slots`, `role_profiles`, `live_sessions`, `live_recordings`). No column holds a join link,
meeting password, provider secret or recording storage key; titles and summaries are never logged or audited.
AI live-class summaries (`live_summaries.summary`) are sealed under the tenant's `tenant_data` key with a validated
`v1:` ciphertext CHECK (plaintext trimming and 1–5,000 length limits live in the API schema; publishing updates only
the publish columns without re-sealing).

| Table | Columns and constraints |
|---|---|
| `live_sessions` | `id`, `course_space_id` (empty for an institution-wide session), `title` (trimmed, 1–200), `scheduled_start`, `scheduled_end` (after the start), `host_staff_profile_ids` (1–10 distinct), `recording_enabled`, `attendance_from_joins`, `timetable_slot_id`, `provider` (settings key, `^[a-z][a-z0-9_-]{1,31}$`), `external_meeting_id`, `status` (`scheduled`, `live`, `ended`, `cancelled`), `actual_start` (set exactly when `live` or `ended`), `actual_end` (set exactly when `ended`, ≥ `actual_start`), `created_at`, `updated_at >= created_at`; server-only `scheduled_by_staff_profile_id` and `request_key` (both or neither, key 1–255, unique per tenant, scheduler and key). |
| `live_joins` | `id`, session, `profile_id` (a role profile), `role` (`host`, `participant`), `joined_at`, `left_at` (≥ `joined_at`), `duration_seconds` (≥ 0 and not longer than the time between joining and leaving). |
| `live_recordings` | `id`, session, `status` (`processing`, `ready`, `failed`, `deleted`), `duration_seconds` ≥ 0, `size_bytes` ≥ 1 (bigint), `delete_on` (on or after the recording's UTC day), `visible_to_learners`, `notice_shown_to_participants` (always true), `created_at`. Metadata only. |
| `live_summaries` | `id`, session (one summary per session), recording (of the same session), `ai_generated` (always true), `tier`, `language`, `summary` (sealed `tenant_data` ciphertext, plaintext trimmed 1–5,000), `chapters` (JSONB array ≤ 50), `status` (`draft`, `published`), `published_by_staff_profile_id` and `published_at` (set exactly when published, ≥ `created_at`), `created_at`; server-only `publish_key` (1–255, only on a published summary). |

The application role has `SELECT` on all four tables, `INSERT` on `live_sessions` and column `UPDATE` of `status`,
`published_by_staff_profile_id`, `published_at` and `publish_key` on `live_summaries` only; nothing is deleted by the
API. Joins, recordings and summaries are written by later tasks (provider integration, recording jobs, M11 gateway).

## Early years (M37 — `0050_early_years`, `0066_seal_early_years`)

Every M37 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`learners`, `outcomes`, `class_groups`, `role_profiles`). No column holds medication or health data (M61) or biometric
data: a pickup is always confirmed by a person. Notes, observations, day summaries and pickup refusal reasons are
personal data sealed under the tenant's `tenant_data` key with validated `v1:` ciphertext CHECKs (never logged or
audited; plaintext trimming and length limits live in the API schemas). Offline captures (diary entries, observations,
pickup checks) carry `client_id` (a UUID, unique per tenant), `device_id` (1–128 or empty) and
`recorded_by_staff_profile_id`.

| Table | Columns and constraints |
|---|---|
| `diary_entries` | `id`, learner, `kind` (`meal`, `drink`, `nap`, `nappy`, `toilet`, `activity`, `note`), `occurred_at`, `amount` (`none`, `some`, `most`, `all`; set exactly for meals and drinks), `nap_ended_at` (set exactly for naps, after `occurred_at`), `nappy_state` (`wet`, `dirty`, `dry`; set exactly for nappy changes), `note` (sealed `tenant_data` ciphertext, plaintext trimmed ≤ 500), `shared_with_family`, `date` (the institution's calendar day of `occurred_at`), `created_at`, offline columns; server-only `request_key` (1–255, the `Idempotency-Key` it was recorded with). Indexed by learner and date. |
| `observations` | `id`, `learner_ids` (1–10 distinct), `observed_at`, `text` (sealed `tenant_data` ciphertext, plaintext trimmed 1–4,000), `milestone_outcome_ids`, `ai_suggested_outcome_ids`, `media_item_ids` (each ≤ 10 distinct), `shared_with_family`, `created_at`, `updated_at >= created_at`, offline columns. GIN index on `learner_ids`. |
| `milestone_progress` | Server-only `id`, learner, outcome (one row per learner and outcome), `status` (`not_yet`, `emerging`, `achieved`), `achieved_on` (set exactly when achieved), `evidence_observation_ids` (≤ 20 distinct), `assessed_by_staff_profile_id`, `updated_at`. |
| `pickup_checks` | `id`, learner, `date`, `kind` (`drop_off`, `pick_up`), `at`, `collector_kind` (`guardian`, `authorised_person`, `staff`, `transport`), `collector_ref_id` (set exactly for guardians and authorised people), `verification` (`photo_id`, `password`, `known_to_staff`, `pin`), `outcome` (`released`, `refused`), `refused_reason` (restricted `text`, sealed `tenant_data` ciphertext, set exactly when refused, plaintext trimmed 1–300), offline columns. Indexed by learner and date. |
| `ratio_snapshots` | Server-only `id`, class group, `at` (one row per group and time), `children_present` ≥ 0, `staff_present` ≥ 0, `max_children_per_staff` (1–30), `within_ratio` (must match the counts). |
| `day_summaries` | `id`, learner, `date`, `ai_generated` (always true), `tier`, `locale`, `text` (sealed `tenant_data` ciphertext, plaintext trimmed 1–3,000), `sources` (JSONB array of 1–20), `status` (`draft`, `sent`), `sent_by_staff_profile_id` and `sent_at` (set exactly when sent). Indexed by learner and date. |

The application role has `SELECT` on all six tables and `INSERT` on `diary_entries` only; nothing is updated or
deleted by the API. Observations, milestones, pickup checks, ratios and day summaries are written by later tasks.

## Inclusion (M38 — `0051_inclusion`, `0064_seal_inclusion`)

Every M38 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`learners`, `role_profiles`, `support_plans`, `support_goals`). Every row is restricted personal data (G-6, V-7):
`needs_summary` is health-like. Support text stays out of logs and audit metadata. The five sealed columns use the
tenant's `field_health` key and a validated `v1:` ciphertext CHECK. The API validates plaintext lengths and trims
notes before writing. Offline replay reads the note from the sealed record and stores only request metadata in
`idempotency_keys`.

| Table | Columns and constraints |
|---|---|
| `support_plans` | `id`, learner, `kind` (`iep`, `ilp`, `accommodation_plan`, `other`), `status` (`draft`, `active`, `under_review`, `closed`), `start_on`, `review_on >= start_on`, `end_on` (set exactly when closed, ≥ `start_on`), `coordinator_staff_profile_id` (always in the team), `team_staff_profile_ids` (1–20 distinct; GIN index), `guardian` (`invited`, `agreed`, `declined`, `not_applicable`), `guardian_responded_on` (set exactly when agreed or declined), `strengths` and `needs_summary` (≤ 4,000), `created_at`, `updated_at >= created_at`. Indexed by learner. |
| `support_goals` | `id`, plan, `area` (`communication`, `literacy`, `numeracy`, `social_emotional`, `motor`, `independence`, `other`), `statement` (sealed, plaintext 1–1,000), `measure` (1–500), `target_date`, `outcome_ids` (≤ 10 distinct), `source` (`manual`, `ai_draft`), `ai_draft_statement` (sealed original AI wording, plaintext 1–1,000, set exactly for AI drafts), `status` (`draft`, `active`, `achieved`, `discontinued`), `approved_by_staff_profile_id` and `approved_at` (set exactly when the goal left `draft`: a person's approval). Unique `(id, plan_id, tenant_id)` for session references. Indexed by plan. |
| `support_accommodations` | `id`, plan, `category` (`extra_time`, `separate_room`, `reader`, `scribe`, `assistive_technology`, `rest_breaks`, `modified_materials`, `seating`, `other`), `details` (sealed, plaintext ≤ 500), `applies_to` (`classroom`, `tests`, `exams`, `all`), `extra_time_percent` (1–100, set exactly for extra time), `active`, `start_on`, `end_on` (≥ `start_on` or empty). Indexed by plan. |
| `support_sessions` | `id`, plan, `goal_id` (empty or a goal of the same plan), `date`, `minutes` (1–600), `delivered_by_staff_profile_id`, `note` (sealed, plaintext ≤ 2,000); server-only `request_key` (1–255), unique per plan, staff profile and key. |
| `support_goal_progress` | `id`, goal, `recorded_on`, `rating` (`not_started`, `emerging`, `progressing`, `achieved`), `note` (sealed, plaintext ≤ 2,000), `recorded_by_staff_profile_id`; server-only `request_key` (1–255), unique per goal, staff profile and key. |

The application role has `SELECT` on all five tables and `INSERT` on `support_sessions` and `support_goal_progress`
only; nothing is updated or deleted by the API. Plans, goals (including AI drafts and their approval) and
accommodations are written by later tasks.

If `0064` finds plaintext in these columns or their offline replay responses, it stops. For the dev demo database,
run `nexus-seed --clear`, `alembic upgrade head`, then `nexus-seed`. `--clear` deletes the demo tenants and their rows
and exits. It requires `NEXUS_ENVIRONMENT=dev`.

## Early warning (M46 — `0052_early_warning`, `0071_seal_early_warning_media`)

Every M46 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`learners`, `course_spaces`, `role_profiles`, `risk_scores`). Risk data is never shown to learners or families (A-3);
review notes, plans, titles and outcomes are personal data (V-7) and are never logged or audited.

| Table | Columns and constraints |
|---|---|
| `engagement_snapshots` | Server-only `id`, learner, `course_space_id` (empty = all courses), `period_start`, `period_end >= period_start`, `logins`, `active_minutes`, `items_completed`, `submissions_on_time`, `submissions_late`, `submissions_missing` (all ≥ 0), `attendance_bps` and `average_score_bps` (0–10,000 or empty), `computed_at`. Unique per learner, course space and period (`NULLS NOT DISTINCT`). |
| `risk_scores` | `id`, learner, `ai_generated` (always true), `tier`, `model_version` (1–64), `score_bps` (0–10,000), `level` (`low`, `medium`, `high`), `factors` JSONB (`m46_factors_valid`: 1–8 objects of `code`, `weightBps`, `detail`, `sourceModule` only; codes distinct, weights whole 1–10,000, highest first and at most 10,000 together, details 1–300, sources `M17`, `M20`, `M30`, `M32`, `M33`, `M35` — never health or safeguarding), `computed_at`, `valid_until > computed_at`, `status` (`open`, `confirmed`, `dismissed`), `reviewed_by_staff_profile_id` and `reviewed_at` (set exactly when reviewed; not before `computed_at`), `review_note` (nullable `text`; required when dismissed; sealed under `tenant_data` with a `^v1:` CHECK; trimmed 1–1,000 enforced by input/output models); server-only `review_key` (1–255). Unique `(id, learner_id, tenant_id)` for intervention references. Indexed by learner. |
| `interventions` | `id`, learner, `risk_score_id` (empty or a score of the same learner), `kind` (`meeting`, `tutoring`, `family_contact`, `learning_plan`, `counselling_referral`, `other`), `title` (`text`, widened from `varchar(200)` in `0071`; sealed under `tenant_data` with a `^v1:` CHECK; trimmed 1–200 in models), `plan` (`text`, `NOT NULL`; empty plan is sealed like any other text under `tenant_data` with a `^v1:` CHECK; trimmed ≤ 2,000 in models), `owner_staff_profile_id`, `created_by_staff_profile_id`, `status` (`planned`, `in_progress`, `completed`, `cancelled`), `start_on`, `review_on` (≥ `start_on` or empty), `outcome` (nullable `text`; required when completed; sealed under `tenant_data` with a `^v1:` CHECK; trimmed 1–2,000 in models), `created_at`, `updated_at >= created_at`; server-only `request_keys` (`m46_keys_valid`: at most 50 replay keys of 1–260 characters). Indexed by learner. |

Migration `0071_seal_early_warning_media` guards against existing plaintext in all seven M46 / M91 columns under
`SET LOCAL row_security = off` before swapping the plaintext CHECKs for `^v1:` CHECKs (dev fix: `nexus-seed --clear`,
`alembic upgrade head`, `nexus-seed`).

The application role has `SELECT` on all three tables, `UPDATE` on the review columns of `risk_scores` only (`status`,
reviewer, review time, note, `review_key`) and `INSERT` and `UPDATE` on `interventions`; nothing is deleted by the API.
Snapshots and scores are written by the scoring job through the M11 gateway in a later task; expired scores are deleted
by M06 retention later.

## Media and portfolios (M91 — `0053_media_portfolios`, `0061_media_files`, `0063_portfolio_export_files`, `0071_seal_early_warning_media`)

Every M91 table has a `tenant_id`, forced RLS with the `tenant_isolation` policy and composite tenant references
(`institutions`, `learners`, `role_profiles`, `consents`, `portfolios`). Media file bytes stay in private object
storage. The API computes consent state on read from `learner_media_consents` and `consents`. Captions and
reflections are personal data (V-7) and are never logged or audited.

| Table | Columns and constraints |
|---|---|
| `media_items` | `id`, `institution_id`, `kind` (`photo`, `video`, `audio`, `document`), `file_name` (plain name ≤ 200: no `/`, `:`, `\` or control character, not blank, `.` or `..`), `content_type` (1–100), `size_bytes` (1–2,000,000,000), `sha256` (64 lower-case hex), `captured_at`, `uploaded_by_profile_id`, `tagged_learner_ids` (≤ 30 distinct), `visibility` (`staff_only`, `tagged_families`, `class_families`; anything beyond `staff_only` needs a tagged learner), `caption` (nullable `text`; sealed under `tenant_data` with a `^v1:` CHECK; trimmed ≤ 500 in models), `ai_caption_text` (nullable `text`; sealed under `tenant_data` with a `^v1:` CHECK; trimmed 1–500 in models) and `ai_caption_tier` (both or neither, valid tier), `outcome_ids` and `ai_suggested_outcome_ids` (≤ 10 distinct each), `status` (`active`, `archived`, `deleted`), `created_at`. |
| `learner_media_consents` | Key `(tenant_id, learner_id)` (no `id`): `status` (`allowed`, `opted_out`, `pending`), `consent_id` (a `consents` row; set exactly when answered), `updated_at`; server-only `answer_keys` (`m46_keys_valid`: at most 50 replay keys `<user id>:<key>`, newest last). |
| `portfolios` | `id`, learner, `title` (1–200), `visibility` (`learner_and_family`, `staff_only`), `status` (`open`, `archived`), `created_at`, `updated_at >= created_at`. Indexed by learner. |
| `portfolio_entries` | `id`, portfolio, `kind` (`media`, `observation`, `assignment_submission`, `credential`, `reflection`), `ref_id` (empty exactly for a reflection), `reflection` (nullable `text`; set exactly for a reflection; sealed under `tenant_data` with a `^v1:` CHECK; trimmed 1–4,000 in models), `outcome_ids` (≤ 10 distinct), `added_by_profile_id`, `added_by_role` (`learner`, `guardian`, `staff`), `added_at`. Indexed by portfolio. |
| `portfolio_exports` | `id`, portfolio, `format` (`pdf`, `zip`), `status` (`queued`, `ready`, `failed`, `expired`), `requested_by_profile_id`, `requested_at`, `ready_at` and `expires_at` (set exactly when `ready` or `expired`; ready not before requested; expiry after ready and within 7 days), `other_learners_excluded` (always true), server-only `storage_key` (nullable text, up to 512 characters, points to a ZIP in private object storage). Indexed by portfolio. |

`media_items` also has a server-only `storage_key` (nullable text, up to 512 characters) and `upload_state`
(`pending` or `stored`, default `stored`). Seeded metadata has a null key. A pending row must have a key, which
points to the signed upload target. Completion copies the object to a fresh key and verifies the copy before
switching the row to that key and `stored`. The upload object is discarded on completion attempts (D128).

The application role has `SELECT` on all five tables, `INSERT` and `UPDATE` on `learner_media_consents`, and
`INSERT` and column-level `UPDATE` on `media_items` (`upload_state`, `status`, `storage_key`) and
`portfolio_exports` (`status`, `ready_at`, `expires_at`, `storage_key`). It has no `DELETE` on these tables.

## Object storage (D126)

Files use a private S3-compatible bucket (`nexus-dev` in local SeaweedFS). Keys have the form
`t/<tenant id>/<module>/<object id>` and contain no file names or personal data. The backend credential is
installation-scoped and the storage module checks the tenant prefix for each object operation.

Anonymous requests are refused. The backend can sign a POST for an exact key, byte count and content type
for up to 15 minutes, or sign an attachment download for up to 5 minutes. Whoever holds a signed link can
use it until it expires. The calling route must check tenant access and item visibility before issuing a link.
The storage foundation exposes no routes and grants no access to provider staff.

## Library (M39 — `0054_library`)

All six tables enforce the `tenant_isolation` policy with forced RLS. Foreign keys to institutions, campuses,
profiles and library records include the tenant ID. Each table has an indexed tenant ID and a primary ID. The
recommendation ID is internal and supplies stable paging.

| Table | Columns and constraints |
|---|---|
| `catalogue_records` | Institution, kind, title, authors, checksum-validated ISBN, publisher, year, language, subjects, classification, summary, digital access (provider and external ID for an ebook or digital resource), source, confirming staff profile for ISBN lookup or AI photo records, creation and update times. |
| `library_copies` | Catalogue record, tenant-unique barcode, campus, shelf, status, acquisition date, nonnegative minor-unit price and its currency. |
| `loans` | Copy, borrower profile and kind, issuing staff profile, issue time, due date on or after the UTC issue date, 0–3 renewals, status, return time exactly when returned and at or after issue, tenant-unique client UUID, optional device ID. |
| `holds` | Catalogue record, borrower profile, placement time, queue position starting at one, status and ready-until time. A ready hold has a deadline after placement. |
| `library_fines` | Loan and matching borrower, reason, positive minor-unit amount, currency, status, invoice ID, desk receipt number, waiving staff profile and waiver reason. Invoiced fines require an invoice. Paid fines require exactly one payment reference. Waived fines require both waiver fields. |
| `reading_recommendations` | Borrower profile, catalogue record, reason, AI-generated flag (true), capability tier and creation time. Borrower and circulation staff access only. |

Loans and holds store the creating user and a server-only request key of up to 255 characters, unique per tenant
and user on each table. Action-key digests record return, renew and cancel replays without exposing keys on the wire.
The application role can read all six tables and can insert and update loans, holds and copies.

## Coaching and test prep (M40 — `0055_test_prep`, `0070_seal_tests_prep_practice`)

All nine tables have forced RLS with the `tenant_isolation` policy. Foreign keys to institutions, class groups,
online tests, learners, course spaces, question items, subjects, role profiles, outcomes and M40 records include
the tenant ID. Doubt and answer text, plan reasons and report comments are personal data (G-6, V-7).

| Table | Columns and constraints |
|---|---|
| `test_series` | ID, institution, academic code, name, target exam, status (`draft`, `active`, `completed`), and timestamps with update at or after creation. |
| `test_series_class_groups` | Series and class group, unique together. Each series has 1–50 ordered class groups. |
| `test_series_tests` | Series and online test, unique together. Each series has 1–100 ordered tests. |
| `test_ranks` | Internal paging ID, series, test, learner, signed score and positive maximum in hundredths, participants, rank from 1 to participants, percentile from 0 to 10,000 basis points, publish time and up to 20 section scores with distinct section IDs. Every score fits between the negative and positive maximum. |
| `doubts` | ID, learner, optional course space, question item and subject, text, 0–5 attachments, status (`open`, `ai_answered`, `answered`, `closed`), client UUID, optional device and creation time. |
| `doubt_answers` | ID, doubt, kind, text, AI flag, tier, sources, staff author, checking staff profile and creation time. An AI answer requires a tier and sources and may name its checker. A staff answer requires its author. |
| `weak_topic_plans` | ID, learner, series, AI flag (true), tier, creation time and status (`draft`, `shared`). Staff sharer and sharing time are set exactly when shared. |
| `weak_topic_plan_topics` | Plan, outcome, position, reason and suggested item count (1–50). Each plan has 1–10 ordered topics and each outcome can occur once per plan. |
| `parent_reports` | ID, learner, series, reporting period, nonnegative tests taken, optional average percentile and attendance (0–10,000 basis points), comment and status (`draft`, `sent`). The sender and sending time are set exactly when sent. |

Staff answer insertion stores a server-only `request_user_id` and `request_key` (1–255 characters, unique per
tenant and user). Server-only digests track close, verify and share. The application role has `SELECT` on every
table and `INSERT` on `doubt_answers`. It can update only the close, verify and share columns on their respective
tables, including setting a doubt's status to answered when a staff answer is added. Audits contain IDs only.

`doubts.text`, `doubt_answers.text` and nullable `parent_reports.teacher_comment` are `text` sealed under
the tenant's `tenant_data` key with validated `v1:` ciphertext CHECKs. Plaintext limits are 4,000, 8,000 and
2,000 characters respectively.

## Courses, sessions and packages (M41 — `0056_session_courses`, `0070_seal_tests_prep_practice`)

All seven tables enforce forced RLS with the `tenant_isolation` policy. References to institutions, programs,
learners, staff profiles, users, rooms, invoices, live sessions, media items and M41 records include the tenant ID.

| Table | Columns and constraints |
|---|---|
| `catalogue_courses` | Institution, academic code, name, optional program, delivery mode, session length (15–480 minutes), optional ordered ages (0–120), status and ordered timestamps. |
| `session_packs` | Course, name, sessions (1–200, at most 2 for trials), validity (1–730 days), nonnegative minor-unit price, three-letter currency, trial and active flags. |
| `pack_purchases` | Pack, learner, purchase timestamp, expiry date at or after the UTC purchase date, total and used counts, optional unique invoice and status. A purchase is exhausted exactly when every session is used. |
| `class_sessions` | Course, staff profile, kind, start and end in order, optional room and live session, capacity (1–500) and status. |
| `session_bookings` | Session, learner, purchase, status, deduction flag, optional preceding booking, tenant-unique client UUID, optional device and booking timestamp. A make-up cannot reference itself. Make-ups and institution-cancelled bookings cannot deduct a session. |
| `level_exams` | Course, learner, level (1–50), date, optional external board and examiner, and result. A credential UUID is allowed for pass, merit or distinction. The M45 reference has no foreign key yet. |
| `practice_feedback` | Learner, course, media item, AI flag (true), tier, feedback text, at most five focus points, and status. Sharing staff profile and time are present exactly when shared. Feedback text and focus points are excluded from audits and logs. |

`practice_feedback.feedback` and `practice_feedback.focus_points` are `text` sealed under `tenant_data`
with validated `v1:` ciphertext CHECKs. Feedback is 1–3,000 trimmed characters. The focus points are a
single sealed JSON list with up to five trimmed strings of 1–200 characters each.

Purchases and bookings store server-only request-key digests (columns bounded to 255 characters), unique per
tenant and user on each table. Cancellation stores its digest and user on the booking. The application role can
read all seven tables and insert purchases and bookings. It can update only the purchase count and status and the
booking status, deduction flag and cancellation replay fields. A tenant-scoped database function locks the
session row for seat counting.

## Higher-ed academics (M42 — `0058_higher_ed`)

All 12 tables enforce forced RLS using `tenant_isolation` for reads and writes. References to academic records,
learners, staff profiles and other M42 rows include the tenant ID. The migration makes the ID and tenant pair
on `year_levels` unique for this purpose. The effective year, academic year and period IDs are stored as calendar
contract identifiers without foreign keys.

| Table | Columns and constraints |
|---|---|
| `program_requirements` | Programme, name, category, credit system, minimum and optional maximum credits, and effective year. Maximum credits are at least the minimum. |
| `program_requirement_subjects` | Requirement and up to 200 distinct subjects in position order. |
| `registration_windows` | Programme, optional year level, academic year and optional period, opening and closing times, minimum and maximum credits, and status. Closing is after opening and maximum credits are at least the minimum. |
| `elective_registrations` | Window, learner, status, submitting client UUID and submission time. Staff profile and decision time are present exactly when confirmed or rejected. The server stores successful decision key digests. |
| `elective_registration_choices` | Registration and 1–20 distinct offerings with distinct priorities from 1 to 20. |
| `degree_audits` | Learner, programme, computation time, earned and required credits, optional GPA on a scale of 4, 5 or 10, and graduation eligibility. GPA cannot exceed its scale. Eligibility requires sufficient total credits and every requirement to be satisfied. |
| `degree_audit_requirements` | Audit and 1–50 distinct ordered requirements with earned and required credits. A requirement is satisfied when earned credits meet the requirement. |
| `theses` | Learner, title, stage, optional external examiner and originality signal ID, and creation and update times in order. |
| `thesis_supervisors` | Thesis and 1–3 distinct staff profiles in position order. |
| `thesis_milestones` | Thesis and up to 20 ordered milestones with names, due dates and optional completion dates. |
| `path_advice` | Learner, AI flag (true), capability tier, up to five warnings, status and creation time. Staff reviewer and review time are present exactly when reviewed. A server-only key digest records the review. |
| `path_advice_suggestions` | Advice and 1–10 ordered suggestions, each with a subject and reason. |

Credits are 0–600 in half-credit increments. Deferred checks enforce minimum child counts and reconcile
graduation eligibility at transaction end. The app can read all 12 tables and update only status, staff profile,
decision or review time, and replay digests on the two registrar write tables. Audits record IDs and omit
advice reasons and warnings.

## Online academy store (M43 — `0057_store`)

All nine tables have forced RLS with the `tenant_isolation` policy. References to institutions, role profiles, learners
and store rows include the tenant ID. Money uses `bigint` minor units and a three-letter currency.

| Table | Columns and constraints |
|---|---|
| `store_products` | Institution, kind, tenant-unique slug, title, description, copy source, price and optional higher comparison price, currency, billing interval and trial days for subscriptions, status, publisher and ordered timestamps. A published product requires a publisher and a draft has none. Archived products can retain their publisher. |
| `store_product_refs` | Product and 1–20 distinct target IDs in position order. The publish service checks references to course spaces for courses and subscriptions, to session packs for pack products, and to other store products for bundles. A bundle cannot reference itself. |
| `coupons` | Code, kind, either basis points or amount and currency, validity times, redemption count and optional limit, and active flag. Redemptions cannot exceed the limit. |
| `coupon_products` | Coupon and up to 50 distinct products in position order. No rows means all products. |
| `store_orders` | Optional buyer profile and learner, buyer e-mail, optional coupon and affiliate, subtotal, discount, tax and total, currency, status, provider and optional payment reference, payment and creation times. The total equals subtotal minus discount plus tax. A payment time is required exactly for paid, fulfilled and refunded orders. |
| `store_order_lines` | Order and 1–20 lines in position order, each with a product, unit price, quantity and bounded discount. Deferred constraints reconcile the lines to the order subtotal and discount. |
| `store_subscriptions` | Product, learner, status, ordered period times, cancellation flag, provider and optional external subscription ID. |
| `affiliates` | Name, code, commission rate in basis points, payout e-mail and status. |
| `affiliate_conversions` | Affiliate, one conversion per order, commission, currency and status. Refunds reverse the conversion in the same transaction as the order update. |

`nexus_app` can read all nine tables. It can update only the product status, publisher, update time and replay digests,
the coupon active flag and replay digests, the order status and replay digests, and the conversion status.
Buyer and payout e-mails follow the M12 e-mail check and are excluded from audits and logs. Store rows carry provider references.

## Surveys and feedback (M44 — `0059_surveys`, `0069_seal_live_surveys`)

Every table forces the `tenant_isolation` RLS policy. Institution, profile, person, class, course, and survey
foreign keys include the tenant ID. Answer references also include the survey ID to keep answers and questions
within the same survey. The application role reads every table and inserts only responses, answers, and
answered markers. The write transaction locks the survey through `m44_lock_survey`, a function limited to the
current tenant. Results are calculated from stored answers when requested. Free-text answers (`survey_answers.text`, type
`text` since `0069`) are sealed under the tenant's `tenant_data` key with a validated `v1:` ciphertext CHECK (per-question
`max_length` and trimming run on plaintext before sealing; anonymous rows add no person ID, key or blind index).

| Table | Columns and rules |
|---|---|
| `surveys` | Institution, title, kind, audience, anonymity, result minimum (3–50, at least 5 for anonymous and confidential surveys), open and close times, status, staff creator, and creation and update times. Faculty feedback requires a staff subject. Closing follows opening, and updates are at or after creation. |
| `survey_questions` | Survey, position (1–50), prompt, required flag, type, and the type-specific rating scale, distinct choice options, or text limit. Each survey has at least one question. |
| `survey_class_groups`, `survey_course_spaces` | Survey, position, and target class group or course space. Each list has at most 50 distinct targets. |
| `survey_result_viewers` | Unique survey and staff profile pairs allowed to see faculty results and themes. |
| `survey_responses` | Survey, client UUID, submission time, anonymity flag, optional respondent and device, and server-only replay metadata. Client UUIDs are unique per survey. Anonymous rows have a UTC midnight submission date, a ULID based on that date, and no respondent profile, device or request user ID. |
| `survey_answers` | Response, survey, question, and position (1–50). A response has at least one answer, with one answer per question. Each answer fills exactly one of rating, distinct option indexes or `text` (`text`, sealed `tenant_data` ciphertext, plaintext trimmed 0–2,000). |
| `survey_answered_markers` | Unique tenant, survey and person triples. The marker has no timestamp or reference to a response. |
| `theme_summaries`, `survey_themes` | Survey, optional question, AI flag and tier, summary, response count, and status. Publisher and publication time are required exactly when published. Each summary has 1–20 ordered themes with a label, mention count and sentiment. |

The response audit targets the survey. Anonymous responses use a system actor. Their replay keys are blind
indexes under the institution's tenant data key in OpenBao. Anonymous client UUID expiry after the retry window
is a later worker task (D120).

## Credentials and badges (M45 — `0060_credentials`)

All five tables force the `tenant_isolation` RLS policy. Foreign keys to institution records include the tenant ID.

| Table | Columns and rules |
|---|---|
| `credential_templates` | Institution, academic code, kind, name, description, criteria, up to 20 distinct outcome IDs in order, optional image asset, format, optional validity (1–600 months), status, creation and update times. |
| `issued_credentials` | Template and its institution, learner, issuing staff profile, format, UUID URN, issuer reference, salted SHA-256 recipient hash, issue and expiry times, status, revocation details and verification code. Verifiable formats require a public-key proof reference and a nonnegative status-list index unique within the tenant and institution. Expiry follows issuance. Revocation requires both a time and a reason. The stored signature and replay digests are internal. |
| `issued_credential_evidence` | Credential and M91 portfolio entry in positions 1–10, with distinct entries per credential. |
| `credential_hidden` | Unique tenant, learner and credential triples. The credential must belong to the learner. |
| `credential_verifications` | Globally unique code linked to the tenant's issued credential, result, kind, credential and institution names, issue date and optional expiry date. The public lookup projects these fields and checks the linked credential's expiry time. |

`nexus_app` can read all five tables, insert issued credentials, evidence, hidden entries and verifications, and
delete hidden entries. Updates are limited to credential status, revocation details and replay digests, and the
verification result. The owner-owned `nexus_public_credential_verification` definer function has a pinned search
path and grants execute to `nexus_app`. It returns the public fields for one code, with no tenant or learner fields.

## HR staff records (M47 — `0072_stage5_access`, `0073_staff_records`)

Migration `0072_stage5_access` adds the 54 Stage 5 permissions (M47–M51, M57–M59, M63, M71, M72, M87–M90); demo
seeding applies the exported Stage 5 system-role grants and module entitlements per institution type, as Stage 4's.
All three tables force the `tenant_isolation` RLS policy; every reference includes the tenant ID.

| Table | Columns and rules |
|---|---|
| `positions` | Institution, optional campus, academic code (unique per institution), title, department, employment type, headcount 1–500, filled count 0–headcount, status (`open`, `frozen`, `closed`), creation and update times. |
| `staff_employments` | Staff profile (one record per profile), optional position, employee number (unique per tenant), employment type, start, optional end (not before start) and probation end (within the dates), status (`onboarding`, `active`, `on_notice`, `left`), left reason iff `left` (which also needs an end date), optional line manager (not the same profile), and only the last 4 digits of the bank account and tax ID. Full bank, tax or identity numbers are never stored here (D140 rule 3). |
| `onboarding_tasks` | Employment, title, kind, optional owner staff profile and due date, completion time and completing staff profile (both or neither, not before creation), creation time. |

`nexus_app` can read all three tables and update them (status changes and task completion); rows are not created
through the API yet (the demo seed is NEX-456).

## HR recruitment (M47 — `0074_recruitment`)

All five tables force the `tenant_isolation` RLS policy; every reference includes the tenant ID. No date of birth,
gender, photo, religion, caste, disability or marital column exists (D140 rule 2).

| Table | Columns and rules |
|---|---|
| `job_posts` | Position, title, description (up to 5,000 characters), closing date, status (`draft`, `published`, `closed`), publish time iff not draft, up to 10 job-board channels (provider key and external ID only), AI-drafted flag. |
| `applicants` | Job post, full name, email, optional E.164 phone, source, stage, rejection reason iff `rejected`, optional CV metadata (file name, size, SHA-256; no storage key), retention date (`retain_until`). |
| `cv_screening_suggestions` | Applicant, always-AI flag, match band, 1–10 criterion and evidence reasons, bias-check result, decision (`pending`, `accepted`, `overridden`) with deciding staff profile and time together. A suggestion never changes a stage. |
| `interviews` | Applicant, time, 15–480 minutes, mode, 1–10 distinct panel staff profiles, status, up to 20 scores (only when `done`), recommendation iff `done`, and `notes` as sealed `v1:` ciphertext only (`tenant_data` key; re-keyed on tenant export and import). |
| `offers` | Applicant, position, start date, annual salary in minor units (at least 1) with currency, status, sent time iff not draft, response time iff accepted or declined and not before sending. |

`nexus_app` can read and update all five tables; rows are not created through the API yet (demo seed NEX-456).

## Staff attendance & leave (M49 — `0075_staff_attendance`)

All eight tables force the `tenant_isolation` RLS policy; every reference includes the tenant ID. Day counts are
`numeric` in half days (CHECK `x * 2 = trunc(x * 2)`).

| Table | Columns and rules |
|---|---|
| `shifts` | Institution, optional campus, name, `HH:MM` start and end (different), break 0–240 and grace 0–60 minutes, 1–7 distinct weekdays 1–7 (`m49_weekdays_valid`). |
| `shift_assignments` | Staff profile, shift, effective dates in order. |
| `staff_clock_events` | `client_id` (UUID, unique per tenant: offline replay), staff profile, `in` / `out`, time, method, device, recorder and manual reason only for `manual`, geofence result. |
| `staff_attendance_days` | Key tenant + staff profile + date; shift, status, first in / last out in order, worked 0–1,440 minutes, late minutes only when `late`. |
| `leave_types` | Code (unique per tenant), name, paid / document / sensitive / half-day / active flags. |
| `leave_policies` | Leave type, 1–5 distinct employment types, accrual, days per year and carry-forward 0–365. |
| `leave_balances` | Key tenant + staff profile + leave type + year; granted, carried forward, taken, pending and `available` = granted + carried forward − taken − pending (CHECK). |
| `staff_leave_requests` | Staff profile, leave type, `from` / `to` in order, half day only on one date, 0.5–365 days, `reason` as sealed `v1:` ciphertext only (`field_health` key, D175; re-keyed on tenant export and import), document metadata (file name, size, SHA-256), status, decider and time iff approved / rejected, note required when rejected. |

`nexus_app` can read and update all eight tables and insert clock events and leave requests (writes: NEX-465).

## Payroll (M48 — `0076_payroll`)

`payroll_rule_packs` is global (statutory rules per country, no tenant, D176): `nexus_app` can only read it. The other
three tables force the `tenant_isolation` RLS policy and reference tenant rows by tenant-bound keys.

| Table | Columns and rules |
|---|---|
| `payroll_rule_packs` | Country, version (unique per country), effective dates in order, source, demo flag, 1–50 pay components. |
| `salary_structures` | Staff employment, rule pack, currency, effective date, 1–50 lines (component with an amount or a percent). |
| `pay_runs` | Institution, period start and end in one month, pay date not before the period end, currency, status, staff count, totals in minor units with net = gross − deductions (CHECK), approver and time iff approved or paid. |
| `payslips` | Pay run and staff employment (one slip each), 1–60 lines, gross / deductions / net with net = gross − deductions, paid and loss-of-pay days 0–31 in halves, bank account last 4 digits only (D140 rule 3), contract `file` id, server-only `storage_key` (`t/<tenant>/m48/obj_…`, never returned; signed links only), publish time. |

`nexus_app` can read and update the three tenant tables (pay run writes: NEX-466). `0077` adds `uq_payslips_ref_tenant`
(`id`, `tenant_id`) so an anomaly flag's payslip stays in its tenant.

## Payroll outputs (M48 — `0077_payroll_outputs`)

Forced `tenant_isolation` RLS; tenant rows referenced by tenant-bound keys (the rule pack is global, D176). Files are
produced for a person to download and submit (D140 rules 1 and 5); no storage key yet.

| Table | Columns and rules |
|---|---|
| `statutory_filings` | Institution, country, kind key, rule pack, period in order, 1–12 distinct pay run ids, status, contract `file` id iff past draft, submitter and time iff submitted / accepted / rejected, external reference only once submitted, rejection note iff rejected. |
| `bank_payment_files` | Pay run, provider key, format (`csv`, `fixed_width`, `xml`), currency, 1–100,000 lines, total ≥ 1 (minor units), SHA-256, `file` id, status, downloader and time iff downloaded or confirmed paid. |
| `payroll_anomaly_flags` | Pay run, optional payslip, `ai_generated` always true, kind, severity, 1–6 field reasons, resolution, resolver and time iff resolved (not before creation), `resolution_note` `v1:` ciphertext only (`tenant_data`; V-2, V-7), required when dismissed. |

`nexus_app` can read and update the three tables; a person decides a flag (NEX-443), filings and bank files are
not generated yet.

## Appraisal and professional development (M50 — `0078_appraisal`)

All seven tables have forced `tenant_isolation` RLS, tenant-bound foreign keys and ordered creation and update
timestamps. The API reads them under the caller's tenant context. `nexus_app` has SELECT and UPDATE grants on
all seven and INSERT grants on `staff_goals` and `staff_observations` for the later write routes.

| Table | Columns and rules |
|---|---|
| `appraisal_cycles` | Institution, name, start and end dates, self and manager review deadlines inside the cycle and in order, and planned, open or closed status. |
| `staff_goals` | Staff employment, optional cycle, title, optional due date and goal status. |
| `staff_observations` | Distinct observed and observer staff profiles, optional class group, time, focus, up to 20 criteria scored 1–4, sealed comments and sharing status. Share and acknowledgement times follow the status and occur in order. The service checks criteria for uniqueness. |
| `appraisal_reviews` | One per cycle and staff employment, reviewer staff profile, sealed self and manager comments, optional rating 1–5 required at completion, status and ordered completion and sign-off times. |
| `pd_courses` | Title, provider, delivery mode, 1–1,000 hours and optional start and end dates in order. |
| `staff_certifications` | Staff profile, name, issuer, issue date, optional later expiry, optional PD course and opaque certificate file ID. |
| `appraisal_ai_suggestions` | Always marked AI-generated, with an observation link for summaries or a review link for PD suggestions, sealed text, up to five distinct PD course IDs for PD suggestions, 1–10 reasons and human decision status. A decided suggestion records who decided and when. |

Observation comments, both review comment columns and AI suggestion text store `v1:` ciphertext under
`tenant_data` and are registered for re-keying during tenant export and import (D177).

## Substitute and cover (M51 — `0079_cover`)

All four tables use forced `tenant_isolation` row-level security, tenant-bound foreign keys and ordered creation
and update timestamps. The `nexus_app` role can select and update all four tables and insert cover assignments.
The optional M49 leave link uses a unique index on `staff_leave_requests (id, tenant_id)`.

| Table | Columns and rules |
|---|---|
| `cover_requests` | Institution, absent staff profile, optional staff leave request, date, status and 1–12 periods with unique timetable slot IDs and increasing start and end times. Periods contain timetable, class and optional subject IDs. Absence reasons are excluded. |
| `cover_proposals` | Request, timetable slot, proposed staff profile, AI marker, rank 1–5, reasons with distinct codes and decision. A decision records the deciding staff profile and time. An override also records the chosen staff profile. |
| `cover_assignments` | Request, timetable slot, substitute and assigning staff profiles, source, status and optional notification time. A proposal-sourced assignment requires its proposal ID. A partial unique index permits one assigned or completed duty per request and slot. |
| `cover_fairness_rules` | Institution, weekly and daily limits, protected free periods, up to 200 distinct staff exclusions, active flag and effective date. A partial unique index permits one active rule per institution. |

The API computes weekly cover loads from assigned and completed duties by staff profile and the Monday of the
request date. It sums the durations of the matching request periods (D179).

## Inventory and assets (M57 — `0080_inventory`)

All five tables use forced `tenant_isolation` row-level security and tenant-bound foreign keys. The `nexus_app`
role has SELECT on all five tables. It also has INSERT on movements, INSERT and UPDATE on levels, and UPDATE on
assets for the future write routes. Codes, SKUs, tags and movement client IDs are unique within each tenant.

| Table | Columns and rules |
|---|---|
| `inventory_stores` | Institution, name, store code, optional custodian profile, active flag and timestamps. |
| `stock_items` | SKU, name, unit, nonnegative reorder level and quantity, nonnegative minor-unit cost, currency, active flag and timestamps. |
| `stock_movements` | Append-only store and item ledger with replay UUID, kind, signed quantity, optional counterpart store and staff recipient, reason, recorder and timestamps. Transfers require a distinct counterpart store. Only adjustments and count corrections allow negative quantities and require a reason. |
| `stock_levels` | Tenant, store and item composite key with nonnegative on-hand balance. The API compares the balance with the current item reorder level on read. |
| `assets` | Institution, asset tag, name, category, optional location and custodian, purchase date and cost, currency, depreciation method, useful life, residual value, status, optional disposal date, opaque photo file ID and timestamps. |

The API computes straight-line depreciation using whole months as of the institution date or earlier disposal date.
It caps the month count at the useful life and rounds half up in minor units (D180).

### Stock counts, asset audits and reorder suggestions (M57 — `0081_inventory_audits`)

All five tables use forced `tenant_isolation` row-level security and tenant-bound references. The `nexus_app`
role has SELECT on all five. It has INSERT and UPDATE on counts, INSERT on count lines and UPDATE on reorder
suggestions for the future write routes.

| Table | Columns and rules |
|---|---|
| `stock_counts` | Store, scheduled date, status, workflow timestamps and staff profile references. Submission and approval fields are required at the corresponding stages, the approver must differ from the submitter, and workflow timestamps are chronological. |
| `stock_count_lines` | Append-only count and item pair, tenant-unique replay UUID, expected and counted quantities, variance, note, recorder and timestamps. Each item has one line per count. Variance is counted minus expected and requires a note when nonzero. |
| `asset_audits` | Institution, status, start and close dates, and timestamps. A closed audit has a close date on or after its start date. |
| `asset_audit_lines` | One line per audit and asset, with result, moved location, note, opaque photo file ID, checker and check time. A moved asset requires a location. A missing or damaged asset requires a note. |
| `stock_reorder_suggestions` | Store, item, suggested quantity, creation time and one to five trimmed reasons checked by `m57_reasons_ok(text[])`. A human decision records a decider and timestamp, and an edited decision also records a quantity. |

### Vendors, requisitions, quotes and quote comparisons (M58 — `0082_procurement`)

The four procurement tables use forced `tenant_isolation` row-level security. Foreign keys for related records
include the tenant. The `nexus_app` role has SELECT on all four, INSERT and UPDATE on requisitions, INSERT on
quotes and UPDATE on comparisons. The write grants support NEX-472.

| Table | Columns and rules |
|---|---|
| `vendors` | Tenant-unique code, name, optional business contact details, masked tax and bank last-four values, optional e-invoice provider key and external reference, and active or blocked status. |
| `purchase_requisitions` | Institution, tenant-unique number, requester, purpose, currency, status, submission and decision fields, and 1–50 JSONB lines. Approval and rejection require a different staff member to decide. Rejection requires a note. |
| `vendor_quotes` | Requisition, vendor, reference, validity date, receipt timestamp, nonnegative total in minor units, and 1–50 JSONB lines. The currency matches the requisition. An optional file ID is opaque. |
| `procurement_quote_comparisons` | Requisition, AI-generated flag, 2–10 distinct ranked quote IDs, recommended quote first, 1–5 reasons, creation timestamp and human decision fields. An override selects a ranked alternative from the same requisition. |

### Purchase orders, receipts, invoices and three-way matches (M58 — `0083_procurement_orders`)

All four tables use forced `tenant_isolation` row-level security and tenant-bound foreign keys. The
`nexus_app` role has SELECT and INSERT on all four and UPDATE on purchase orders and invoices.
Receipts and match snapshots are append-only for the app role. No table grants DELETE to that role.

| Table | Columns and rules |
|---|---|
| `purchase_orders` | Institution, tenant-unique order number, requisition, vendor, optional quote, currency, status and 1–50 JSONB lines. The quote must belong to the same requisition and vendor. The currency must match the requisition. The total equals the sum of quantity × unit price. Issuer and issuance time are present together. Cancellation requires a reason. |
| `goods_receipts` | Order, inventory store, receiver, receipt time, creation time at or after receipt and 1–50 JSONB lines. The optional delivery-note file ID is opaque. |
| `vendor_invoices` | Order, vendor and currency tied to that order, invoice number, invoice and due dates, subtotal, tax, total and status. Approved and paid invoices carry approval details. Rejected invoices carry a rejection note. The optional file ID is opaque. |
| `purchase_three_way_matches` | Snapshot keyed by tenant and invoice and bound to the same order as the invoice. Stores currency, ordered, received and invoiced amounts, 1–50 JSONB lines, result and computation time. A match requires equal ordered and invoiced amounts. |

## Demo data

The seed writes the Stage 3 mock fixtures for M08, M09, M12–M24 and M86 and the next academic year's calendar for
each tenant (NEX-195, D85). It reads the M29–M46 and M91 fixtures from the `stage4` part of
`demo_fixtures.json` version 20 (NEX-298, NEX-324, NEX-325, NEX-347, D122, D136, D138). The Stage 4 tables are written after Stage 3 and deleted
first on reset, in child-first order. The Stage 4 seed adds M91's guardian media-sharing grants to `consents`
before loading its learner media consent rows. The core reset clears those grants from `consents` after the Stage 4
rows are removed.

| Module | Seeded tables |
|---|---|
| M29 | `outcome_frameworks`, `outcomes`, `outcome_mappings`, `syllabus_units`, `lesson_plans`, `coverage_entries` |
| M30 | `course_spaces`, `course_modules`, `course_items`, `course_progress`, `discussion_threads`, `discussion_posts` |
| M31 | `content_assets`, `content_items`, `content_attempts` |
| M32 | `assignments`, `assignment_submissions`, `submission_feedback`, `ai_marking_suggestions`, `peer_reviews`, `originality_signals` |
| M33 | `question_banks`, `question_items`, `online_tests`, `test_attempts`, `test_responses`, `item_statistics` |
| M34 | `proctoring_settings`, `proctoring_sessions`, `recording_segments`, `proctoring_flags` |
| M35 | `mastery_records`, `learning_paths`, `tutor_settings`, `tutor_sessions`, `tutor_messages` |
| M36 | `live_sessions`, `live_joins`, `live_recordings`, `live_summaries` |
| M37 | `diary_entries`, `observations`, `milestone_progress`, `pickup_checks`, `ratio_snapshots`, `day_summaries` |
| M38 | `support_plans`, `support_goals`, `support_accommodations`, `support_sessions`, `support_goal_progress` |
| M39 | `catalogue_records`, `library_copies`, `loans`, `holds`, `library_fines`, `reading_recommendations` |
| M40 | `test_series`, `test_series_class_groups`, `test_series_tests`, `test_ranks`, `doubts`, `doubt_answers`, `weak_topic_plans`, `weak_topic_plan_topics` |
| M41 | `catalogue_courses`, `session_packs`, `pack_purchases`, `class_sessions`, `session_bookings`, `level_exams`, `practice_feedback` |
| M42 | `program_requirements`, `program_requirement_subjects`, `registration_windows`, `elective_registrations`, `elective_registration_choices`, `degree_audits`, `degree_audit_requirements`, `theses`, `thesis_supervisors`, `thesis_milestones`, `path_advice`, `path_advice_suggestions` |
| M43 | `store_products`, `store_product_refs`, `coupons`, `coupon_products`, `affiliates`, `store_orders`, `store_order_lines`, `store_subscriptions`, `affiliate_conversions` |
| M44 | `surveys`, `survey_questions`, `survey_class_groups`, `survey_course_spaces`, `survey_result_viewers`, `survey_responses`, `survey_answers` |
| M45 | `credential_templates`, `issued_credentials`, `issued_credential_evidence`, `credential_hidden`, `credential_verifications` |
| M46 | `engagement_snapshots`, `risk_scores`, `interventions` |
| M91 | `learner_media_consents`, `media_items`, `portfolios`, `portfolio_entries` |

Anonymous demo responses keep the submission day and have no respondent or device. Survey results are calculated
from the answers when read. Demo credentials carry public proof references with a null stored signature. Harmony's
practice audio recordings are seeded into `media_items` without file bytes (as the other demo media), and each M46
tenant includes a current risk score valid until its 2026–27 academic year ends (D138).
The configured key service seals every seeded column listed in `ENCRYPTED_COLUMNS` and creates missing tenant keys.
The shared test database starts with empty Stage 3 and Stage 4 tables.

`uv run --project backend nexus-seed [--reset]` loads the five demo tenants (D16), their audit chains, identities, roles and module switches from
`backend/src/nexus/seed/demo_fixtures.json`, exported from the frontend mocks with
`pnpm --dir frontend --filter @nexus/mocks export:fixtures` (a mocks test fails when the file is stale). Upsert by
id; each tenant is written inside its own tenant context. `--reset` only with `NEXUS_ENVIRONMENT=dev`.

## Nexus Control database (`nexus_control`, `backend/control_migrations/`, D55)

Our own provider database, separate from every institution database (D22, V-1). Migrations `c0001`–`c0021`; the
owner role migrates and seeds (`uv run --project backend nexus-control-db`); the Control API runs as **`control_app`**,
which gets `SELECT` on what it shows and only the `INSERT` / column `UPDATE` grants listed below. No table holds
learner, family, health or ID data: the schema walk in `tests/security/test_control_no_access.py` fails on any such
column. The only personal data are staff, account contacts and the documented D60 command exceptions.

| Area (migrations) | Tables | Writes allowed to `control_app` and key rules |
|---|---|---|
| Staff & sessions (`c0001`, `c0002`; P13) | `staff_users`, `role_permissions`, `staff_sessions` | `UPDATE (last_sign_in_at)`; sessions `INSERT` + `UPDATE (revoked_at)`, token stored as a hash only |
| Accounts & CRM (`c0003`; P01) | `accounts`, `account_contacts`, `account_notes`, `contracts`, `opportunities`, `account_health` | notes `INSERT`; `accounts` `UPDATE (tenant_ids, region, delivery_model)` for provisioning and moves |
| Commercial & billing (`c0004`, `c0009`, `c0021`; P02, P03, P11) | `catalogue_items`, `quotes`, `subscriptions`, `invoices`, `credit_notes`, `payments`, `payment_links`, `dunning_states`, `usage_records`, `billing_webhook_events` | quote / subscription `UPDATE (status)`; invoices `INSERT` + `UPDATE (status, paid_at)`; payments `INSERT` + `UPDATE (lago_synced)`; payment links `INSERT` + `UPDATE (status)`; webhook events `INSERT` (dedupe by event id); money = minor units + currency |
| Licences (`c0005`; P05) | `licences` | column `UPDATE` of issue and expiry dates, state and signing fields only; signed in OpenBao, no key stored |
| Fleet & agents (`c0006`; P06) | `deployments`, `health_signals`, `deployment_agent_tokens` | `UPDATE (version, health, last_check_in_at, telemetry_enabled)`; health signals `INSERT` / `UPDATE` (counts and timings only); agent tokens stored as SHA-256 |
| Releases (`c0007`, `c0008`, `c0016`; P07) | `releases`, `rollouts` | `UPDATE (status, signed, published_at)` and `(status, started_at)`; `releases.signed_manifest` is internal and must verify before publishing |
| Support (`c0010`; P09) | `tickets`, `ticket_replies`, `sla_policies`, `kb_articles` | replies `INSERT`; tickets `UPDATE (status, assignee_staff_id, resolved_at)` |
| Extensions, projects, sandboxes (`c0011`; P08, P15, P17) | `extensions`, `extension_compatibility`, `implementation_projects`, `sandboxes` | read only |
| Partners & analytics (`c0012`; P12, P16) | `partners`, `deal_registrations`, `commissions`, `business_metrics` | read only; partners see only their accounts' rows |
| Trust (`c0013`; P14) | `sub_processors`, `certifications`, `security_incidents`, `dpa_records` | read only; breach deadline set iff personal data affected (CHECK) |
| Provisioning, offboarding, moves (`c0014`, `c0018`–`c0020`; P04, P18) | `provisioning_jobs`, `offboarding_jobs`, `shred_certificates`, `portability_jobs` | jobs `INSERT` + column `UPDATE` of steps, status and their command; step names, order and status checked by `control_job_steps_valid` (CHECK); two different approvers before key destruction (CHECK); shred certificates `INSERT` only, 88-character Ed25519 signature |
| Commands (`c0015`, `c0017`; D60, D63) | `deployment_commands` | `INSERT` + `UPDATE (status, delivered_at, finished_at, result)` — never the signed `payload` or `signature`; lifetime ≤ 24 h (CHECK); `result` ≤ 4 KB; overdue rows become `expired` and fail the step that waited (NEX-139) |
| Access broker (`c0017`; P10) | `broker_requests`, `broker_sessions`, `break_glass_cases` | requests `INSERT` + `UPDATE (status, decided_at)`; never `M83` in scope (CHECK); sessions and break-glass read only |

The demo rows come from `backend/src/nexus/control/control_fixtures.json` (exported from the frontend mocks; fixtures
version checked on seed).
