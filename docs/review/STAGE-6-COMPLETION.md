# Stage 6 — completion check (NEX-737, D218, D283)

What was added after the Stage 6 release (D215, `18b93367`) by the completion rows NEX-711–736, and how each part is
proved. Checked by Claude on 2026-12-23. Open Owner items stay in [STAGE-6-RELEASE.md](STAGE-6-RELEASE.md) §5.

## 1. Result at a glance

| Check | Result |
|---|---|
| Frontend checks on `main` (`c7193fbc`) | Pass — format, lint, typecheck, 6,941 tests in 923 files, build |
| `backend-check` on `main` (`c7193fbc`, database required) | Pass — 1,644 tests; ruff and mypy clean |
| Browser tests (personas, access checks, three languages, offline) | Pass — 119 of 119 in 6.4 minutes; the 3-minute target is not met |
| Added routes | 23; each has a mock, a guide entry and a named test (§2) |
| Upgrade of a released Stage 6 install with demo data | Pass — no row lost, sealed fields and a stored file read the same (§4) |
| Backup and restore of that install | **Failed, then fixed here** — now every row comes back (§5) |
| Texts | `texts:export`: 10,747 texts; a second run changes nothing |

## 2. Added routes

| Module | Routes | Test (`backend/tests/db/`) |
|---|---|---|
| M54 canteen | `GET /pos-sale-refunds`, `POST /pos-sales/:id/refunds` | `m54/test_sale_refunds.py` |
| M56 cards and wallets | `POST /campus-cards`, `/campus-cards/:id/replace`, `/wallets`, `/wallets/bulk-open` | `m56/test_card_issue.py`, `m56/test_wallet_open.py` |
| M60 visitors | `GET /visitor-passes/:id/badge`, `/photo`; `POST …/photos/uploads`, `…/photos/:fileId/complete`, `…/photo/remove` | `m60/test_visitor_photos.py` |
| M61 health | `POST /medication-orders`, `/medication-orders/:id/end` | `m61/test_health_writes.py` |
| M62 wellbeing | `POST /behaviour-incidents/:id/escalate`, `/wellbeing-files/uploads`, `/wellbeing-files/:id/complete`; `GET /wellbeing-files/:id/file` | `m62/test_wellbeing_writes.py`, `m62/test_wellbeing_files.py` |
| M66 trips | `GET /trip-medical-summaries`, `/trip-refunds`; `POST /trips/:id/refunds` | `m66/test_trips_medical.py`, `m66/test_trips_refunds.py` |
| M68 internships | `GET /internships/:id/hours` | `m68/test_internships_hours.py` |
| M70 alumni | `POST /appeal-drafts/:id/send`, `/donations/:id/refund-entry` | `m70/test_alumni_appeals.py` |

Module-only routes: 110. `tests/security/test_stage6_route_permissions.py` calls each without the right and expects a
refusal.

## 3. Migrations `0117`–`0132`

New tables `wellbeing_files`, `pos_sale_refunds`, `pos_sale_refund_lines`, `trip_refunds` and `visitor_photos` have forced
row security and no DELETE grant; the refund tables are append-only by trigger. The other steps widen single grants or
add columns.

## 4. Upgrade test

A separate Compose project was installed from `18b93367` with demo data, then upgraded with today's tree and the same
command (`scripts/install.sh`). The demo seed was switched off before the upgrade, so the migrations alone kept the data.

- Schema `0119` → `0132` in 84 s, later → `0133`. Of 439 tables, only `audit_events` and `sessions` changed: the test's
  own sign-ins.
- One person signed in through Keycloak before and after: people, learners, clinic visits, allergies and enquiries gave
  the same answers, sealed fields included.
- A 90 kB file stored before the upgrade had the same SHA-256 after it.

## 5. Defects found and fixed here

1. **`nexus-agent restore` and `diagnostics` did not start in the image**: they looked for the migration files in the
   Python packages folder. The image now sets `NEXUS_BACKEND_ROOT`. Test: `tests/agent/test_image_paths.py`.
2. **A backup with scholarship data could not be restored, and such an institution could not be moved to another
   install.** Ten table rules read rows of other tables that were not loaded yet. They are now lifted during the load and
   put back, with every loaded row checked.
3. **Automatic numbers.** Moving an institution with wallet entries was refused, and after a restore the numbers began at
   1 again, so a new wallet entry would have sorted before the old ones. They now continue after the highest one.

The old tests ran on a database without sealed rows, so they never met these. `tests/db/test_m84_full_restore.py` now
uses every demo row. The upgraded install was then backed up and restored: 442 tables, 7,002 rows, equal counts.

## 6. Findings with a task

| Finding | Task |
|---|---|
| An institution that is not a demo gets its built-in roles once, with Stage 1 rights only for teachers and learners; an upgrade adds no new rights to them | NEX-784 |
| The Compose install has no install agent service or folder, although its README says so: licence check, update check and scheduled backup do not run by themselves | NEX-785 |

Not tested: Helm on a live cluster, live payment, SMS and AI providers, native-speaker review (Owner).
