# Stage 6 Security Review (NEX-650)

> State as of: 2026-12-20. Covers M52–M56, M60–M62, M64–M70 and M85, migrations `0099`–`0116`.
> Builder: Codex. The ORM `__tablename__` declarations count 118 tables; all are tenant tables.
> Release evidence and outstanding checks are in `STAGE-6-RELEASE.md` (git tag `docs-archive-stage7`). Findings require Owner decisions and separate tasks.

## Vault & boundary rules (V-1 – V-7)

Test paths below are relative to `backend/tests/`. Static evidence is recorded here. All named test references were checked against existing test files. The database-required full run completed with one M31 storage failure, which subsequently passed on retry; no security test failure was reported. The run result is in the release checklist.

| Rule | What Stage 6 adds | Automated gate | Result |
|---|---|---|---|
| **V-1** Zero standing access | All 118 ORM tables have tenant isolation and forced RLS in `0100`–`0115`. `0099` adds the permission catalogue only; `0116` changes roll-call constraints only. Routes use module entitlement guards with permission checks in dependencies or scoped service checks where permissions are alternatives. | `security/test_no_access.py::test_V1_every_tenant_table_has_forced_rls`, `test_V1_cross_tenant_rows_are_invisible_on_every_table`, `test_V1_disabled_module_is_closed_even_to_the_owner_and_a_grant`; `db/m60/test_visitors.py::test_role_gates_and_module_disabled` | Static pass, run in release checklist |
| **V-2** Key custody & crypto-shred | Sealed fields use `field_health` or `tenant_data`; ciphertext guards and export registry align. Plain personal notes remain (inventory below). | `security/test_no_access.py::test_V2_destroyed_tenant_key_makes_data_unreadable`, `test_V2_vault_and_health_modules_are_blocked_from_ai`, `test_V2_ai_settings_never_unblock_vault_or_health`; `db/test_seed_stage6.py::test_stage6_seed_round_trips_and_matches_the_api`, `db/test_seed_stage6b.py::test_stage6b_seed_round_trips_and_matches_api` | Findings |
| **V-3** Approved access grants | Existing scoped, time-limited and audited grant boundary. | `security/test_no_access.py::test_V3_grant_is_scoped_audited_and_ends`, `test_V3_grant_longer_than_72_hours_is_impossible` | Static pass, run in release checklist |
| **V-4** Operate without reading | Seed review NEX-643/644 records counts only, M70 review NEX-641 records metadata-only donation audits and generic errors. Global log test covers the established boundary; module-wide log/telemetry coverage still needs proof. | `security/test_no_access.py::test_V4_logs_carry_no_personal_data`; `db/m61/test_health.py::test_reads`, `db/m62/test_wellbeing.py::test_read_guards` | Coverage finding |
| **V-5** Break-glass & four-eyes | Existing grant mechanism; emergency broadcasts and stored AI outputs have human decision controls (see AI table). | `security/test_no_access.py::test_V5_break_glass_needs_two_people_and_the_institution_sees_it`; `db/m85/test_emergency_writes.py::test_draft_broadcast_and_permission_guards` | Static pass, run in release checklist |
| **V-6** Self-hosted & request safety | Provider references, signed file flows, device/client replay and append-only ledgers; install test remains an Owner item. | `security/test_no_access.py::test_V6_install_publishes_only_loopback_ports_and_never_vault`; `db/m61/test_health_files.py::test_upload`, `db/m66/test_trips_files.py::test_upload`, `db/m67/test_placement_files.py::test_file_actor_and_application`, `db/m69/test_international_files.py::test_evidence` | Replay findings below |
| **V-7** Control metadata only | Campus routes guarded; existing allow-list for public/auth/health routes unchanged. The app route walk found 287 operations, zero unguarded and zero wrong-module guards. 180 have named permission dependencies; 107 have module-only dependencies (see below). | `security/test_no_access.py::test_V7_no_route_serves_tenant_records_without_a_tenant_guard`; `parity/test_route_parity.py::test_mock_routes_match_campus_api` | Static route walk pass; permission checks within the 107 module-only operations need full review |

## D192 / D208 rule 3 checks

| Rule | Database / service evidence | Automated gate | Result |
|---|---|---|---|
| Append-only gate log, pickups, muster, reunification | `0100` and `0101` reject UPDATE, DELETE, TRUNCATE on gate log, broadcasts, muster, reunifications and crisis log. Pickup verification reuses M37 pickup_checks: migration 0050 grants SELECT only, and 0066 seals refused_reason. Migration 0119 adds row and truncate triggers to enforce append-only pickup checks. | `db/m60/test_visitors.py::test_db_append_only_no_delete_rls_and_checks`, `db/m85/test_emergency.py::test_tenant_isolation_and_database_permissions`, `db/m85/test_emergency_writes.py::test_emergency_and_guardian_release`, `db/m37/test_early_years.py::test_db_checks_grants_and_isolation` | Hardened in NEX-654 (0119) |
| Append-only boarding, roll calls, ledger, points, match contributions, safeguarding chronology | `0103`, `0104`, `0107`–`0111` triggers reject UPDATE/DELETE/TRUNCATE on relevant tables; `0116` retains triggers. | `db/m52/test_transport.py::test_database_privileges`, `db/m53/test_hostel.py::test_privileges`, `db/m56/test_wallet.py::test_database_grants`, `db/m64/test_activities.py::test_grants`, `db/m65/test_sports.py::test_privileges`, `db/m66/test_trips.py::test_grants`, `db/m62/test_wellbeing.py::test_privileges` | Static pass |
| L3 M60/M85/M52/M54/M56 | Migrations constrain tenant + client UUID; device recorded separately. M52 boarding, M54 till and M56 taps check device mismatch. NEX-654 checks both staff and device ids in M60 record_gate_entry and M85 _saved. Null matches null. | `db/m60/test_visitor_writes.py::test_gate_log_l3_replay_and_correction`, `db/m85/test_emergency_writes.py::test_emergency_and_guardian_release`, `db/m52/test_transport_trips.py::test_trips`, `db/m54/test_canteen_till.py::test_cash_and_replay`, `db/m56/test_wallet_writes.py::test_card_and_tap` | Hardened in NEX-654 |
| M61/M62 sealed text and audited restricted reads; AI blocked | `0102`, `0103` ciphertext constraints; registry and seed assertions. | `db/m61/test_health.py::test_reads`, `db/m62/test_wellbeing.py::test_read_guards`, `security/test_no_access.py::test_V2_vault_and_health_modules_are_blocked_from_ai` | Review remaining plaintext below |
| Minor-unit money, currency, calculated wallet balance | `0104` ledger posting trigger, reversal fields; `0105`, `0106` integer money, currency. | `db/m56/test_wallet.py::test_posting_constraints`, `test_posting_order`, `db/m54/test_canteen.py::test_sale_checks`, `db/m54/test_canteen_till.py::test_wallet_and_allergy` | Static pass |
| M52 vehicle location only | `0107` vehicle_positions references trip and vehicle; boarding events reference learner but contain no coordinates. | `db/m52/test_transport.py::test_guardian_scope`, `test_database_checks` | Static pass |
| Identity documents last four and file references | `0100` visitor kind and last4 pair; photo file id. `0114` passport and visa last4, file IDs. | `db/m60/test_visitors.py::test_db_append_only_no_delete_rls_and_checks`, `db/m69/test_international.py::test_reads`, `db/m69/test_international_files.py::test_evidence` | Static pass |
| M66 consent per guardian and version | `0111` trip consent history and composite version references; append-only consent/withdrawal. | `db/m66/test_trips.py::test_trip_version_constraints`, `db/m66/test_trips_family.py::test_guardian_consent_and_wallet` | Static pass |
| M62 switch off by default (D203) | `0103` tenant settings and PIA requirement; missing row off (NEX-646). | `db/m62/test_wellbeing_writes.py::test_risk_switch_replay`, `db/m62/test_wellbeing.py::test_read_guards` | Static pass |
| Provider neutrality, M68 employer links deferred D204 | Reference-only payments and gift records; `0113` employer reviews stored by staff, no external link table. | `db/m70/test_alumni_giving.py::test_giving`, `db/m68/test_internships_writes.py::test_staff_writes`, `db/m68/test_internships.py::test_grants` | Static pass; live employer workflow deferred |

## V-2: sealed Stage 6 columns

The inventory includes scalar string/text and text-array fields from the Stage 6 ORM declarations, including codes and business identifiers for completeness; excludes technical primary/foreign/client/device IDs, timestamps and numeric fields. Each row names the table, columns, subject and protection. Sealing is looked up by the exact `(table, column)` in `ENCRYPTED_COLUMNS`. A static comparison of the 16 modules' ORM declarations found 118 tables, no missing non-ID string/text/array fields and no inventory entries outside the model text types; the 32 sealed field pairs match ENCRYPTED_COLUMNS exactly. Counts follow the table. A finding identifies free-text personal notes (including fields that can repeat sensitive context); names and contact fields are separately identified as structured personal data.

| Module / table | Columns | Who or what it is about | Key / plain |
|---|---|---|---|
| M52 / `transport_routes` | `code`, `name`, `direction` | transport route, vehicle or passenger | Plain |
| M52 / `transport_route_stops` | `name`, `scheduled_time` | transport route, vehicle or passenger | Plain |
| M52 / `vehicles` | `plate`, `kind`, `tracker_provider` | transport route, vehicle or passenger | Plain |
| M52 / `transport_trips` | `status` | transport route, vehicle or passenger | Plain |
| M52 / `boarding_scans` | `event`, `method` | transport route, vehicle or passenger | Plain |
| M52 / `delay_alerts` | `message` | trip passengers (if named) | Plain — finding |
| M52 / `route_suggestions` | `kind`, `summary`, `reasons`, `decision` | transport route, vehicle or passenger | Plain |
| M53 / `hostel_blocks` | `name`, `gender` | hostel / boarder | Plain |
| M53 / `hostel_rooms` | `number` | hostel / boarder | Plain |
| M53 / `bed_allocations` | `status` | hostel / boarder | Plain |
| M53 / `bed_allocations` | `ended_reason` | boarder | Plain — finding |
| M53 / `roll_calls` | `kind` | hostel / boarder | Plain |
| M53 / `roll_call_marks` | `status` | hostel / boarder | Plain |
| M53 / `out_passes` | `reason` | hostel / boarder | field_health |
| M53 / `out_passes` | `collector_kind`, `status` | hostel / boarder | Plain |
| M53 / `mess_subscriptions` | `services`, `diet_tags` | hostel / boarder | Plain |
| M53 / `allocation_suggestions` | `reasons` | boarder (if personalised) | Plain — finding |
| M53 / `allocation_suggestions` | `decision` | hostel / boarder | Plain |
| M54 / `menu_items` | `name`, `category`, `currency`, `allergen_tags`, `diet_tags` | canteen / purchaser | Plain |
| M54 / `daily_menus` | `service` | canteen / purchaser | Plain |
| M54 / `meal_plans` | `name` | learner (if personalised) | Plain — finding |
| M54 / `meal_plans` | `services`, `currency`, `status` | canteen / purchaser | Plain |
| M54 / `pre_orders` | `status` | canteen / purchaser | Plain |
| M54 / `pos_sales` | `buyer_kind`, `currency`, `payment` | canteen / purchaser | Plain |
| M54 / `pos_sales` | `override_reason` | canteen / purchaser | field_health |
| M54 / `demand_forecasts` | `reasons`, `decision` | canteen / purchaser | Plain |
| M55 / `shop_products` | `name`, `category`, `grade_levels` | store / purchaser | Plain |
| M55 / `shop_variants` | `label`, `sku`, `currency` | store / purchaser | Plain |
| M55 / `shop_orders` | `currency`, `status`, `payment`, `provider_reference` | store / purchaser | Plain |
| M55 / `shop_sales` | `kind`, `currency`, `payment` | store / purchaser | Plain |
| M55 / `restock_suggestions` | `reasons`, `decision` | store / purchaser | Plain |
| M56 / `campus_cards` | `holder_kind`, `card_number_last4`, `form`, `status` | wallet / card holder | Plain |
| M56 / `wallets` | `holder_kind`, `currency`, `status` | wallet / card holder | Plain |
| M56 / `wallet_entries` | `kind`, `currency`, `source_module` | wallet / card holder | Plain |
| M56 / `top_ups` | `currency`, `provider`, `provider_reference`, `status` | wallet / card holder | Plain |
| M56 / `spending_limits` | `currency`, `blocked_categories` | wallet / card holder | Plain |
| M56 / `access_taps` | `result` | wallet / card holder | Plain |
| M56 / `access_taps` | `denied_reason` | card holder | Plain — finding |
| M60 / `visitor_passes` | `visitor_name`, `visitor_phone`, `organisation`, `kind`, `status`, `id_document_kind`, `id_document_last4`, `badge_number` | visitor, staff, learner or gate | Plain |
| M60 / `visitor_passes` | `purpose` | visitor / host | Plain — finding |
| M60 / `visitor_passes` | `denied_reason` | visitor, staff, learner or gate | tenant_data |
| M60 / `gate_log_entries` | `direction`, `subject_kind`, `vehicle_plate`, `method` | visitor, staff, learner or gate | Plain |
| M60 / `gate_restrictions` | `kind`, `subject_name` | visitor, staff, learner or gate | Plain |
| M60 / `gate_restrictions` | `note` | visitor, staff, learner or gate | tenant_data |
| M61 / `health_files` | `purpose`, `content_type`, `sha256`, `object_key` | patient / health file | Plain |
| M61 / `clinic_visits` | `patient_kind`, `outcome` | patient / health file | Plain |
| M61 / `clinic_visits` | `complaint`, `assessment` | patient / health file | field_health |
| M61 / `medication_orders` | `name`, `dose`, `instructions`, `stored_at` | patient / health file | field_health |
| M61 / `medication_orders` | `route`, `schedule` | patient / health file | Plain |
| M61 / `medication_administrations` | `outcome` | patient / health file | Plain |
| M61 / `medication_administrations` | `note` | patient / health file | field_health |
| M61 / `immunisations` | `vaccine` | patient / health file | field_health |
| M61 / `immunisations` | `source` | patient / health file | Plain |
| M61 / `allergies` | `allergen`, `reaction` | patient / health file | field_health |
| M61 / `allergies` | `allergen_tags`, `severity` | patient / health file | Plain |
| M61 / `health_incidents` | `place`, `description` | patient / health file | field_health |
| M61 / `health_incidents` | `injury` | patient (if arbitrary) | Plain — finding |
| M62 / `safeguarding_cases` | `category`, `level`, `status`, `external_reference_last4` | learner / safeguarding subject | Plain |
| M62 / `behaviour_points` | `kind`, `category` | learner / safeguarding subject | Plain |
| M62 / `behaviour_points` | `note` | learner / safeguarding subject | field_health |
| M62 / `behaviour_incidents` | `place`, `narrative`, `action_taken` | learner / safeguarding subject | field_health |
| M62 / `behaviour_incidents` | `severity` | learner / safeguarding subject | Plain |
| M62 / `counselling_sessions` | `mode` | learner / safeguarding subject | Plain |
| M62 / `counselling_sessions` | `notes` | learner / safeguarding subject | field_health |
| M62 / `safeguarding_chronology_entries` | `kind` | learner / safeguarding subject | Plain |
| M62 / `safeguarding_chronology_entries` | `text` | learner / safeguarding subject | field_health |
| M62 / `risk_signals` | `level`, `decision` | learner / safeguarding subject | Plain |
| M62 / `risk_signals` | `reasons` | learner / safeguarding subject | field_health |
| M64 / `campus_events` | `title`, `kind`, `venue`, `audiences`, `currency`, `status` | event, participant, club or house | Plain |
| M64 / `clubs` | `name`, `category`, `meeting_pattern` | event, participant, club or house | Plain |
| M64 / `club_memberships` | `role` | event, participant, club or house | Plain |
| M64 / `event_registrations` | `attendee_kind`, `guest_name`, `status`, `payment`, `provider_reference` | event, participant, club or house | Plain |
| M64 / `houses` | `name`, `colour` | event, participant, club or house | Plain |
| M64 / `house_points` | `reason` | event, participant, club or house | field_health |
| M64 / `event_plan_drafts` | `reasons`, `decision` | event, participant, club or house | Plain |
| M65 / `sport_teams` | `sport`, `name`, `age_group`, `gender` | team / athlete | Plain |
| M65 / `sport_team_squad` | `squad_position` | athlete (if arbitrary) | Plain — finding |
| M65 / `sport_fixtures` | `opponent_kind`, `opponent_name`, `venue`, `home_away`, `status`, `outcome` | team / athlete | Plain |
| M65 / `match_contributions` | `kind` | team / athlete | Plain |
| M65 / `training_sessions` | `focus` | team / athlete | Plain |
| M65 / `training_attendance` | `status` | team / athlete | Plain |
| M65 / `fitness_records` | `test_name`, `value`, `notes` | team / athlete | field_health |
| M65 / `fitness_records` | `unit` | learner (if arbitrary) | Plain — finding |
| M66 / `trips` | `title`, `status` | trip / learner / guardian | Plain |
| M66 / `trip_versions` | `destination`, `currency` | trip / learner / guardian | Plain |
| M66 / `trip_versions` | `change_summary` | trip participants (if named) | Plain — finding |
| M66 / `trip_ai_drafts` | `reasons` | trip participants (if named) | Plain — finding |
| M66 / `trip_ai_drafts` | `decision` | trip / learner / guardian | Plain |
| M66 / `trip_consent_files` | `content_type`, `sha256`, `object_key` | trip / learner / guardian | Plain |
| M66 / `trip_consents` | `decision`, `signature_method` | trip / learner / guardian | Plain |
| M66 / `trip_payments` | `currency`, `method`, `provider_reference` | trip / learner / guardian | Plain |
| M66 / `trip_roll_calls` | `point` | trip / learner / guardian | Plain |
| M66 / `trip_roll_call_marks` | `status` | trip / learner / guardian | Plain |
| M67 / `recruiters` | `name`, `sector`, `website`, `contact_name`, `contact_email`, `status` | recruiter / applicant | Plain |
| M67 / `placement_drives` | `title`, `roles`, `mode`, `eligible_programme_ids`, `rounds`, `currency`, `status` | recruiter / applicant | Plain |
| M67 / `placement_files` | `kind`, `content_type`, `sha256`, `object_key` | recruiter / applicant | Plain |
| M67 / `placement_applications` | `status` | recruiter / applicant | Plain |
| M67 / `placement_offers` | `role`, `currency`, `status` | recruiter / applicant | Plain |
| M67 / `guidance_sessions` | `topic` | learner | Plain — finding |
| M67 / `guidance_sessions` | `notes`, `next_step` | recruiter / applicant | field_health |
| M67 / `resume_reviews` | `reasons` | applicant | Plain — finding |
| M67 / `job_matches` | `band`, `decision` | recruiter / applicant | Plain |
| M67 / `job_matches` | `reasons` | applicant | Plain — finding |
| M68 / `internships` | `kind`, `host_name`, `role`, `supervisor_name`, `supervisor_email`, `currency`, `status` | intern / supervisor | Plain |
| M68 / `internships` | `terminated_reason` | intern | Plain — finding |
| M68 / `logbook_entries` | `tasks`, `learning`, `supervisor_comment` | intern | Plain — finding |
| M68 / `logbook_entries` | `status` | intern / supervisor | Plain |
| M68 / `employer_reviews` | `stage`, `submitted_via` | intern / supervisor | Plain |
| M68 / `employer_reviews` | `comments` | intern | Plain — finding |
| M68 / `logbook_summaries` | `summary`, `reasons` | intern | Plain — finding |
| M68 / `logbook_summaries` | `decision` | intern / supervisor | Plain |
| M69 / `international_files` | `purpose`, `content_type`, `sha256`, `object_key` | international learner / institution | Plain |
| M69 / `international_profiles` | `nationality`, `second_nationality`, `passport_last4`, `passport_file_ids`, `sponsor` | international learner / institution | Plain |
| M69 / `visa_records` | `country`, `kind`, `reference_last4`, `status`, `file_ids` | international learner / institution | Plain |
| M69 / `visa_records` | `conditions` | international learner / institution | field_health |
| M69 / `exchange_agreements` | `partner_name`, `partner_country`, `direction`, `credit_system`, `status` | international learner / institution | Plain |
| M69 / `exchange_enrolments` | `direction`, `term`, `status` | international learner / institution | Plain |
| M69 / `credit_transfers` | `external_institution`, `external_course`, `status`, `evidence_file_ids` | international learner / institution | Plain |
| M69 / `credit_transfers` | `reason` | international learner / institution | field_health |
| M69 / `mobility_checklists` | `destination_country`, `decision` | international learner / institution | Plain |
| M69 / `mobility_checklists` | `reasons` | international learner | Plain — finding |
| M70 / `alumni` | `name`, `email`, `phone`, `city`, `country`, `employer`, `status` | alumnus / donor / campaign | Plain |
| M70 / `alumni_events` | `title`, `mode`, `venue`, `status` | alumnus / donor / campaign | Plain |
| M70 / `endowment_funds` | `name`, `purpose`, `currency` | alumnus / donor / campaign | Plain |
| M70 / `campaigns` | `title`, `currency`, `status` | alumnus / donor / campaign | Plain |
| M70 / `donations` | `donor_name`, `currency`, `method`, `provider_reference`, `receipt_number` | alumnus / donor / campaign | Plain |
| M70 / `donor_segments` | `name`, `alumnus_ids`, `decision` | alumnus / donor / campaign | Plain |
| M70 / `donor_segments` | `reasons` | alumni / donors | Plain — finding |
| M70 / `appeal_drafts` | `locale`, `decision` | alumnus / donor / campaign | Plain |
| M70 / `appeal_drafts` | `subject`, `body`, `reasons` | donor (if personalised) | Plain — finding |
| M85 / `emergency_events` | `kind`, `mode`, `title`, `status` | emergency / affected person | Plain |
| M85 / `emergency_ai_drafts` | `kind`, `decision` | emergency / affected person | Plain |
| M85 / `emergency_ai_drafts` | `text`, `reasons` | affected people (if named) | Plain — finding |
| M85 / `emergency_broadcasts` | `channels`, `audiences` | emergency / affected person | Plain |
| M85 / `emergency_broadcasts` | `message` | affected people (if named) | Plain — finding |
| M85 / `muster_entries` | `person_kind`, `status` | emergency / affected person | Plain |
| M85 / `muster_entries` | `assembly_point` | person at muster (if arbitrary) | Plain — finding |
| M85 / `reunifications` | `collector_kind`, `verification` | emergency / affected person | Plain |
| M85 / `crisis_log_entries` | `kind` | emergency / affected person | Plain |
| M85 / `crisis_log_entries` | `text` | emergency / affected person | tenant_data |

**Counts:** 321 text/string/text-array columns, 32 sealed, 289 plain (including 30 personal-note or contextual-text findings/candidates). ORM tables per module: M52 10, M53 9, M54 9, M55 7, M56 6, M60 3, M61 7, M62 8, M64 8, M65 8, M66 11, M67 8, M68 4, M69 7, M70 7, M85 6.

Plain structured identifiers/contact fields (visitor name, telephone, organisation, restriction subject name, card last4, recruiter contact, internship supervisor, passport/visa last4, alumni name/contact/location/employer and donor name) require the existing role/consent controls. Codes, currencies, statuses, provider/file references and catalogue labels are included in the inventory. Review free-text fields flagged above for sealing under the appropriate key; use a D190-style migration, export registry, seed and parity changes with tests. Also inspect JSON text in event plan sections, trip itinerary and hazards, résumé suggestions, employer ratings, allocation proposals and mobility checklist items for personal notes (separate from the scalar column count).

## Route guard inspection

The registered routes were walked without starting the app lifespan, inspecting each dependency with guard_of. Counts by module are M52 20, M53 22, M54 17, M55 15, M56 14, M60 14, M61 18, M62 18, M64 18, M65 16, M66 20, M67 24, M68 11, M69 21, M70 23, M85 16. Unguarded route list: []; wrong-module guard list: []. NEX-652 walked all 107 module-only operations and called each with a signed-in teacher whose sole role had all Stage 6 permissions removed. Northbridge (15 enabled Stage 6 modules) and Riverside (M66 enabled) supplied same-tenant seeded records and enabled entitlements. The seven file completion/download operations without matching seeded file rows used random UUIDs. All 107 operations refused with HTTP 403 or 404, an error-only body, and no seeded personal values. `KNOWN_GAPS` is empty; no permission fix tasks are proposed.

V-4: `test_stage6_route_permissions.py` exercised one successful write in each of the 16 Stage 6 modules with a permitted owner session and captured DEBUG-level logs separately for each write. No tested seeded names, notes, phone numbers, emails or personal test payload values appeared. The full security suite passed (31 tests, zero skipped).

## Database grants

The 118 Stage 6 tables have whole-table SELECT grants under forced RLS. The permission catalogue migration (0099) and the roll-call correction (0116) add no Stage 6 table grants. Across the module migrations, writes use whole-table INSERT on service-created records. Migration 0119 narrows UPDATE on visitor_passes and emergency_events to the columns used in their write handlers. All Stage 6 UPDATE grants name columns explicitly. DELETE is granted for transport_route_stops (0107), hostel_block_wardens (0108), club_leaders (0109), sport_team_coaches and sport_team_squad (0110), and trip_staff and trip_learners (0111). The append-only records have no ordinary DELETE grants. Whole-table INSERT grants remain for the prior-stage grant review.

### Whole-table UPDATE grants in migrations 0001–0098

One line per source grant, with loop targets expanded. This inventory includes historical grants and downgrade statements.

- `0002_audit_outbox.py:99` — `audit_chain_heads`
- `0002_audit_outbox.py:100` — `domain_events_outbox`
- `0003_identity.py:131` — `sessions`
- `0004_rbac_entitlements.py:135` — `entitlements`
- `0006_sso_scim.py:59` — `sso_providers, scim_tokens`
- `0007_vault_keys.py:47` — `vault_keys`
- `0010_themes_fonts.py:59` — `themes`
- `0017_install_status.py:44` — `install_status`
- `0018_install_jobs.py:57` — `install_backups, install_diagnostics`
- `0021_broker_reports.py:35` — `broker_reports`
- `0022_tenant_freeze.py:31` — `tenants` (downgrade)
- `0046_test_attempt_writes.py:37` — `test_attempts, test_responses`
- `0048_tutor.py:222` — `tutor_settings`
- `0052_early_warning.py:279` — `interventions`
- `0053_media_portfolios.py:227` — `learner_media_consents`
- `0054_library.py:268` — `loans, holds, library_copies`
- `0073_staff_records.py:187` — `positions, staff_employments, onboarding_tasks`
- `0074_recruitment.py:251` — `job_posts, applicants, cv_screening_suggestions, interviews, offers`
- `0076_payroll.py:198` — `salary_structures, pay_runs, payslips`
- `0077_payroll_outputs.py:215` — `statutory_filings, bank_payment_files, payroll_anomaly_flags`
- `0080_inventory.py:253` — `stock_levels`
- `0080_inventory.py:254` — `assets`
- `0081_inventory_audits.py:291` — `stock_counts`
- `0081_inventory_audits.py:293` — `stock_reorder_suggestions`
- `0082_procurement.py:285` — `purchase_requisitions`
- `0082_procurement.py:287` — `procurement_quote_comparisons`
- `0083_procurement_orders.py:293` — `purchase_orders, vendor_invoices`
- `0084_facilities.py:282` — `facility_bookings, maintenance_tickets`
- `0084_facilities.py:283` — `maintenance_ai_triages`
- `0086_practical_signoff.py:124` — `practical_log_entries`
- `0087_service_desk.py:285` — `service_requests`
- `0087_service_desk.py:287` — `service_desk_ai_suggestions`
- `0088_aid.py:241` — `aid_applications`
- `0089_aid_awards.py:235` — `aid_eligibility_matches`
- `0090_statutory_returns.py:220` — `statutory_return_runs`
- `0092_governance.py:302` — `governance_meetings`
- `0092_governance.py:304` — `governance_minutes`
- `0092_governance.py:305` — `governance_minutes_ai_summaries`
- `0093_policies.py:189` — `policy_versions`
- `0094_research.py:205` — `research_projects, research_grants`
- `0095_research_outputs.py:189` — `research_ethics_approvals`
- `0096_accreditation.py:261` — `accreditation_evidence_links`
- `0096_accreditation.py:262` — `accreditation_self_study_reports`

## AI outputs (D192 rule 7, A-3…A-5)

NEX-646 and NEX-647 require the AI label on parity responses. Labels on emergency drafts and risk signals are also enforced in their stored rows; other response models derive the label from the stored record. No automatic acceptance or application is demonstrated by the decision tests below. The résumé review is requested by a learner and stores advisory results.

| Module / stored output | Reasons / sources | Human action gate |
|---|---|---|
| M85 emergency_ai_drafts | text, reasons | db/m85/test_emergency_writes.py::test_draft_broadcast_and_permission_guards |
| M62 risk_signals | reasons, opt-in | db/m62/test_wellbeing_writes.py::test_risk_switch_replay |
| M52 route_suggestions | summary, reasons | db/m52/test_transport_writes.py::test_catalogue |
| M54 demand_forecasts | reasons, lines | db/m54/test_canteen_writes.py::test_menu_plan_order_and_forecast |
| M55 restock_suggestions | reasons, lines | db/m55/test_shop_writes.py::test_catalogue_orders |
| M53 allocation_suggestions | reasons | db/m53/test_hostel_writes.py::test_catalogue |
| M64 event_plan_drafts | sections, reasons | db/m64/test_activities_writes.py::test_writes |
| M66 trip_ai_drafts | reasons, draft | db/m66/test_trips_writes.py::test_ai_decision |
| M67 resume_reviews | reasons, suggestions | db/m67/test_placement_learner.py::test_learner_application_and_reviews |
| M67 job_matches | reasons | db/m67/test_placement_writes.py::test_results_offers_and_match |
| M68 logbook_summaries | summary, reasons | db/m68/test_internships_logbook.py::test_summary_decisions |
| M69 mobility_checklists | items, reasons | db/m69/test_international_writes.py::test_checklist_decision |
| M70 donor_segments | reasons, consent-filtered members | db/m70/test_alumni_giving.py::test_decisions |
| M70 appeal_drafts | subject, body, reasons | db/m70/test_alumni_giving.py::test_decisions |

The AI gateway deny-list is tested by security/test_no_access.py::test_V2_vault_and_health_modules_are_blocked_from_ai and test_V2_ai_settings_never_unblock_vault_or_health. No live Stage 6 generation evaluation was performed in this build. The M62 opt-in gate and reason shape are covered; proving every generation path excludes health, counselling and safeguarding text is an outstanding task before enabling real generation.

## Open items

- Review and seal each personal-note finding in the inventory and inspect contextual JSON text.
- Prove cross-device replay for M60 and M85 and verify the inherited pickup append-only mechanism.
- Prove route-specific permission/module dependencies and ids-only audit and telemetry across all 16 modules.
- Review the database grants and prove the AI input boundary when live generation is connected.
- The release checklist lists the corresponding proposed tasks and Owner decisions.
