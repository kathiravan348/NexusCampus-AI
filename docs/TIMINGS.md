# NexusCampus — Startup & test timings

> Living log for `AGENTS.md` §8a (D37). Budgets are **soft**: a slower run prints `WARN: over budget` and never fails.
> Budgets live in `frontend/scripts/timing-budgets.ts` (browser boot: `apps/campus/src/bootTiming.ts`); change both
> here and there in the task that changes them. Re-measure with `fnm exec --using=24 -- pnpm --dir frontend timings:measure`.

## How times are printed
- Every start, build, test and check command is wrapped by `frontend/scripts/time-run.ts` and prints
  `[timing] <label>: X.XXs (budget Y.Ys — OK | WARN: over budget)`; the exit code is the command's own.
- Servers (`dev`, `preview`, Storybook `dev`) print `[timing] <label> ready: …` when their ready line appears
  (`--ready-pattern`); the measure script also passes `--exit-after-ready` and ends the whole process tree.
- `review:check` runs its steps with `--sequence` and prints a per-step table plus the total.
- `task:check` (D194, NEX-537) is the per-task check: the same table, with Vitest only for the apps and packages the
  branch changed since its merge base with `main` (`NEXUS_CHECK_BASE` overrides; every test when a root config or
  the lockfile changed) and the build only when an app, a UI package, i18n, a Vite config or a `package.json`
  changed. Not `vitest --changed`: nearly every test imports the contracts barrel, so it picked 530 of 650 files for a
  one-line contracts edit. Measured: contracts-only change 2m 06s (104 files, 1,964 tests) vs ~8m 30s for
  `review:check`. The full `review:check` runs on `main` after merge.
- Root Vitest runs (`pnpm test`, `check:test`) add a reporter block: time per project, the 5 slowest test files and
  the `check:test` budget. Per-package `test` prints `[timing] test:<package>`.
- The campus dev build logs `[timing] boot:campus …` in the browser console (navigation start → entry → MSW ready →
  React mounted). Production builds log nothing.

## Soft budgets

| Key | What | Budget |
|---|---|---|
| `dev:campus` | campus Vite dev server ready | 8s |
| `preview:campus` | campus preview server ready (after build) | 5s |
| `dev:storybook` | Storybook dev server ready | 30s |
| `boot:campus` | browser dev cold boot to React mounted | 3s |
| `build:campus` | campus production build | 45s |
| `build:storybook` | static Storybook build | 2m |
| `build:all` | `pnpm build` (all packages) | 3m |
| `check:format` | Prettier check | 30s |
| `check:lint` | ESLint (all packages + `scripts/`), token/class checks | 1m 30s |
| `check:typecheck` | `tsc` (all packages + `scripts/`) | 1m 30s |
| `check:test` | workspace Vitest run | 2m |
| `review:check` | format → lint → typecheck → test → build | 7m |
| `check:test:changed` | Vitest for the changed apps and packages only (D194) | 2m |
| `task:check` | format → lint → typecheck → affected tests → build when needed (D194) | 3m |
| `test:pkg` | one package's `test` | 45s |
| `e2e` | Playwright smoke / languages / offline (NEX-021, NEX-040) | 3m |
| `dev:control` | Nexus Control dev server (NEX-071) | 8s |
| `build:control` | Nexus Control production build (NEX-071) | 45s |
| `preview:control` | Nexus Control preview server (NEX-071) | 5s |
| `backend:start` | `nexus-dev`: FastAPI ready (NEX-042) | 15s |
| `backend:check` | `backend-check`: ruff format + ruff lint + mypy strict + pytest on up to 8 xdist workers (NEX-042, NEX-538) | 3m |
| `compose:up` | `nexus-compose-up`: PostgreSQL + Redis healthy (NEX-042) | 1m 30s |
| `api:list:p95` | p95 of every list endpoint, first page (`pageSize=50`), demo data, 20 calls each (NEX-065) | 300ms |
| `load:4g` | cold first load of the built app to the sign-in button, 4G profile (150 ms RTT, 1.6 Mbit/s down, 750 kbit/s up) (NEX-065) | 6s |
| `control:backend:start` | `nexus-control-dev`: Control FastAPI ready (NEX-137) | 15s |
| `control:compose:up` | `deploy/control/scripts/install.{sh,ps1}`: Control Compose stack healthy (NEX-137) | 1m 30s |
| `control:api:list:p95` | p95 of every Control list endpoint (41 endpoints × 20 calls, demo data) (NEX-137) | 300ms |
| `agent:api:p95` | M84 agent `/agent/health`, `/agent/update`, `/agent/commands` p95 (NEX-137) | 300ms |
| `control:load:4g` | cold first load of built Control app to sign-in on 4G profile (NEX-137) | 6s |

## Measured baselines

Owner PC (Windows 11, Node 24.21, pnpm), 2026-11-20, `timings:measure` (cold = bundler caches removed first).

| Place | Key | Cold | Warm | Budget | Status |
|---|---|---|---|---|---|
| campus dev server | `dev:campus` | 0.75s | 0.37s | 8s | OK |
| campus build | `build:campus` | 5.44s | — | 45s | OK |
| campus preview (built) | `preview:campus` | 0.36s | 0.36s | 5s | OK |
| Storybook dev server (manager ready; stories compile on first open) | `dev:storybook` | 2.77s | 1.64s | 30s | OK |
| campus browser dev boot (entry 1.47s → MSW ready 1.61s → mounted) | `boot:campus` | 1.63s | — | 3s | OK |

| `review:check` step | Time | Budget | Status |
|---|---|---|---|
| check:format | 2.83s | 30s | OK |
| check:lint | 8.92s | 1m 30s | OK |
| check:typecheck | 6.40s | 1m 30s | OK |
| check:test (160 files) | 39.02s | 2m | OK |
| build:all (campus 5.8s, Storybook 7.8s, in parallel) | 7.96s | 3m | OK |
| **total** | **1m 05.1s** | 7m | OK |

| Review build | Key | Time | Budget | Status |
|---|---|---|---|---|
| `review:start` build step (`--mode review`) | `build:campus` | 4.90s | 45s | OK |
| `review:start` preview ready | `preview:campus` | 0.37s | 5s | OK |
| `pnpm e2e` (24 tests: smoke ×10, rtl ×2, pseudo ×6, offline ×2, a11y ×4; incl. review build + dev server) | `e2e` | 28.87s | 3m | OK |

Per package (`pnpm --filter <pkg> test`): campus 23.62s (70 files), ui-core 6.74s. In the workspace run, campus holds
~85% of summed file time; slowest files are the M04/M03 studio pages and M02 role/user screens (~3–3.6s each).
Since the Stage 3 build (2,061 tests, NEX-210 run 2026-11-26): `check:test` 4m 01s — **WARN over the 2m soft budget**
(format 7.4s, lint 20.8s, typecheck 24.0s, build 12.9s). Growth comes from Stage 3 screens, not one task; under that load
two `control` page tests can time out and pass when re-run alone. Budget review: Stage 4 harden task.

NEX-259 (2026-11-28, 2,211 tests): `check:test` 3m 57.5s, **over the 2m soft budget**.
`review:check` passed in 4m 39.2s (format 3.12s, lint 14.40s, typecheck 11.87s, build 12.29s).
NEX-235 (2026-11-30, 2,732 tests): `check:test` 2m 04.4s, **just over the 2m soft budget**; `review:check` 2m 54.0s.

## Backend (NEX-042)

| Place | Key | Time | Budget | Status |
|---|---|---|---|---|
| `uv run --project backend backend-check` (format 0.10s · lint 0.09s · typecheck 0.59s · test 4.30s, 19 tests) | `backend:check` | 5.08s | 3m | OK |
| `backend-check`, 1,341 tests with the DB (NEX-538, 2026-12-17): serial (`NEXUS_TEST_WORKERS=0`) test 8m 40s · 8 xdist workers test 3m 13s–3m 32s (4 runs) | `backend:check` | 3m 20s | 3m | WARN |
| `uv run --project backend nexus-dev` to ready | `backend:start` | 1.60s | 15s | OK |
| `uv run --project backend nexus-compose-up` (PostgreSQL + Redis healthy) | `compose:up` | 18.29s | 1m 30s | OK |
| `nexus-compose-up` with Keycloak (NEX-045; PostgreSQL + Redis + Keycloak healthy) | `compose:up` | 32.64s | 1m 30s | OK |
| Self-hosted install `deploy/compose/scripts/install.sh` with demo seed (NEX-064; images cached, all 7 services healthy) | `compose:up` | 74.87s fresh · 17.26s re-run | 1m 30s | OK |

## Real mode on demo data (NEX-065)

Measured with the opt-in `e2e/real/perf.spec.ts` (`pnpm --dir frontend e2e:real perf.spec.ts`; backend `nexus-dev`,
app `dev:real` on 3100, built app `pnpm --filter campus real:build` + `real:preview` on 3101).

| Place | Key | Time | Budget | Status |
|---|---|---|---|---|
| 24 list endpoints × 20 calls via the dev proxy (slowest: `usage` p95 39 ms, `roles` 28 ms) | `api:list:p95` | 11–29 ms | 300ms | OK |
| Built real-mode app, cold, 4G profile, 322 KiB transferred | `load:4g` | 2.18s | 6s | OK |
| Nexus Control dev server, warm, Owner PC (NEX-071) | `dev:control` | 0.36s | 8s | OK |
| Nexus Control production build (NEX-071) | `build:control` | 3.14s | 45s | OK |
| Nexus Control preview server (NEX-137) | `preview:control` | 0.32s | 5s | OK |
| Nexus Control backend (`nexus-control-dev`) to ready (NEX-137) | `control:backend:start` | 1.07s | 15s | OK |
| 41 Control list endpoints × 20 calls via dev proxy (slowest: `accounts` p95 18.5 ms, overall p95 12.0 ms) (NEX-137) | `control:api:list:p95` | 8.5–18.5 ms | 300ms | OK |
| M84 agent calls: `/agent/health` p95 70.4 ms, `/agent/update` p95 12.5 ms, `/agent/commands` p95 8.2 ms (NEX-137) | `agent:api:p95` | 8.2–70.4 ms | 300ms | OK |
| Built real-mode Control app, cold, 4G profile, 356 KiB transferred (NEX-137) | `control:load:4g` | 2.37s | 6s | OK |
| Control Compose install `deploy/control/scripts/install.ps1` (OpenBao root revoked, NEX-110/137) | `control:compose:up` | 60.83s fresh · 22.77s re-run | 1m 30s | OK |
| Product Compose install `deploy/compose/scripts/install.ps1` (OpenBao root revoked, NEX-110/137) | `compose:up` | 93.10s fresh (with image build) · 8.78s re-run | 1m 30s | OK |

## Reserved (no surface yet — fill in the task that adds it)

| Place | Key | Cold | Warm | Budget | Measured in |
|---|---|---|---|---|---|
| _(none)_ | | | | | |

## Change log

| Date | Task | Change |
|---|---|---|
| 2026-11-20 | NEX-032 | Harness, budgets and first baselines. |
| 2026-11-20 | NEX-021 | `e2e` and `review:start` baselines; `e2e` moved from reserved to measured. |
| 2026-11-20 | NEX-042 | `backend:start`, `backend:check`, `compose:up` measured (moved from reserved). |
| 2026-11-20 | NEX-045 | `compose:up` with Keycloak: 32.64s. |
| 2026-11-21 | NEX-064 | `compose:up` self-hosted install: 74.87s fresh with demo seed, 17.26s re-run. |
| 2026-11-21 | NEX-065 | `api:list:p95` (300ms) and `load:4g` (6s) budgets added and measured. |
| 2026-11-23 | NEX-137 | Control & agent real-mode budgets (`control:backend:start`, `control:compose:up`, `control:api:list:p95`, `agent:api:p95`, `control:load:4g`, `preview:control`) added and measured. |
| 2026-11-23 | NEX-145 | `backend:check` passed 515 tests in 3m 09.4s total, 9.4s over the 3m soft budget while the frontend gate and live checks also ran. |
| 2026-12-02 | NEX-282 | `backend:check` passed 687 tests in 4m 15.5s total (test 4m 12.3s), over the 3m soft budget while `review:check` also ran in parallel. |
| 2026-12-02 | NEX-283 | `backend:check` passed 691 tests in 2m 45.0s (OK); `review:check` passed in 2m 42.5s (`check:test` 2m 11.7s, over the 2m soft budget while running concurrently with `backend:check`). |
| 2026-12-02 | NEX-284 | `backend:check` passed 695 tests in 4m 27.3s (over the 3m soft budget while running concurrently with `review:check`); `review:check` passed in 2m 28.6s (OK). |
| 2026-12-02 | NEX-304 | `backend:check` passed 696 tests in 3m 29.6s (test 3m 22.2s, over the 3m soft budget while running concurrently with `review:check`); `review:check` passed in 2m 26.3s (OK). |
| 2026-12-02 | NEX-303 | `backend:check` passed 700 tests in 4m 15.5s (test 4m 13.5s, over the 3m soft budget while running concurrently with `review:check`); `review:check` passed in 2m 47.3s (`check:test` 2m 09.3s, over the 2m soft budget while running concurrently with `backend:check`). |
| 2026-12-02 | NEX-285 | `backend:check` passed 706 tests in 4m 34.9s (test 4m 33.3s, over the 3m soft budget while running concurrently with `review:check`); `review:check` passed in 2m 52.4s (`check:test` 2m 21.6s, over the 2m soft budget while running concurrently with `backend:check`). |
| 2026-12-02 | NEX-286 | `backend:check` passed 712 tests in 2m 55.2s (OK, run alone); `review:check` passed in 2m 51.8s (`check:test` 2m 20.2s, over the 2m soft budget while running concurrently with `backend:check`). |
| 2026-12-03 | NEX-288 | `backend:check` passed 725 tests in 3m 00.9s (test 2m 59.2s, run alone; 0.9s over the 3m soft budget as the suite grows); `review:check` passed in 2m 40.8s (`check:test` 2m 11.4s, over the 2m soft budget, known). |
| 2026-12-03 | NEX-305 | `backend:check` passed 734 tests in 3m 02.3s (test 3m 00.7s, run alone; 2.3s over the 3m soft budget as the suite grows); `review:check` passed in 2m 26.5s (`check:test` 1m 59.6s, OK). |
| 2026-12-03 | NEX-290 | `backend:check` passed 742 tests in 4m 52.3s (test 4m 50.4s, over the 3m soft budget while running concurrently with `review:check`); `review:check` passed in 2m 41.3s (`check:test` 2m 10.6s, over the 2m soft budget, known). |
| 2026-12-03 | NEX-289 | `backend:check` passed 748 tests in 3m 16.7s (test 3m 15.1s, run alone; 16.7s over the 3m soft budget as the suite grows); `review:check` passed in 2m 37.9s (`check:test` 2m 11.1s, over the 2m soft budget, known). |
| 2026-12-03 | NEX-291 | `review:check` passed 2,854 tests in 2m 46.5s (`check:test` 2m 12.0s, over the 2m soft budget, known); frontend only. |
| 2026-12-03 | NEX-308 | `review:check` passed 2,865 tests in 2m 58.7s (`check:test` 2m 12.6s, over the 2m soft budget, known); frontend only. |
| 2026-12-03 | NEX-309 | `review:check` passed 2,878 tests in 2m 57.8s (`check:test` 2m 12.2s, over the 2m soft budget, known); frontend only. |
| 2026-12-03 | NEX-292 | `review:check` passed 2,888 tests in 3m 14.8s (`check:test` 2m 24.4s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-310 | `review:check` passed 2,898 tests in 3m 20.8s (`check:test` 2m 30.6s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-311 | `review:check` passed 2,907 tests in 3m 21.1s (`check:test` 2m 34.0s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-312 | `review:check` passed 2,918 tests in 3m 01.7s (`check:test` 2m 19.3s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-293 | `review:check` passed 2,926 tests in 2m 55.7s (`check:test` 2m 25.9s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-313 | `review:check` passed 2,930 tests in 3m 08.6s (`check:test` 2m 20.2s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-314 | `review:check` passed 2,937 tests in 2m 34.2s (`check:test` 1m 52.9s, within the 2m soft budget). Frontend only. |
| 2026-12-03 | NEX-294 | `review:check` passed 2,942 tests in 3m 01.2s (`check:test` 2m 16.7s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-315 | `review:check` passed 2,951 tests in 3m 03.8s (`check:test` 2m 19.7s, over the 2m soft budget, known). Frontend only. |
| 2026-12-03 | NEX-318 | `review:check` passed 2,962 tests in 2m 39.7s (`check:test` 2m 08.5s, over the 2m soft budget, known). Campus entry chunk 1,238,686 B (from 2.1 MB); default 2 MiB precache limit restored. Frontend only. |
| 2026-12-05 | NEX-336 | `backend:check` passed 982 tests in 4m 49.2s (test 4m 47.8s), over the 3m soft budget. `review:check` passed in 2m 58.4s (`check:test` 2m 27.3s, over the 2m soft budget). The live clear, migration, reseed and cleanup took 10.77s. |
| 2026-12-05 | NEX-341 | `backend:check` passed 985 tests in 4m 43.5s (format 0.23s, lint 0.23s, typecheck 1.93s, test 4m 41.1s), over the 3m soft budget. `review:check` passed in 3m 03.1s (`check:test` 2m 33.0s, over the 2m soft budget). |
| 2026-12-05 | NEX-342 | `backend:check` passed 988 tests in 4m 49.4s (format 0.24s, lint 0.24s, typecheck 1.58s, test 4m 47.3s), over the 3m soft budget. `review:check` passed in 2m 43.0s (`check:test` 2m 16.2s, over the 2m soft budget). |
| 2026-12-05 | NEX-337 | `backend:check` passed 991 tests in 4m 58.3s (format 0.24s, lint 0.24s, typecheck 2.17s, test 4m 55.7s), over the 3m soft budget. `review:check` passed in 3m 13.6s (`check:test` 2m 44.0s, over the 2m soft budget). |
| 2026-12-05 | NEX-338 | `backend:check` passed 997 tests in 7m 11.3s (format 0.26s, lint 0.24s, typecheck 2.55s, test 7m 08.2s; overlapped with `review:check`), over the 3m soft budget. `review:check` passed in 3m 17.0s (`check:test` 2m 45.4s, over the 2m soft budget). |
| 2026-12-05 | NEX-339 | `backend:check` passed 1003 tests in 5m 13.8s (format 0.25s, lint 0.25s, typecheck 2.49s, test 5m 10.8s), over the 3m soft budget. `review:check` passed in 2m 58.0s (`check:test` 2m 28.2s, over the 2m soft budget). |
| 2026-12-05 | NEX-340 | `backend:check` passed 1007 tests in 5m 56.4s (format 0.25s, lint 0.26s, typecheck 2.23s, test 5m 53.6s), over the 3m soft budget. `review:check` passed in 3m 50.7s (`check:test` 3m 14.9s, over the 2m soft budget). |
| 2026-12-05 | NEX-344 | `backend:check` passed 1,010 tests in 7m 21.8s (format 0.25s, lint 0.25s, typecheck 1.24s, test 7m 20.0s), over the 3m soft budget. `review:check` passed in 3m 23.6s (`check:test` 2m 49.8s, over the 2m soft budget). Product `compose:up` with SeaweedFS took 109.80s fresh with image builds, over the 90s soft budget. The API replacement rerun took 49.72s and the rerun after restoring the storage volume took 49.98s. |
| 2026-12-06 | NEX-345 | `backend:check` passed 1,012 tests in 4m 55.4s (format 0.25s, lint 0.27s, typecheck 1.06s, test 4m 53.8s), over the 3m soft budget. `review:check` passed 3,070 tests in 3m 05.1s (`check:test` 2m 34.8s, over the 2m soft budget). Live migration, reseed, OpenBao and API proof took 11.83s. |
| 2026-12-06 | NEX-346 | `backend:check` passed 1,019 tests in 5m 14.4s (format 0.27s, lint 0.27s, typecheck 1.31s, test 5m 12.5s), over the 3m soft budget. `review:check` passed 3,070 tests in 3m 13.9s (`check:test` 2m 32.3s, over the 2m soft budget). Live migration, reseed, OpenBao and API proof took 11.30s. |
| 2026-12-06 | NEX-347 | `backend:check` passed 1,019 tests in 5m 03.0s (format 0.30s, lint 0.28s, typecheck 2.55s, test 4m 59.9s), over the 3m soft budget. `review:check` passed 3,070 tests in 3m 06.6s (`check:test` 2m 21.6s, over the 2m soft budget). Live clear, double seed, OpenBao and API proof took 12.86s. |
| 2026-12-06 | NEX-348 | `backend:check` passed 1,019 tests in 11m 21.2s (format 0.48s, lint 0.49s, typecheck 2.40s, test 11m 17.9s; Helm test 2.71s), over the 3m soft budget. `review:check` passed 3,070 tests in 2m 48.8s (`check:test` 2m 18.8s, over the 2m soft budget). |
| 2026-12-09 | NEX-431 | Fresh review verification passed all 4,350 frontend tests in 5m 24.6s total. Tests took 4m 26.4s against a 2m soft budget. One Windows process-cleanup test timed out during the builder run and passed in the isolated rerun and full review check. |
| 2026-12-09 | NEX-384 | Builder frontend 5m 17.3s, with tests at 4m 05.1s against a 2m soft budget. Database-backed backend check 7m 11.8s against a 3m soft budget. Campus dev preview ready in 0.59s. Final frontend review passed 4,359 tests in 4m 47.7s total, with 3m 56.7s for tests. |
| 2026-12-09 | NEX-432 | Full frontend check passed 4,372 tests in 4m 56.1s total. Tests took 3m 52.4s against the 2m soft budget. The 253 backend parity tests passed. |
| 2026-12-09 | NEX-385 | Final frontend check passed 4,380 tests in 6m 10.9s. Tests took 4m 01.1s against the 2m soft budget. All 1,019 database-backed backend tests passed (check 10m 33.8s against the 3m budget). Campus preview started in 0.64s and the Storybook build took 1m 15.4s. The earlier sandboxed process-cleanup timeout passed on the isolated rerun and in the final full check. |
| 2026-12-09 | NEX-386 | All 73 review-browser tests passed in 8m 57.2s with four workers and installed Chrome, above the 3m soft budget. The final frontend check passed 4,385 tests in 6m 34.7s. Its tests took 4m 12.1s, above the 2m soft budget. |
| 2026-12-09 | NEX-433 | Format 17.37s, lint 25.11s, typecheck 32.47s, and the test step 5m 49.4s. The run stopped at 7m 04.3s on the Windows process-cleanup timeout. Its file passed in 2.47s outside the sandbox. Build passed in 3m 05.7s with Storybook at 3m 05.0s. The test, Storybook, build and total steps exceeded their soft budgets. |
| 2026-12-09 | NEX-433 review | The full frontend check passed 4,399 tests in 6m 00.8s. The test step took 4m 11.6s against the 2m soft budget. Storybook built in 1m 15.1s. |
| 2026-12-09 | NEX-434 review | The full frontend check passed 4,406 tests in 6m 37.5s. Frontend tests took 4m 14.3s against the 2m soft budget. All 1,019 database-backed tests passed with a total check time of 6m 43.2s against the 3m budget. Storybook built in 1m 25.0s and Campus preview was ready in 0.75s. |
| 2026-12-10 | NEX-436 | Frontend verification passed in 7m 03.7s (format 16.68s, lint 16.65s, types 31.55s, tests 4m 40.4s, build 1m 18.4s). Tests and total exceeded their soft budgets. All 1,019 database-backed tests passed in 10m 22.7s, above the 3m budget. Campus dev was ready in 0.75s. |
| 2026-12-10 | NEX-437 | Frontend verification passed 4,443 tests in 5m 12.1s. The test step took 3m 14.4s against the 2m budget. All 1,019 database-backed tests passed in 5m 38.6s against the 3m budget. The 253 backend parity tests passed. |
| 2026-12-10 | NEX-463 | Frontend verification passed 4,446 tests in 5m 41.6s. The test step took 3m 48.5s against the 2m budget. All 1,019 database-backed tests passed in 7m 55.2s against the 3m budget. Campus dev was ready in 0.53s. |
| 2026-12-10 | NEX-463 review | Frontend verification passed 4,446 tests in 5m 32.0s. The test step took 3m 37.4s against the 2m budget. All 1,019 database-backed tests passed in 8m 15.8s against the 3m budget. |
| 2026-12-10 | NEX-444 | Frontend verification passed 4,453 tests in 6m 15.2s. Its test step took 4m 27.6s against the 2m soft budget. All 1,064 database-backed backend tests passed in 6m 31.5s against the 3m soft budget, including the appraisal migration round trip. |
| 2026-12-10 | NEX-467 | Frontend verification passed 4,453 tests in 6m 56.4s with six Vitest workers. Its test step took 4m 51.4s against the 2m soft budget. The DB-required backend check passed 1,069 tests in 15m 27.9s against the 3m soft budget. |
| 2026-12-10 | NEX-445 | Frontend verification passed 4,453 tests in 6m 07.0s on the six-worker rerun. The test step took 4m 16.5s against the 2m soft budget. The DB-required backend check passed 1,075 tests in 11m 57.2s against the 3m soft budget. |
| 2026-12-10 | NEX-468 | Frontend verification passed 4,453 tests in 7m 57.1s on the six-worker rerun against a 7m soft budget. Its test step took 5m 52.2s against the 2m soft budget. The DB-required backend check passed 1,081 tests in 12m 41.9s against the 3m soft budget. |
| 2026-12-10 | NEX-446 | Frontend verification passed 4,453 tests and built in 5m 10.6s total. Tests took 3m 37.9s against the 2m soft budget. The DB-required backend check passed 1,087 tests in 6m 10.8s against the 3m soft budget, including the inventory migration round trip. |
| 2026-12-11 | NEX-469 | Frontend verification passed 4,453 tests and built in 4m 59.5s total. Tests took 3m 31.7s against the 2m soft budget. The DB-required backend check passed 1,093 tests in 6m 00.7s against the 3m soft budget, including the counts and audits migration round trip. |
| 2026-12-11 | NEX-470 | Frontend verification passed 4,453 tests and built in 5m 42.6s total. Tests took 3m 42.4s against the 2m soft budget. The DB-required backend check passed 1,100 tests in 7m 42.1s against the 3m soft budget. |
| 2026-12-11 | NEX-447 | Frontend verification passed 4,453 tests and built in 4m 58.1s total. Tests took 3m 25.4s against the 2m soft budget. The DB-required backend check passed 1,105 tests in 6m 56.8s against the 3m soft budget. |
| 2026-12-11 | NEX-471 | Frontend verification passed 4,453 tests and built in 4m 35.8s total. Tests took 3m 10.0s against the 2m soft budget. The DB-required backend check passed 1,110 tests in 7m 53.3s against the 3m soft budget, including the procurement orders migration round trip. |
| 2026-12-11 | NEX-472 | Frontend verification passed 4,453 tests and built in 5m 36.5s on retry after a Windows process-cleanup timeout. Tests took 3m 52.0s against the 2m soft budget. The DB-required backend check passed 1,116 tests in 8m 26.8s against the 3m soft budget. |
| 2026-12-11 | NEX-473 | Frontend verification passed in 5m 17.5s on retry after a Windows process-cleanup timeout. Tests took 3m 30.7s against the 2m soft budget. The standalone DB-required backend check passed 1,121 tests in 7m 13.0s against the 3m soft budget. |
| 2026-12-11 | NEX-448 | Frontend verification passed in 5m 45.3s. Tests took 3m 52.9s against the 2m soft budget. The DB-required backend check passed 1,126 tests in 9m 19.5s against the 3m soft budget, including the facilities migration round trip. |
| 2026-12-11 | NEX-475 | Frontend verification passed 4,453 tests and built in 4m 42.8s with ten Vitest workers and Windows process-tree controls available. Tests took 3m 07.5s against the 2m soft budget. The DB-required backend check passed 1,131 tests in 7m 11.8s against the 3m soft budget, including the booking lifecycle, daylight-saving and concurrency checks. |
| 2026-12-11 | NEX-476 | Frontend verification passed 4,453 tests and built in 4m 35.7s. Tests took 3m 00.6s against the 2m soft budget. The DB-required backend check passed 1,138 tests in 9m 03.2s against the 3m soft budget, including maintenance replay, concurrency, status and triage checks. |
| 2026-12-11 | NEX-449 | Frontend verification passed 4,453 tests and built in 5m 29.1s on retry after a Windows process-cleanup timeout. Tests took 3m 49.6s against the 2m soft budget. The DB-required backend check passed 1,144 tests in 7m 19.0s against the 3m soft budget, including M89 access, constraints and the migration round trip. |
| 2026-12-11 | NEX-477 | Frontend verification passed 4,453 tests and built in 6m 07.9s on retry after a Windows process-cleanup timeout. Tests took 4m 09.8s against the 2m soft budget. The DB-required backend check passed 1,151 tests in 9m 47.8s against the 3m soft budget, including practical sign-off permissions, progress, constraints and the migration round trip. |
| 2026-12-11 | NEX-478 | Frontend verification passed 4,453 tests and built in 6m 17.1s on retry after a Windows process-cleanup timeout. Tests took 4m 18.8s against the 2m soft budget. The DB-required backend check passed 1,155 tests in 13m 44.8s against the 3m soft budget, including practical write scope, replay, progress and concurrency. |
| 2026-12-12 | NEX-450 | Frontend verification passed 4,453 tests and built in 6m 18.0s on retry after a Windows timing-harness timeout. Tests took 4m 19.2s against the 2m soft budget. The DB-required backend check passed 1,162 tests in 12m 46.0s against the 3m soft budget, including M63 visibility, sealing, constraints and the migration round trip. |
| 2026-12-16 | NEX-450 review | The full frontend attempt took 13m 17.8s. All 11 timed-out files passed in the D118 rerun, followed by the builds, in 3m 04.8s. The DB-required backend check passed 1,164 tests in 13m 28.8s. The standalone live Vault test was skipped because the dev Vault service was unavailable. |
| 2026-12-16 | NEX-456 | Frontend verification passed 4,454 tests and all builds in 14m 23.9s on retry. Tests took 11m 38.5s against the 2m soft budget. The DB-required backend check passed 1,156 tests in 14m 31.4s. The standalone live OpenBao Transit test passed separately on the temporary endpoint. |
| 2026-12-16 | NEX-479 | Frontend verification passed 4,454 tests and all builds in 8m 34.7s. Tests took 6m 56.3s against the 2m soft budget. The DB-required backend check passed 1,170 tests with zero skips in 8m 12.3s. |
| 2026-12-16 | NEX-480 | Frontend verification passed 4,455 tests and all builds in 8m 22.5s. Tests took 6m 50.1s against the 2m soft budget. The DB-required backend check passed 1,177 tests with zero skips in 7m 28.0s. |
| 2026-12-17 | NEX-565 | `task:check` passed in 4m 18.2s against the 3m soft budget. The affected contract, mock and service suites passed 3,635 tests in 3m 28.6s against the 2m soft budget. |
| 2026-12-19 | NEX-534 | All 73 review-browser tests passed in 5m 11.2s with 12 workers and bundled Chromium, above the 3m soft budget (admin menus now open 70+ screens sequentially with Stage 6). |
| 2026-12-21 | NEX-654 | Full backend-check passed 1,589 tests in 6m 12.5s against the 3m soft budget. The targeted security and DB suite passed 54 tests in 152.87s, seed regressions passed 14 in 69.86s, and task:check passed in 36.30s. |
| 2026-12-21 | NEX-655 | `task:check` passed in 7m 03.8s against the 3m soft budget: affected tests 3m 11.7s (budget 2m), build 3m 15.1s (budget 3m), including Storybook 3m 14.5s (budget 2m). Focused NoticesTab tests passed 3/3 in 7.97s. |
| 2026-12-23 | NEX-683 | The review-browser run with the Stage 7 menus took 8.0m for 73 tests (12 workers): 71 passed, 2 stopped on a blank first page (cause and fix: NEX-736, D282). |
| 2026-12-23 | NEX-736 | The same screens now run as 119 shorter tests in 6.4m, all passed, against the 3m soft budget (10 repeated administrator tours removed, long tours in parts). |
| 2026-12-25 | NEX-798 | People batch review:check took 9m against 7m. 7,057 of 7,060 tests passed. Timing script passed outside sandbox (0.81s), catalogue parity passed after refresh. Theme repair follows. Backend check took 14m 38.7s against 3m while running concurrently. |
| 2026-12-25 | NEX-800 | Static Storybook build exceeded its 2m soft budget (over 3m). Five isolated paper stories passed Chrome layout and PDF checks. |
| 2026-12-25 | NEX-821 | task:check 6m45.6s (3m budget), build 4m29.8s (3m), static Storybook 4m29.5s (2m). All passed. |
| 2026-12-25 | NEX-822 | task:check 8m06.6s vs 3m, changed tests 6m51.5s vs 2m. Route export corrected and targeted tests passed. |
| 2026-12-25 | NEX-821–825 | Sequential full reruns on main passed. backend-check 9m11.2s (3m), review:check 9m12.9s (7m), tests 5m29.1s (2m), build 3m22.7s (3m). Earlier parallel checks failed. |
| 2026-12-25 | NEX-826–830 on main | Sequential full checks passed. Backend 9m30.5s (tests 9m28.6s), frontend 10m43.9s (tests 5m49.7s, build 3m56.0s). Soft budgets exceeded. |
| 2026-12-26 | NEX-831–837 on main | First run failed: tenant policy name on 13 trip tables, 12 trip reads open to API clients, access-list count, test types, theme classes. Fixed on review/NEX-831-837-theme. Backend rerun passed 9m52.2s; frontend format, lint, types, build (5m00.9s) passed, tests 7,244 of 7,245 in 8m22s, the failing theme test passed after the fix. |
| 2026-12-26 | NEX-838–842 on main | Backend passed 22m07s (2,141 passed, 2 skipped). Frontend passed separately 10m19s (7,267 tests 6m10s, build 3m43.1s, Storybook 3m42.4s). Soft budgets exceeded. Earlier timeouts in server cleanup and trip writes cleared without test changes. |
| 2026-12-26 | NEX-843–846, 875 on main | Backend 10m12s: 2,147 passed; 6 storage tests failed only because the run pointed at a stopped test store, and passed against the right one. Frontend passed: format 23s, lint 10s, types, 1,060 test files, build 4m21.5s (Storybook 4m21.2s). Backend tests ran next to frontend static checks. |
| 2026-12-26 | NEX-847–850, 882 (stage close) | Backend 11m07.1s: 2,161 passed. Frontend passed: format 33.6s, lint 15.7s, types 18.1s, tests 6m35.8s (7,302 in 1,066 files), build 4m06.8s (Storybook 4m06.5s). Browser suite 119 of 119 in 8m14.4s. Install of Stage 8 3m05s, upgrade to Stage 9 2m09s. Soft budgets exceeded. |
| 2026-12-27 | NEX-871–873, 884–886 (stage close) | Frontend passed 12m38s: format 20s, lint 10s, types 27s, tests 6m53s (7,447 in 1,099 files), build 4m47s. Backend passed 12m44s (2,274 tests). Browser suite 8m30s, 118 of 119, the last one 3 of 3 alone. Install of Stage 9 2m56s, upgrade to Stage 10 2m49s. Soft budgets exceeded. |
