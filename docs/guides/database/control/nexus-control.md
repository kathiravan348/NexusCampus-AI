## Nexus Control database (`nexus_control`, `backend/control_migrations/`, D55)

Our own provider database, separate from every institution database (D22, V-1). Migrations `c0001`–`c0022`; the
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
| Launch reports (`c0023`; P15, D326) | `launch_reports` | `SELECT, INSERT, UPDATE, DELETE`; key server + tenant; counts and days only; the customer comes from the server's own record |
| Partners & analytics (`c0012`; P12, P16) | `partners`, `deal_registrations`, `commissions`, `business_metrics` | read only; partners see only their accounts' rows |
| Public trust centre (`c0022`; P14, D269, D289) | `public_components`, `public_incidents`, `public_certificates`, `public_report_files`, `public_sub_processors` | components `UPDATE (status)`; incidents `INSERT` + `UPDATE (status, resolved_at, updates)`, a trigger refuses to change a published update or a resolved incident; certificates `INSERT` + `UPDATE`; report files `DELETE` only (`nexus-control-trust-report` adds them as the owner); no customer data |
| Trust (`c0013`; P14) | `sub_processors`, `certifications`, `security_incidents`, `dpa_records` | read only; breach deadline set iff personal data affected (CHECK) |
| Provisioning, offboarding, moves (`c0014`, `c0018`–`c0020`; P04, P18) | `provisioning_jobs`, `offboarding_jobs`, `shred_certificates`, `portability_jobs` | jobs `INSERT` + column `UPDATE` of steps, status and their command; step names, order and status checked by `control_job_steps_valid` (CHECK); two different approvers before key destruction (CHECK); shred certificates `INSERT` only, 88-character Ed25519 signature |
| Commands (`c0015`, `c0017`; D60, D63) | `deployment_commands` | `INSERT` + `UPDATE (status, delivered_at, finished_at, result)` — never the signed `payload` or `signature`; lifetime ≤ 24 h (CHECK); `result` ≤ 4 KB; overdue rows become `expired` and fail the step that waited (NEX-139) |
| Access broker (`c0017`; P10) | `broker_requests`, `broker_sessions`, `break_glass_cases` | requests `INSERT` + `UPDATE (status, decided_at)`; never `M83` in scope (CHECK); sessions and break-glass read only |

The demo rows come from `backend/src/nexus/control/control_fixtures.json` (exported from the frontend mocks; fixtures
version checked on seed).
