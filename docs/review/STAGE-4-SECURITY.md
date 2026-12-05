# Stage 4 Security Review (NEX-302)

> State as of: 2026-12-05 · Covers the Stage 4 build: M29–M46 and M91 (migrations `0040`–`0063`), Stage 4 access
> (`0040`), object storage and signed file links (D126–D131), the demo seed (D122) and AI outputs (D87 rule 2).
> **Reviewer:** Claude (planner / reviewer). Static review of the migrations, routes and contracts plus the runs
> in `STAGE-4-RELEASE.md`. **One release-blocking gap (V-2, below) needs the Owner's decision.**

## Vault & boundary rules (V-1 – V-7)

| Rule | What Stage 4 adds | Automated gate | Result |
|---|---|---|---|
| **V-1** Zero standing access | Every Stage 4 table has `tenant_id` and the forced `tenant_isolation` RLS policy; every route goes through `require(permission, module)`; disabled modules stay closed. The only new unguarded route is the public credential check `/api/v1/credential-verifications/{code}` (D121), which resolves through the id-only function `nexus_public_credential_verification`. | `test_V1_every_tenant_table_has_forced_rls`, `test_V1_cross_tenant_rows_are_invisible_on_every_table` (both walk every tenant table, Stage 4 included), `test_V1_disabled_module_is_closed_even_to_the_owner_and_a_grant`, `test_V7_no_route_serves_tenant_records_without_a_tenant_guard` (allowlist names the credential check) | Pass |
| **V-2** Key custody & crypto-shred | **No Stage 4 column is sealed.** `ENCRYPTED_COLUMNS` still lists only the 15 Stage 3 columns; no Stage 4 migration has a `^v1:` ciphertext CHECK. Sensitive free text is stored in plain text (protected by RLS only), so destroying a tenant key would **not** make it unreadable. See "V-2 gap". M44 uses `FieldCipher` only for a blind index of anonymous request keys. | `test_V2_destroyed_tenant_key_makes_data_unreadable` covers sealed columns only | **Gap — Owner** |
| **V-3** Approved access grants | No change: grants still exclude M83, end after ≤ 72 h and open only the modules they name. | `test_V3_grant_is_scoped_audited_and_ends`, `test_V3_grant_longer_than_72_hours_is_impossible` | Pass |
| **V-4** Operate without reading | Logs carry ids, counts and outcomes. Support plans, observations and tutor messages are read only by the plan team, staff and the learner (module tests). | `test_V4_logs_carry_no_personal_data`; masking tests in `tests/db/m33`, `m38`, `m44` | Pass |
| **V-5** Break-glass & four-eyes | No change. AI outputs never change a mark, status or record without a person (see "AI outputs"). | `test_V5_break_glass_needs_two_people_and_the_institution_sees_it` | Pass |
| **V-6** Self-hosted & request safety | Files live in the private object store (SeaweedFS in dev). Uploads are two steps: a short-lived signed upload policy, then `complete` promotes the bytes to a fresh key and checks size, type and SHA-256 there (D128); only promoted keys are served, through short-lived signed fetch links. Portfolio ZIP exports are capped at 200 files / 500 MB (D129). Browser photo metadata is stripped before upload (NEX-329). Writes take `Idempotency-Key`. | `tests/test_storage.py`, `tests/test_storage_live.py`, `tests/db/m31`, `tests/db/m91`, `test_V6_dev_broker_is_not_mounted_in_production` | Pass |
| **V-7** Control metadata only | No Stage 4 data reaches Nexus Control. | `test_V7_no_route_serves_tenant_records_without_a_tenant_guard` | Pass |

## V-2 gap: Stage 4 free text is not sealed

`REQUIREMENTS.md` V-2 asks for field-level encryption of sensitive fields and crypto-shred on offboarding. These
Stage 4 columns hold personal free text, much of it about children, and are stored in plain text:

| Module | Columns |
|---|---|
| M38 inclusion (IEP / ILP) | `support_goals.statement`, `support_goals.ai_draft_statement`, `support_accommodations.details`, `support_sessions.note`, `support_goal_progress.note` |
| M37 early years | `observations.text`, `diary_entries.note`, `day_summaries.text` |
| M35 tutor | `tutor_messages.text` |
| M34 proctoring | `proctoring_flags.reason` |
| M32 assignments | `submission_feedback.comment`, `peer_reviews.comment` |
| M30 discussions, M36 live, M44 surveys | `discussion_posts.body`, `live_summaries.summary`, `survey_answers.text` |

**Fix (planned, not built):** seal the columns as Stage 3 did, M38, M37, M35 and M34 first: `FieldCipher` under the
tenant key, a `^v1:` CHECK, entries in `ENCRYPTED_COLUMNS`, and the seed sealing them (D85). That means one migration
per module group, service changes and seed changes, so it is backend work split into its own tasks. The Owner chose
to seal every row above; the planner added `assignment_submissions.text`. **Planned (D132):** NEX-336 (M38, `0064`), NEX-337 (M37 + `pickup_checks.refused_reason`,
`0066`), NEX-338 (M35 + `proctoring_flags.review_note`, `0067`), NEX-339 (M30, M32 + `assignment_submissions.text`,
`0068`), NEX-340 (M36, M44, `0069`).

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

- **V-2 gap above:** NEX-336–NEX-340 planned (D132); release waits on them.
- **Replay cache (found in the NEX-336 review):** `idempotency_keys.response` keeps each write's full response,
  plaintext of sealed Stage 3 fields included, and old keys were never purged — NEX-341 (D133).
- Whole-table grants above (Owner review).
- Live proof of M41 (only in `ten-hm`, region `apac`, which the dev cell does not run) and M42 (only in SSO-only
  `ten-nb`): covered by route parity only.
- Carried over: external penetration test of public endpoints (now including the credential check); production KMS
  auto-unseal for OpenBao.
