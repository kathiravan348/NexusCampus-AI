## Local demo (`nexus_demo`)

A second database beside `nexus`, for the large Tamil Nadu institutions of Stage 11 (NEX-887, D356). It has the same tables and is
read through the real backend. The development data, the five small demo tenants and the tests do not use it.

| Part | Development | Local demo |
|---|---|---|
| Database | `nexus` | `nexus_demo`, same PostgreSQL |
| Key store | in memory, port 58200; keys end with the container | `nexuscampus-demo-keys-1`, port 57421; keys stay on the volume `demo-keys` |
| Sessions and cache | Redis database 0 | Redis database 1 |
| Files | bucket `nexus-dev` | bucket `nexus-demo` |
| API | 8000 | 8010 |

**Start:** `uv run --project backend nexus-compose-up`, then `uv run --project backend nexus-demo-up`. The first run creates and
migrates the database; later runs unseal the key store and change nothing. `--prepare` sets up without starting the API.
Use `NEXUS_DEMO_KEYS_PORT` when 57421 is taken. A dev stack on other ports is found through the same `NEXUS_…` variables as before.
**Stop:** Ctrl+C, then `docker compose -f backend/compose.demo.yaml stop`. All data stays.

**Keep together:** `backend/.secrets-demo/keys.json` (unseal key and app token, git-ignored) and the volume `demo-keys`. Without either,
the sealed fields cannot be read again, and the start command stops with a message instead of making new keys.
The app token lives for a year and is renewed at each start.

The demo refuses any database but `nexus_demo` on this machine and any environment but `dev`. It uses the `fake` AI provider and sends
no health report.

**Data** (NEX-888): `uv run --project backend nexus-demo reset matric` removes everything of the school and writes it anew; `create` does the
same but stops when it exists. The people are the same each time; the dates move, so today is always in the second term. On a Sunday the
school is closed. `save` keeps a copy of the whole demo in `backend/.demo-dumps/` (git-ignored) and `restore` brings it back; both ask first
(`--yes` skips the question). A copy opens only with the key store that made it. Reset and restore need the database owner of the dev stack.

**Accounts** (NEX-889): `create` and `reset` also put six people of each institution into the Keycloak realm `nexus-demo` (principal, office,
accountant, class teacher, parent, learner) and list their sign-in names. The password is `NEXUS_DEMO_USER_PASSWORD` in `backend/.env`.
`nexus-demo accounts` does only that; run it after the Keycloak container was made anew. The other user records have no way to sign in.
