# Stage 4 — release checklist

> **Released 2026-12-06 — approved by the Owner (D139).** Open Owner items before the first production customer:
> §5 items 2, 3 and 5.

> For the Owner's release review (NEX-302). Filled on 2026-12-05 on the Owner PC (Windows 11, Docker Desktop, Node 24,
> Python 3.12, PostgreSQL 16, OpenBao, Valkey, Keycloak, SeaweedFS) against `main` at `e5e609af` (after NEX-335).
> Items marked **Owner** need a person or a decision, not a local test. The Owner chose a **mock-data screen run** for
> this review; the real-data browser runs were not repeated (§3).
> **Updated 2026-12-05** after NEX-336–NEX-342 (`main` at `045439bf`): V-2 closed (§1, §5.1), migrations now `0069`.
> **Updated 2026-12-05** after NEX-343 (`main` at `c00d3190`, pushed): demo surveys and a Harmony session stay usable
> into 2027 (D135); latest checks and e2e run (§1), walkthrough finding (§4). Every Stage 4 task except NEX-302 is done.
> **Updated 2026-12-05 (Owner items 3–4):** M41 / M42 live proof passes (§5.4). Two new findings block the release:
> more unsealed free text about learners (V-2, §1) and no object store in the self-hosted Compose bundle (§1, §5.5).
> Planned (D136, D137): NEX-345–NEX-347 seal the text and seed the missing M41 rows; NEX-344 and NEX-348 add file storage
> to Compose and Helm. Then item 5 runs; items 2 and 3 carry forward as at Stage 3 (D86).
> **Updated 2026-12-06:** NEX-344, NEX-345 and NEX-346 are done; V-2 passes again (§1). NEX-347 seeds the M41 rows and
> current M46 risk scores (D138), done. Left: NEX-348, item 5.
> **Updated 2026-12-06:** NEX-348 is done (`main` at `12ac210d`): the Helm chart takes an external S3-compatible store
> (§1). Every Stage 4 task except NEX-302 is done. Left: Owner items 2, 3, 5, 6 (optional) and 7 (§5).

## 1. Result at a glance

| Area | Result |
|---|---|
| Security rules V-1…V-7 | **Pass** — see [`STAGE-4-SECURITY.md`](STAGE-4-SECURITY.md): 31 Stage 4 columns are sealed (NEX-336–NEX-342, NEX-345, NEX-346, D132–D136), including the 13 a second pass found. Other rules pass |
| AI outputs (D87 rule 2) | **Pass** — every stored AI output is labelled with reasons or sources and needs a person's decision; Stage 4 calls no model yet. Assist eval (`nexus-ai-eval`, fake provider): **5 / 5** |
| Screens on demo data (`pnpm --dir frontend e2e`) | **Pass** — **73 passed** (3 m 01 s; budget 180 s, 1 s over; again 73 passed at NEX-343, 3 m 23 s while the backend check ran): personas open every menu screen for each demo tenant, axe on every screen light and dark, languages en / hi / ta switching, pseudo-locale at 360 px, offline queue and sync, Control |
| Backend and frontend checks | **Pass per task** — every Stage 4 task merged with a GREEN harness check (`backend-check` with the database, then `review:check`); the last, NEX-343: GREEN, 1,007 backend and 3,070 frontend tests. The full `check-main.sh` run of 2026-12-05 was stopped before it finished and was not repeated |
| Contract parity and route parity | **Pass** — NEX-299 / NEX-326 (response shapes) and NEX-300 / NEX-301 (160 Stage 4 routes, `MOCK_ONLY` empty) |
| Screens on real data (`e2e/real/stage4.spec.ts`) | **Pass at merge** — NEX-300 / NEX-301 live runs (`ten-ax`, `ten-ls`), 0 backend 5xx. Not repeated for this review. M41 / M42 live API proof: **Pass** (§5.4) |
| Demo seed (D122) | **Pass** — dev database upgraded `0060` → `0063` and seeded through OpenBao; a second run gives the same counts. Re-seeded with `nexus-seed --clear` at each sealing migration up to `0071`; sealed columns hold only `^v1:` values. At NEX-343, `nexus-seed` twice (no `--clear`): surveys 5 → 8, class sessions 6 → 7, then the same counts |
| Packaging: install / upgrade / backup with migrations `0040`–`0071` and the SeaweedFS service | **Gap** — Compose now ships private SeaweedFS with same-origin signed links (NEX-344, done 2026-12-05: fresh install, upload / open, re-run and volume restore proved). Helm takes an external S3-compatible store by values and secret, creates the bucket in `migrate` and ships no storage server (NEX-348, done 2026-12-06: `helm lint --strict` and `helm template` checks; no cluster here, so no live install). The full Compose test (§5.5) is not run yet |

## 2. Stage 4 build tasks

| Area | Build tasks |
|---|---|
| Stage 4 access, M29 curriculum, M30 courses, M31 content | NEX-280, NEX-281, NEX-282, NEX-306 |
| M32 assignments, M33 online tests (reads, writes, negative marking) | NEX-283, NEX-284, NEX-303, NEX-304 |
| M34 proctoring, M35 tutor, M36 live, M46 early warning | NEX-285–NEX-287, NEX-290 |
| M37 early years, M38 inclusion, M91 media and portfolios | NEX-288, NEX-305, NEX-289 |
| M39–M45 DB + API (library, test prep, session courses, store, higher-ed, surveys, credentials) | NEX-295, NEX-319, NEX-296, NEX-320, NEX-297, NEX-321–NEX-323 |
| M39–M45 write screens, i18n bundle | NEX-293, NEX-294, NEX-313–NEX-318 |
| Object storage and files (D126–D131, D137) | NEX-307, NEX-327–NEX-335, NEX-344, NEX-348 |
| Demo seed, parity, real data | NEX-298, NEX-324, NEX-325, NEX-299, NEX-326, NEX-300, NEX-301, NEX-343, NEX-347 |
| Free-text sealing (V-2), replay cache, `field_health` keys | NEX-336–NEX-342, NEX-345, NEX-346 |

## 3. How the runs were done

Compose up (`nexus-compose-up`), dev database `alembic upgrade head` (`0063`), `nexus-seed` twice,
`nexus-keycloak-dev`, `nexus-ai-eval`, then `pnpm --dir frontend e2e` (mock data, review build). The Owner asked for
mock data only, so the real-mode servers were stopped before the Playwright run.

## 4. Fixes found by the release runs

None in this round. The V-2 gap was a design gap, not a run failure; it is closed by new backend tasks (§5.1).
The mock walkthrough found that no demo survey could be answered (every window ended in September 2026) and the only
bookable Harmony session was 7 December 2026. NEX-343 added three open surveys (Northbridge learners, Riverside guardians
and staff; open until 14 May / 21 July 2027) and a Harmony session on 31 July 2027 (D135), checked by hand in the mock
app and through the real API on the seeded dev database.

## 5. Owner items before release

1. **V-2 sealing — done, no decision left:** NEX-336–NEX-340 sealed the M38, M37, M35, M34, M30, M32, M36 and M44
   free text (D132); NEX-341 seals the replay cache and purges old keys (D133, Stage 3 too); NEX-342 gives every
   tenant a `field_health` key (D134). All merged with GREEN checks and live dev-database proof.
2. Review the whole-table `INSERT, UPDATE` grants (`STAGE-4-SECURITY.md`, "Database grants").
3. Native-speaker review of the new Hindi and Tamil texts (`TRANSLATIONS.md`).
4. **Live proof of M41 and M42 — done (2026-12-05):** dev database + real OpenBao, sign-in through the test Keycloak.
   Harmony (cell `apac`): the admin reads all 7 M41 lists, books Chloe into the 31 July 2027 session (`201`) and cancels
   it (`200`); the teacher reads but cannot book (`403`); the learner cannot read sessions or book (`403`); the same
   tenant in the `us` cell is refused at sign-in (`503`, region pinning). Northbridge (SSO-only, `us`): the admin reads
   all 6 M42 lists, waitlists a submitted request and marks draft path advice checked (`200`), a decision on a withdrawn
   request is refused (`409`); the teacher reads audits and advice but cannot decide (`403`); the learner can read
   neither registrations nor advice (`403`). Each write left one audit row with ids only (`changes` empty). Demo data
   reset afterwards (`nexus-seed --clear`, `nexus-seed`). Found: the demo seed has no M41 level exams or practice
   feedback (fixtures have them; NEX-325 did not list them), so those lists are empty on real data. Fixed by NEX-347
   (2026-12-06), which also adds M46 risk scores valid into 2027 (every demo score had expired, D138).
5. Install / upgrade / backup test of the Compose images with migrations `0040`–`0071` and SeaweedFS — **not run**: Compose
   storage is in (NEX-344) and `0070`, `0071` are merged (NEX-345, NEX-346); run it, upgrading a Stage 3 install.
6. Optional: a full `check-main.sh` run on `main` before tagging the release.
7. Release approval (records the D number, as D86 did for Stage 3).
