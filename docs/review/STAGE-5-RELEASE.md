# Stage 5 — release checklist

> **Released 2026-12-17 — approved by the Owner (D191).** Open Owner items before the first production customer:
> §5 items 1–5.

> For the Owner's release review (NEX-461). Filled on 2026-12-17 on the Owner PC (Windows 11, Docker Desktop, Node 24,
> Python 3.12, PostgreSQL 16, OpenBao, Valkey, Keycloak, SeaweedFS) against `main` at `3600876b` (after NEX-494).
> Built, self-reviewed and merged by Claude under D188. Items marked **Owner** need a person or a decision, not a
> local test. Every Stage 5 task except this one is `done`.

## 1. Result at a glance

| Area | Result |
|---|---|
| Security rules V-1…V-7 | **Pass** — see [`STAGE-5-SECURITY.md`](STAGE-5-SECURITY.md): 19 Stage 5 columns sealed, 5 of them added by this review (D190: NEX-493, NEX-494); no new unguarded route; WORM archive; anonymous grievances keep no raiser |
| AI outputs (D140 rule 2) | **Pass** — all 10 stored Stage 5 AI outputs are labelled, keep reasons or their source and need a person's decision; Stage 5 calls no model yet. Assist eval (`nexus-ai-eval`, fake provider): **5 / 5** |
| Backend checks | **Pass** — `NEXUS_REQUIRE_DB=1 backend-check` on the `main` tree (NEX-494 branch, identical to `main` at `3600876b`): **1,341 passed, 0 skipped** |
| Frontend checks | **Pass** — `review:check` **4,470 passed** on NEX-460 (no frontend file changed since). Known load flake: a few UI tests (M31, P03, P06) can hit the 10 s timeout when the backend suite runs at the same time; each passes alone (Owner item 6) |
| Contract and route parity | **Pass** — 100 Stage 5 contracts (NEX-491, NEX-492; `FRONTEND_ONLY` unchanged, one shape fix); 218 Stage 5 routes, `MOCK_ONLY` empty (NEX-459) |
| Screens on real data (`e2e/real/stage5.spec.ts`) | **Pass** — NEX-460 live runs: `ten-ax` 10 screens, `ten-ls` 9, `ten-rv` 11, 0 backend 5xx; 11 of 15 modules. M51, M71, M72 and M89 are enabled only in SSO-only `ten-nb` (region `us`): covered by route and contract parity (Owner item 4) |
| Screens on demo data (`pnpm --dir frontend e2e`) | **Pass** — **73 passed** (3 m 41 s; budget 180 s, 41 s over): personas open every menu screen for each demo tenant, axe on every screen light and dark, languages en / hi / ta switching, pseudo-locale at 360 px, offline queue and sync, Control |
| Demo seed | **Pass** — dev database upgraded `0096` → `0098` through the sealing guards (each refused the old plaintext seed, as designed), re-seeded through OpenBao; a second `nexus-seed` gives the same counts; the 19 sealed Stage 5 columns hold only `v1:` values |
| Guides | **Pass** — API and database guides exist for all 15 modules (`docs/guides/{api,database}/people-ops/`); M49 and M87 database guides record the D190 columns |
| Packaging: install / upgrade / backup with migrations `0072`–`0098` | **Not run** — Owner item 5, as at Stages 3 and 4 |

## 2. Stage 5 build tasks

The board has 145 rows: 142 `done`, 2 `withdrawn` (NEX-487, NEX-490, merged by D186) and this task. The build step
(D173) is NEX-433–NEX-494:

| Area | Build tasks |
|---|---|
| M57–M59 writes in the mocks and screens (before the backend) | NEX-433–NEX-438, NEX-462, NEX-463 |
| Stage 5 access + DB and read APIs, one module part per task | NEX-439–NEX-455, NEX-469, NEX-471, NEX-477, NEX-481, NEX-483, NEX-485, NEX-488 |
| Writes on the real backend | NEX-464–NEX-468, NEX-470, NEX-472, NEX-473, NEX-475, NEX-476, NEX-478–NEX-480, NEX-482, NEX-484, NEX-486, NEX-489 |
| Guides split per module (D183) | NEX-474 |
| Demo seed, parity, real data | NEX-456–NEX-460, NEX-491, NEX-492 |
| Sealing found by this review (D190) | NEX-493, NEX-494 |

## 3. How the runs were done

Compose (database, Valkey, SeaweedFS test store on 57433, Keycloak and OpenBao), `alembic upgrade head` (`0098`),
`nexus-seed --clear`, `nexus-seed` twice, `nexus-keycloak-dev`, `nexus-ai-eval`, `backend-check` with the database,
then `pnpm --dir frontend e2e` (mock data). The NEX-460 real-data runs used `nexus-dev` per region (`in`, `eu`) and
`pnpm dev:real`.
**This PC:** after a restart Windows reserved TCP 58061–58460, so the Compose ports 58080 (Keycloak), 58200 (OpenBao)
and 58333 (storage) could not bind. The runs used a scratch Compose override (57480, 57420, 57433) with
`NEXUS_KEYCLOAK_URL`, `NEXUS_VAULT_URL` and `NEXUS_S3_ENDPOINT_URL`; no repository file changed (Owner item 7).

## 4. Fixes found by the release runs

- **V-2 (D190):** five notes about a person fell between the per-module sealing decisions — the M49 leave decision
  note (can restate a sealed medical reason) and four M87 aid notes. Sealed by NEX-493 (`0097`, `field_health`) and
  NEX-494 (`0098`, `tenant_data`), each with a plaintext guard, tests and live proof.
- **Keycloak dev users (NEX-460):** `nexus-keycloak-dev` gave a user with a one-word preferred name an empty last name,
  so Keycloak stopped Riverside's teacher at "Update Account Information". The dev tool now takes the last name from
  the legal name.
- **Contract parity (NEX-492):** `StockReorderSuggestionOut.ai_generated` accepted a row without the AI label; now
  required.

## 5. Owner items before release

1. Review the whole-table `INSERT` / `UPDATE` grants (`STAGE-5-SECURITY.md`, "Database grants"), with the Stage 4 list.
2. Confirm that M89 lab incident notes and M90 minutes stay plain as institutional records (D185), or ask for a sealing
   task like NEX-494.
3. Native-speaker review of the new Hindi and Tamil texts (`TRANSLATIONS.md`).
4. Live proof of M51, M71, M72 and M89: only `ten-nb` (SSO-only, region `us`) enables them. Optional: enable them in a
   password tenant of region `in` or `eu`, or run against a `us` cell with the test SSO, as Stage 4 did for M42.
5. Install / upgrade / backup test of the Compose images with migrations `0072`–`0098`, upgrading a Stage 4 install
   (carried as at D86 and D139).
6. Optional: raise the UI test timeout or lower the worker count so the full suites can run side by side without the
   M31 / P03 / P06 load flake.
7. This PC: free the reserved ports (`net stop winnat`, `net start winnat` as administrator) or move the dev Compose
   ports out of 58061–58460.
8. Release approval (records the D number, as D139 did for Stage 4). Then Stage 6 opens (Owner, D189).
