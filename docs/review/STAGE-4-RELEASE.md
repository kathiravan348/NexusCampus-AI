# Stage 4 — release checklist

> For the Owner's release review (NEX-302). Filled on 2026-12-05 on the Owner PC (Windows 11, Docker Desktop, Node 24,
> Python 3.12, PostgreSQL 16, OpenBao, Valkey, Keycloak, SeaweedFS) against `main` at `e5e609af` (after NEX-335).
> Items marked **Owner** need a person or a decision, not a local test. The Owner chose a **mock-data screen run** for
> this review; the real-data browser runs were not repeated (§3).

## 1. Result at a glance

| Area | Result |
|---|---|
| Security rules V-1…V-7 | **Pass, except V-2** — see [`STAGE-4-SECURITY.md`](STAGE-4-SECURITY.md): no Stage 4 column is sealed with the tenant key (**Owner decision**, §5.1) |
| AI outputs (D87 rule 2) | **Pass** — every stored AI output is labelled with reasons or sources and needs a person's decision; Stage 4 calls no model yet. Assist eval (`nexus-ai-eval`, fake provider): **5 / 5** |
| Screens on demo data (`pnpm --dir frontend e2e`) | **Pass** — **73 passed** (3 m 01 s; budget 180 s, 1 s over): personas open every menu screen for each demo tenant, axe on every screen light and dark, languages en / hi / ta switching, pseudo-locale at 360 px, offline queue and sync, Control |
| Backend and frontend checks | **Pass per task** — every Stage 4 task merged with a GREEN harness check (`backend-check` with the database, then `review:check`); the last, NEX-335: GREEN, 3070 tests. The full `check-main.sh` run of 2026-12-05 was stopped before it finished and was not repeated |
| Contract parity and route parity | **Pass** — NEX-299 / NEX-326 (response shapes) and NEX-300 / NEX-301 (160 Stage 4 routes, `MOCK_ONLY` empty) |
| Screens on real data (`e2e/real/stage4.spec.ts`) | **Pass at merge** — NEX-300 / NEX-301 live runs (`ten-ax`, `ten-ls`), 0 backend 5xx; M41 and M42 are covered by route parity only (**Owner**, §5.4). Not repeated for this review |
| Demo seed (D122) | **Pass** — dev database upgraded `0060` → `0063` and seeded through OpenBao; a second run gives the same counts |
| Packaging: install / upgrade / backup with migrations `0040`–`0063` and the SeaweedFS service | **Owner** — not run |

## 2. Stage 4 build tasks

| Area | Build tasks |
|---|---|
| Stage 4 access, M29 curriculum, M30 courses, M31 content | NEX-280, NEX-281, NEX-282, NEX-306 |
| M32 assignments, M33 online tests (reads, writes, negative marking) | NEX-283, NEX-284, NEX-303, NEX-304 |
| M34 proctoring, M35 tutor, M36 live, M46 early warning | NEX-285–NEX-287, NEX-290 |
| M37 early years, M38 inclusion, M91 media and portfolios | NEX-288, NEX-305, NEX-289 |
| M39–M45 DB + API (library, test prep, session courses, store, higher-ed, surveys, credentials) | NEX-295, NEX-319, NEX-296, NEX-320, NEX-297, NEX-321–NEX-323 |
| M39–M45 write screens, i18n bundle | NEX-293, NEX-294, NEX-313–NEX-318 |
| Object storage and files (D126–D131) | NEX-307, NEX-327–NEX-335 |
| Demo seed, parity, real data | NEX-298, NEX-324, NEX-325, NEX-299, NEX-326, NEX-300, NEX-301 |

## 3. How the runs were done

Compose up (`nexus-compose-up`), dev database `alembic upgrade head` (`0063`), `nexus-seed` twice,
`nexus-keycloak-dev`, `nexus-ai-eval`, then `pnpm --dir frontend e2e` (mock data, review build). The Owner asked for
mock data only, so the real-mode servers were stopped before the Playwright run.

## 4. Fixes found by the release runs

None in this round. The V-2 gap is a design gap, not a run failure; its fix is new backend work (§5.1).

## 5. Owner items before release

1. **V-2 sealing (blocks release unless the Owner accepts it):** seal the M38 inclusion, M37 early-years, M35 tutor
   and M34 proctoring free-text columns, then M30, M32, M36 and M44 — planned as NEX-336–NEX-340 (D132). Also seal the replay cache and purge old keys (NEX-341, D133;
   found in the NEX-336 review, affects Stage 3 too).
2. Review the whole-table `INSERT, UPDATE` grants (`STAGE-4-SECURITY.md`, "Database grants").
3. Native-speaker review of the new Hindi and Tamil texts (`TRANSLATIONS.md`).
4. Live proof of M41 (`ten-hm`, region `apac`) and M42 (SSO-only `ten-nb`), or accept route parity for them.
5. Install / upgrade / backup test of the Compose images with migrations `0040`–`0063` and SeaweedFS.
6. Optional: a full `check-main.sh` run on `main` before tagging the release.
7. Release approval (records the D number, as D86 did for Stage 3).
