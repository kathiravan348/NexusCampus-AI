# Stage 4 Security Review (NEX-302)

> State as of: 2026-12-06 · Covers the Stage 4 build: M29–M46 and M91 (migrations `0040`–`0071`), Stage 4 access
> (`0040`), object storage and signed file links (D126–D131), the demo seed (D122) and AI outputs (D87 rule 2).
> **Reviewer:** Claude (planner / reviewer). Static review of the migrations, routes and contracts plus the runs
> in `STAGE-4-RELEASE.md` (git tag `docs-archive-stage7`). The V-2 gap this review found is closed (NEX-336–NEX-342, D132–D134). A second pass on
> 2026-12-05 found 13 more unsealed columns about learners; NEX-345 and NEX-346 sealed them on 2026-12-06 (D136):
> **V-2 passes** ("V-2: second pass, closed").

## Vault & boundary rules (V-1 – V-7)

| Rule | What Stage 4 adds | Automated gate | Result |
|---|---|---|---|
| **V-1** Zero standing access | Every Stage 4 table has `tenant_id` and the forced `tenant_isolation` RLS policy; every route goes through `require(permission, module)`; disabled modules stay closed. The only new unguarded route is the public credential check `/api/v1/credential-verifications/{code}` (D121), which resolves through the id-only function `nexus_public_credential_verification`. | `test_V1_every_tenant_table_has_forced_rls`, `test_V1_cross_tenant_rows_are_invisible_on_every_table` (both walk every tenant table, Stage 4 included), `test_V1_disabled_module_is_closed_even_to_the_owner_and_a_grant`, `test_V7_no_route_serves_tenant_records_without_a_tenant_guard` (allowlist names the credential check) | Pass |
| **V-2** Key custody & crypto-shred | **Stage 4 free text is sealed (D132).** `ENCRYPTED_COLUMNS` lists 31 Stage 4 columns (46 in all): the 5 M38 columns under `field_health`, 26 M30–M37, M40, M41, M44, M46 and M91 columns under `tenant_data` (see "V-2: sealed Stage 4 columns"). Migrations `0064`, `0066`–`0071` replace the plaintext CHECKs with `^v1:` ciphertext CHECKs and refuse to run over plaintext; destroying a tenant key makes these columns unreadable. Stored replay responses are sealed and expire after 24 h (`0065`, D133). Every new tenant gets a `field_health` key; older tenants get it on the first M38 note write (D134). M44 also keeps a blind index of anonymous request keys. | `test_V2_destroyed_tenant_key_makes_data_unreadable`; the sealed-at-rest, destroyed-key and migration-guard tests in `tests/db/m30`, `m32`–`m38`, `m40`, `m41`, `m44`, `m46`, `m91`; `tests/db/test_idempotency_sealed.py`; `test_missing_health_key_is_provisioned_on_first_note_write` | Pass |
| **V-3** Approved access grants | No change: grants still exclude M83, end after ≤ 72 h and open only the modules they name. | `test_V3_grant_is_scoped_audited_and_ends`, `test_V3_grant_longer_than_72_hours_is_impossible` | Pass |
| **V-4** Operate without reading | Logs carry ids, counts and outcomes. Support plans, observations and tutor messages are read only by the plan team, staff and the learner (module tests). | `test_V4_logs_carry_no_personal_data`; masking tests in `tests/db/m33`, `m38`, `m44` | Pass |
| **V-5** Break-glass & four-eyes | No change. AI outputs never change a mark, status or record without a person (see "AI outputs"). | `test_V5_break_glass_needs_two_people_and_the_institution_sees_it` | Pass |
| **V-6** Self-hosted & request safety | Files live in the private object store (SeaweedFS in dev). Uploads are two steps: a short-lived signed upload policy, then `complete` promotes the bytes to a fresh key and checks size, type and SHA-256 there (D128); only promoted keys are served, through short-lived signed fetch links. Portfolio ZIP exports are capped at 200 files / 500 MB (D129). Browser photo metadata is stripped before upload (NEX-329). Writes take `Idempotency-Key`. | `tests/test_storage.py`, `tests/test_storage_live.py`, `tests/db/m31`, `tests/db/m91`, `test_V6_dev_broker_is_not_mounted_in_production` | Pass |
| **V-7** Control metadata only | No Stage 4 data reaches Nexus Control. | `test_V7_no_route_serves_tenant_records_without_a_tenant_guard` | Pass |

## V-2: sealed Stage 4 columns (gap closed)

`REQUIREMENTS.md` V-2 asks for field-level encryption of sensitive fields and crypto-shred on offboarding. This review
found these Stage 4 columns, much of their text about children, stored in plain text (RLS only). The Owner chose to
seal all of them (D132); the planner added `assignment_submissions.text`, `pickup_checks.refused_reason` and
`proctoring_flags.review_note`. All are now sealed:

| Module | Columns | Key | Task, migration |
|---|---|---|---|
| M38 inclusion (IEP / ILP) | `support_goals.statement`, `support_goals.ai_draft_statement`, `support_accommodations.details`, `support_sessions.note`, `support_goal_progress.note` | `field_health` | NEX-336, `0064` |
| M37 early years | `observations.text`, `diary_entries.note`, `day_summaries.text`, `pickup_checks.refused_reason` | `tenant_data` | NEX-337, `0066` |
| M35 tutor, M34 proctoring | `tutor_messages.text`, `proctoring_flags.reason`, `proctoring_flags.review_note` | `tenant_data` | NEX-338, `0067` |
| M30 discussions, M32 assignments | `discussion_posts.body`, `assignment_submissions.text`, `submission_feedback.comment`, `peer_reviews.comment` | `tenant_data` | NEX-339, `0068` |
| M36 live, M44 surveys | `live_summaries.summary`, `survey_answers.text` | `tenant_data` | NEX-340, `0069` |
| M33 tests, M40 test prep, M41 sessions | `test_responses.text_answer`, `doubts.text`, `doubt_answers.text`, `parent_reports.teacher_comment`, `practice_feedback.feedback`, `practice_feedback.focus_points` (one sealed JSON list) | `tenant_data` | NEX-345, `0070` (D136) |
| M46 early warning, M91 media | `risk_scores.review_note`, `interventions.title`, `interventions.plan`, `interventions.outcome`, `media_items.caption`, `media_items.ai_caption_text`, `portfolio_entries.reflection` | `tenant_data` | NEX-346, `0071` (D136) |

Each task follows Stage 3 (D85): `FieldCipher` under the tenant key, a `^v1:` CHECK, an `ENCRYPTED_COLUMNS` entry (so
tenant export and the seed seal it), length and trim rules in the input models, and a value that cannot be unsealed
fails the request without echoing any text. M38, M37, M35 and M34 reads write a sensitive-read audit with ids only; M30, M32, M36 and
M44 do not (ordinary course work). Anonymous survey answers carry no person id, key or blind index, and no `GET` route
returns answer text. A sealing migration refuses to run while plaintext exists and names the fix (`nexus-seed --clear`,
`alembic upgrade head`, `nexus-seed`). Each task was merged with GREEN harness checks and proved on the dev database
with real OpenBao: `psql` shows only `^v1:` values, and every value unseals.
Found in these reviews and also closed: the replay cache kept plaintext responses and never purged old keys (NEX-341,
`0065`, D133); new tenants had no `field_health` key, so M38 note writes failed (NEX-342, D134).

## V-2: second pass, closed (2026-12-05 – 2026-12-06)

Checking the Owner items found 13 more columns of free text about learners stored in plain text (RLS only), missed
by D132: M33 written answers, M40 doubts, answers and report comments, M41 practice feedback, M46 review notes and
intervention text, M91 captions and reflections. D136 sealed them all under `tenant_data`: NEX-345 (`0070`) and
NEX-346 (`0071`), in the table above, each merged with GREEN checks and proved on the dev database with real OpenBao.
M46 reads that return text write a sensitive-read audit with ids only, as M37. Course content written by staff
(catalogue summaries, store and template text, outcomes, lesson plans, question stems) is not about a person and
stays plain.

## Database grants

`nexus_app` gets `SELECT` on every Stage 4 table. Most writes are column-level `UPDATE` grants (proctoring reviews,
risk-score reviews, store and order status, credential revocation, media / asset / export upload state). These tables
get a **whole-table** `INSERT, UPDATE`: `lesson_plans`, `coverage_entries`, `content_items`,
`assignment_submissions`, `tutor_settings`, `interventions`, `learner_media_consents`, `loans`, `holds`,
`library_copies`, and the M33 attempt tables (`0046`). `discussion_threads` gets whole-table `UPDATE`.
`credential_hidden` gets `DELETE`. Row locks use the `SECURITY DEFINER` functions `m41_lock_class_session` and
`m44_lock_survey` instead of an `UPDATE` grant. **Owner:** review the whole-table grants before release.

## AI outputs (D87 rule 2, A-3…A-5)

Stage 4 calls **no model**: M35, M36, M37, M38 and M46 say generation "comes later" through the M11 gateway, and the
stored AI outputs come from the seed. Every stored AI output is labelled and carries the person's decision:
marking suggestions (`aiGenerated`, reasons, decision), proctoring flags (`aiGenerated` ⇔ source `ai`, review),
risk scores (factors, review), path advice (reasons, review), live and theme summaries (published by a person),
day summaries and tutor or doubt answers (sources), reading recommendations (reason), and support-goal drafts (a goal
leaves `draft` only with a person's approval; the AI wording is kept). A minor's tutor session needs guardian
consent. These rules are in the frozen contracts and checked in the contract tests.
The Assist eval (`nexus-ai-eval`, fake provider) passed 5 / 5 on 2026-12-05. **AI evaluations of real Stage 4
generation wait for the task that connects these modules to M11.**

## Open items

- **V-2 gap and replay cache:** closed — NEX-336–NEX-342 merged on 2026-12-05 (D132–D134); see above.
- **V-2 second pass:** closed — 13 columns in M33, M40, M41, M46 and M91 sealed by NEX-345 and NEX-346 on 2026-12-06 (D136).
- Whole-table grants above (Owner review).
- Live proof of M41 and M42: done on 2026-12-05 with the test Keycloak and real OpenBao (`STAGE-4-RELEASE.md` §5.4).
- Carried over: external penetration test of public endpoints (now including the credential check); production KMS
  auto-unseal for OpenBao.
