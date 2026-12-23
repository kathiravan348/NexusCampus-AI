# Stage 5 Security Review (NEX-461)

> State as of: 2026-12-17 · Covers the Stage 5 build: M47–M51, M57–M59, M63, M71, M72 and M87–M90 (migrations
> `0072`–`0098`; 96 tables), Stage 5 access (`0072`), the demo seed and the stored AI outputs (D140 rule 2).
> **Reviewer:** Claude (planner / builder / reviewer, D188). Static review of the migrations, routes and contracts
> plus the runs in `STAGE-5-RELEASE.md` (git tag `docs-archive-stage7`). Every module was built with its sealing decided up front (D140 rule 3, D173
> rule 3: D175, D177, D180, D181, D184, D185). This pass listed every free-text column of `0073`–`0096` against those
> decisions and found five notes about a person that no decision covered; D190 sealed them (NEX-493 `0097`, NEX-494
> `0098`). **All seven rules pass.**

## Vault & boundary rules (V-1 – V-7)

| Rule | What Stage 5 adds | Automated gate | Result |
|---|---|---|---|
| **V-1** Zero standing access | 93 of the 96 Stage 5 tables carry `tenant_id` with the forced `tenant_isolation` policy. The three global tables hold no tenant data: `payroll_rule_packs` and `statutory_return_packs` (statutory rules per country, D176 rule 2, D185 rule 5; `nexus_app` SELECT only) and `accreditation_criteria` (read through their framework, whose `tenant_id` is null for global frameworks). Every route goes through `require(permission, module)`; **no new unguarded route** (the V-7 allow-list is unchanged since Stage 4). Row scopes are tested per module: own staff records, own payslips, own leave, own aid applications (learner or guardian), assigned service requests. | `test_V1_every_tenant_table_has_forced_rls`, `test_V1_cross_tenant_rows_are_invisible_on_every_table` (both walk every tenant table), `test_V1_disabled_module_is_closed_even_to_the_owner_and_a_grant`; module tests e.g. `m48/test_payroll.py::test_staff_see_only_their_published_payslips`, `m47/test_staff_records.py::test_rls_tenant_refs_and_last_four_only` | Pass |
| **V-2** Key custody & crypto-shred | **19 Stage 5 columns are sealed** (65 in `ENCRYPTED_COLUMNS` in all), each with a `v1:` ciphertext CHECK, listed below. Staff leave reasons and decision notes use `field_health`; the rest `tenant_data`. An unreadable value reads as `null` (D177). Bank, tax and identity numbers are never stored whole (last four only, D140 rule 3). | `test_V2_destroyed_tenant_key_makes_data_unreadable`; sealed-at-rest and fail-closed tests in `tests/db/m47`, `m48`, `m49`, `m50`, `m63`, `m87` (e.g. `test_interview_outcome_panel_and_sealed_notes`, `test_sealed_text_and_unreadable_response`, `test_sealed_values_fail_closed`, `test_renewal_note_sealed_and_fails_closed`) | Pass |
| **V-3** Approved access grants | No change. | `test_V3_grant_is_scoped_audited_and_ends`, `test_V3_grant_longer_than_72_hours_is_impossible` | Pass |
| **V-4** Operate without reading | Logs carry ids, counts and outcomes; sealed fields are marked sensitive in audit `changes` and never logged. M63 grievances are routed around the person they name (D185): an anonymous request stores no raiser and its audit row has no actor. Replays that would hand another person's sealed text to the caller are bound to that person (D178; M59 reporter, M63 raiser). | `test_V4_logs_carry_no_personal_data`; `m63/test_raise_comment.py::test_anonymous_request_has_no_raiser_or_audit_actor`, `m63/test_assign_status_ai.py::test_assign_requires_manage_and_keeps_named_people_out`, `test_request_replay_is_bound_to_the_raiser`, `test_observations_and_person_bound_replay` | Pass |
| **V-5** Break-glass & four-eyes | No change. AI outputs change nothing without a person (see "AI outputs"); payroll approval checks open critical anomaly flags (D176). | `test_V5_break_glass_needs_two_people_and_the_institution_sees_it` | Pass |
| **V-6** Self-hosted & request safety | Files are D126 file ids only (CVs, payslips, award letters, evidence, statutory and bank files); payslips are served through short-lived signed links. Bank, statutory and sponsor files are produced for a person to download; no provider secret is stored (D140 rule 1). Writes take `Idempotency-Key`; offline (L2) writes take a `clientId` (clock events, stock movements, maintenance tickets, service requests, aid applications). | `tests/test_storage.py`, `tests/test_storage_live.py`, the M48 payslip-link tests, `test_V6_install_publishes_only_loopback_ports_and_never_vault` | Pass |
| **V-7** Control metadata only | No Stage 5 data reaches Nexus Control. CV screening receives no protected trait and never auto-rejects (D140 rule 2). | `test_V7_no_route_serves_tenant_records_without_a_tenant_guard`; `m47/test_recruitment.py::test_models_forced_rls_and_no_protected_columns` | Pass |

## V-2: sealed Stage 5 columns

| Module | Columns | Key | Decision, migration |
|---|---|---|---|
| M47 recruitment | `interviews.notes` | `tenant_data` | D140, `0074` |
| M48 payroll | `payroll_anomaly_flags.resolution_note` | `tenant_data` | D176, `0077` |
| M49 staff leave | `staff_leave_requests.reason`, `staff_leave_requests.decision_note` | `field_health` | D175 `0075`; D190 `0097` (NEX-493) |
| M50 appraisal | `staff_observations.comments`, `appraisal_reviews.self_comments`, `appraisal_reviews.manager_comments`, `appraisal_ai_suggestions.text` | `tenant_data` | D177, `0078` |
| M63 service desk | `service_requests.subject`, `service_requests.body`, `service_request_events.text`, `service_desk_ai_suggestions.draft_text` | `tenant_data` | D185, `0087` |
| M87 aid | `aid_applications.statement`, `aid_means_tests.annual_household_income`, `aid_eligibility_matches.reasons` | `tenant_data` | D185, `0088`, `0089` |
| M87 aid notes | `aid_applications.decision_note`, `aid_awards.end_reason`, `aid_renewal_checks.note`, `aid_disbursements.reversal_reason` | `tenant_data` | D190, `0098` (NEX-494) |

**Not sealed, by decision:** M47 `left_reason` and `rejection_reason` (fixed codes); `staff_clock_events.manual_reason`
(short attendance correction, D190); M51 (no absence reason stored, D179); M57 stock and asset notes (D180); M58
purchasing notes and vendor business contacts (D181); M59 facility notes (D184); M88, M89, M90, M71 and M72 text
(institutional records, D185 rule 3). None is logged. **Owner:** M89 lab incident notes (`lab_safety_log_entries.note`,
required for `spill` / `incident`) and M90 minutes may name a person or an injury; D185 kept them plain as
institutional records. Confirm, or ask for a sealing task like NEX-494.

## Database grants

`nexus_app` gets `SELECT` on every Stage 5 table. The archive is WORM: a trigger refuses `UPDATE` and `DELETE` on
`archive_record_versions` for every role, and `nexus_app` may update only `legal_hold`, `legal_hold_note` and
`updated_at` of `archive_records` (D185 rule 5; `m88/test_archive.py::test_worm_trigger_rls_grants_and_checks`).
Global packs are read-only. Most other writes are **whole-table** `INSERT` and / or `UPDATE` grants, as Stage 4:
M47–M51 tables written by their services (`0073`–`0079`), `stock_movements`, `stock_levels`, `assets`,
`stock_counts`, `stock_count_lines`, `stock_reorder_suggestions`, `purchase_requisitions`, `vendor_quotes`,
`procurement_quote_comparisons`, `purchase_orders`, `vendor_invoices`, the receipt and match tables (`SELECT, INSERT`,
append-only by service), `facility_bookings`, `maintenance_tickets`, `maintenance_ai_triages`, `practical_log_entries`,
`service_requests`, `service_request_events`, `service_desk_ai_suggestions`, `aid_applications`,
`aid_eligibility_matches`, `statutory_return_runs`, `governance_meetings`, `governance_resolutions`,
`governance_minutes`, `governance_minutes_ai_summaries`, `policy_versions`, `policy_acknowledgements`,
`research_projects`, `research_grants`, `research_ethics_approvals`, `accreditation_evidence_links`,
`accreditation_self_study_reports`. **Owner:** review the whole-table grants with the Stage 4 list before release.

## AI outputs (D140 rule 2, A-3…A-5)

Stage 5 calls **no model**: every stored AI output comes from the seed, and connecting these modules to the M11
gateway is later work. All ten Stage 5 AI outputs carry `ai_generated` and a person's decision, and nine keep their
reasons: CV screening suggestions (decision, decider; never auto-reject, no protected traits), payroll anomaly flags
(resolution and sealed note; a critical open flag blocks approval), appraisal suggestions (sealed text), cover
proposals, stock reorder suggestions (decided quantity), procurement quote comparisons, maintenance triages,
service-desk suggestions (sealed draft), aid eligibility matches (sealed reasons) and governance minutes summaries
(decision; source is the minutes record). These rules are in the frozen contracts and checked by the contract tests
and contract parity (NEX-491, NEX-492: 100 Stage 5 contracts). The Assist eval (`nexus-ai-eval`, fake provider)
passed **5 / 5** on 2026-12-17. **AI evaluations of real Stage 5 generation wait for the task that connects these
modules to M11.**

## Open items

- M89 incident notes and M90 minutes left plain by D185 (Owner: confirm or ask for sealing).
- Whole-table grants above (Owner review, with the Stage 4 list).
- Carried over: external penetration test of public endpoints; production KMS auto-unseal for OpenBao; outside
  services (banks, statutory portals, job boards, sponsors) stay download-only until the Owner supplies accounts.
