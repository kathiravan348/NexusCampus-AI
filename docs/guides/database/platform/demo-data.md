## Demo data

The seed writes the Stage 3 mock fixtures for M08, M09, M12–M24 and M86 and the next academic year's calendar for
each tenant (NEX-195, D85). It reads the M29–M46 and M91 fixtures from the `stage4` part of
`demo_fixtures.json` version 24 (NEX-298, NEX-324, NEX-325, NEX-347, D122, D136, D138). Stage 4 tables are written after Stage 3 and cleared in child-first order on reset. The Stage 4 seed adds M91's guardian media-sharing grants to `consents`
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
| M47 | `positions`, `staff_employments`, `onboarding_tasks`, `job_posts`, `applicants`, `cv_screening_suggestions`, `interviews`, `offers` |
| M48 | `payroll_rule_packs`, `salary_structures`, `pay_runs`, `payslips`, `statutory_filings`, `bank_payment_files`, `payroll_anomaly_flags` |
| M49 | `shifts`, `shift_assignments`, `staff_clock_events`, `staff_attendance_days`, `leave_types`, `leave_policies`, `leave_balances`, `staff_leave_requests` |
| M50 | `appraisal_cycles`, `staff_goals`, `staff_observations`, `appraisal_reviews`, `pd_courses`, `staff_certifications`, `appraisal_ai_suggestions` |
| M51 | `cover_requests`, `cover_proposals`, `cover_assignments`, `cover_fairness_rules` |
| M57 | `inventory_stores`, `stock_items`, `stock_levels`, `stock_movements`, `assets`, `stock_counts`, `stock_count_lines`, `asset_audits`, `asset_audit_lines`, `stock_reorder_suggestions` |
| M58 | `vendors`, `purchase_requisitions`, `vendor_quotes`, `procurement_quote_comparisons`, `purchase_orders`, `goods_receipts`, `vendor_invoices`, `purchase_three_way_matches` |
| M59 | `facility_bookings`, `maintenance_tickets`, `maintenance_plans`, `maintenance_ai_triages` |
| M63 | `service_catalogue_items`, `service_requests`, `service_request_events`, `service_desk_ai_suggestions` |
| M89 | `lab_safety_log_entries`, `lab_risk_checks`, `equipment_calibrations`, `practical_competencies`, `practical_log_entries` |
| M71 | `research_projects`, `research_grants`, `research_budget_lines`, `research_publications`, `research_ethics_approvals` |
| M72 | `accreditation_frameworks`, `accreditation_criteria`, `accreditation_evidence_links`, `accreditation_self_study_reports` |
| M87 | `aid_sponsors`, `aid_programmes`, `aid_applications`, `aid_means_tests`, `aid_eligibility_matches`, `aid_awards`, `aid_renewal_checks`, `aid_disbursements`, `aid_sponsor_reports` |
| M88 | `statutory_return_packs`, `statutory_return_runs`, `statutory_return_issues`, `archive_records`, `archive_record_versions` |
| M90 | `governance_bodies`, `governance_meetings`, `governance_resolutions`, `governance_minutes`, `governance_minutes_ai_summaries`, `policies`, `policy_versions`, `policy_acknowledgements` |
| M91 | `learner_media_consents`, `media_items`, `portfolios`, `portfolio_entries` |
| M60 | `visitor_passes`, `gate_log_entries`, `gate_restrictions` |
| M85 | `emergency_events`, `emergency_ai_drafts`, `emergency_broadcasts`, `muster_entries`, `reunifications`, `crisis_log_entries` |
| M61 | `health_files`, `clinic_visits`, `medication_orders`, `medication_administrations`, `immunisations`, `allergies`, `health_incidents` |
| M62 | `safeguarding_cases`, `behaviour_points`, `behaviour_incidents`, `behaviour_incident_learners`, `counselling_sessions`, `safeguarding_chronology_entries`, `risk_signals`, `risk_signal_settings` |
| M56 | `campus_cards`, `wallets`, `wallet_entries`, `top_ups`, `spending_limits`, `access_taps` |
| M54 | `menu_items`, `daily_menus`, `daily_menu_items`, `meal_plans`, `pre_orders`, `pre_order_items`, `pos_sales`, `pos_sale_lines`, `demand_forecasts` |
| M55 | `shop_products`, `shop_variants`, `shop_orders`, `shop_order_lines`, `shop_sales`, `shop_sale_lines`, `restock_suggestions` |
| M52 | `transport_routes`, `transport_route_stops`, `vehicles`, `driver_assignments`, `stop_assignments`, `transport_trips`, `vehicle_positions`, `boarding_scans`, `delay_alerts`, `route_suggestions` |
| M53 | `hostel_blocks`, `hostel_block_wardens`, `hostel_rooms`, `bed_allocations`, `roll_calls`, `roll_call_marks`, `out_passes`, `mess_subscriptions`, `allocation_suggestions` |
| M64 | `campus_events`, `clubs`, `club_leaders`, `club_memberships`, `event_registrations`, `houses`, `house_points`, `event_plan_drafts` |
| M65 | `sport_teams`, `sport_team_coaches`, `sport_team_squad`, `sport_fixtures`, `match_contributions`, `training_sessions`, `training_attendance`, `fitness_records` |
| M66 | `trips`, `trip_staff`, `trip_learners`, `trip_versions`, `trip_ai_drafts`, `risk_assessments`, `trip_consent_files`, `trip_consents`, `trip_payments`, `trip_roll_calls`, `trip_roll_call_marks` |
| M67 | `recruiters`, `placement_drives`, `placement_files`, `placement_applications`, `placement_offers`, `guidance_sessions`, `resume_reviews`, `job_matches` |
| M68 | `internships`, `logbook_entries`, `employer_reviews`, `logbook_summaries` |
| M69 | `international_files`, `international_profiles`, `visa_records`, `exchange_agreements`, `exchange_enrolments`, `credit_transfers`, `mobility_checklists` |
| M70 | `alumni`, `alumni_events`, `endowment_funds`, `campaigns`, `donations`, `donor_segments`, `appeal_drafts` |
| M73 | `group_kpi_values`, `group_catalogue_items`, `catalogue_adoptions`, `group_settings`, `setting_overrides`, `franchise_agreements`, `royalty_statements` |
| M74 | `report_definitions`, `report_schedules`, `report_runs`, `report_dashboards`, `report_drafts` |
| M75 | `api_clients`, `webhook_subscriptions`, `webhook_deliveries`, `integration_connections`, `integration_sync_jobs`, `integration_field_mappings`, `integration_mapping_suggestions` |
| M76 | `marketplace_extensions`, `extension_versions`, `extension_reviews`, `extension_installs` |
| M77 | `mobile_app_files`, `mobile_app_profiles`, `mobile_app_signing_keys`, `mobile_app_builds`, `mobile_app_listings`, `mobile_app_releases` |
| M78 | `websites`, `website_pages`, `website_page_drafts` |
| M79 | `edge_nodes`, `edge_health`, `edge_enrolments`, `edge_sync_conflicts` |
| M80 | `iot_devices`, `iot_device_identities`, `iot_readings`, `iot_access_events`, `iot_energy_meters`, `iot_energy_suggestions` |
| M81 | `esg_resource_records`, `esg_emission_factors`, `esg_carbon_reports`, `esg_report_drafts` |

Anonymous demo responses keep the submission day and have no respondent or device. Survey results are calculated
from the answers when read. Demo credentials carry public proof references with a null stored signature. Harmony's
practice audio recordings are seeded into `media_items` without file bytes (as the other demo media), and each M46
tenant includes a current risk score valid until its 2026–27 academic year ends (D138).
The configured key service seals every seeded column listed in `ENCRYPTED_COLUMNS` and creates missing tenant keys.
The M47–M51 seed loads tenant rows from `stage5` after Stage 4 (NEX-456) and clears them first on reset, in child-first order.
M57–M59, M63 and M89 rows follow (NEX-457). Three-way matches take their invoice's tenant; rows whose table keeps an
offline `client_id` the contract does not show get a stable one derived from the table and row id. Below-reorder
flags, AI-generated labels on reorder suggestions, depreciation and practical progress are calculated when read.
M87, M88, M90, M71 and M72 rows complete the Stage 5 seed (NEX-458). Statutory return packs, the global
accreditation framework and its criteria are shared rows, upserted once like the payroll rule packs; a tenant's
criteria follow its framework and a reset clears them through it. Archive versions are append-only: a re-run never
updates them, and only a dev reset deletes them, with the WORM trigger off inside that one transaction. Nested
references (`recordRef`, `subject`, `sourceRef`, acknowledgement subjects) are stored as their entity and id columns.
Each tenant’s seed transaction rejects a fixture ID that already belongs to a different tenant.
Global payroll rule packs are upserted once per run and remain available across tenant resets. Cover loads are calculated when read.
The shared test database starts with empty Stage 3 through Stage 7 module tables.
Stage 6 (part 1, NEX-643) loads M60, M85, M61, M62, M56, M54, M55 and M52 rows from `stage6` after Stage 5, and
clears all 56 tables after Stage 6 part 2 on reset in child-first order (`transport_routes` … `visitor_passes`). Nested contract
arrays (`stops`, `itemIds`, `lines`, `learnerIds`) expand into their child tables, `pos_sales.allergyOverride` splits
into sealed `override_reason` and `override_by_staff_profile_id`, and `health_files` gets metadata-only rows (no file
bytes) for the file IDs referenced by M61 fixtures. `vehicle_positions` takes its trip's tenant; computed fields
(`aiGenerated`, wallet `balance`) are dropped. `risk_signal_settings` stays empty until configured. Append-only tables
(`gate_log_entries`, `muster_entries`, `reunifications`, `crisis_log_entries`, `medication_administrations`,
`behaviour_points`, `safeguarding_chronology_entries`, `wallet_entries`, `access_taps`, `pos_sales`, `pos_sale_lines`,
`shop_sales`, `shop_sale_lines`, `boarding_scans`) insert with `ON CONFLICT DO NOTHING` and a tenant owner check;
only a dev `--reset` disables and re-enables their `_append_only` triggers inside its single transaction.

Stage 6 (part 2, NEX-644) loads M53 and M64–M70 rows from `stage6b` after part 1. Its 62 tables are
cleared first on reset, in child-first order (`appeal_drafts` through `hostel_blocks`). Ordered staff, learner,
squad and roll call mark arrays expand into child tables. Placement eligibility expands into its stored columns.
Computed read fields are omitted. Trip consent and placement file references have metadata-only rows for foreign
keys. Placement resumes precede applications, then offer letters precede offers; reset deletes offer letters before
applications and resumes afterwards. International file references retain their IDs, and `international_files` stays
empty. No file bytes are seeded.
Roll calls, roll call marks, house points, match contributions, training attendance, trip consents, payments, roll calls
and marks, employer reviews and donations insert only when absent with a tenant owner check. Dev reset temporarily disables their
append-only or donation immutability triggers within its own transaction.

Stage 7 (NEX-705, D306) loads the M73–M81 rows from `stage7` last and clears them first on reset. A row is written only when
it is missing, so approved reports, published pages, door events and royalty statements keep their protection, and what
somebody changed in the demo stays until a reset. The marketplace catalogue and the platform's emission factors are shared
rows and stay on reset; the factors say in their source that they are not for reporting. Secrets of API clients, webhooks and
joining codes are random and known to nobody, rights of API clients and extensions are empty, and certificates are
placeholders: to try one, make a new one. App files, extension packages and report files have no bytes. The trust centre (M82)
comes from the control seed (`nexus-control-db`).

`uv run --project backend nexus-seed [--reset]` loads the five demo tenants (D16), their audit chains, identities, roles and module switches from
`backend/src/nexus/seed/demo_fixtures.json`, exported from the frontend mocks with
`pnpm --dir frontend --filter @nexus/mocks export:fixtures` (a mocks test fails when the file is stale). Upsert by
id; each tenant is written inside its own tenant context. `--reset` only with `NEXUS_ENVIRONMENT=dev`.
