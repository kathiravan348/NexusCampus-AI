# Stage 11 security review (NEX-909)

> 2026-12-27. Covers the local demo, the searches, the names of colleagues, the paged lists and migration `0208`. Written and checked
> by Claude, who also built it; no second reviewer read it. Test paths are below `backend/tests/`.

## 1. Rules V-1 to V-7

| Rule | Stage 11 | Proof |
|---|---|---|
| **V-1** No standing access | A signed-in person without rights gets `403` on every route of **every** module, but for those listed one by one. Before this stage about 40 modules of Stages 1 to 5 were never asked in this way | `security/test_stage11_route_permissions.py` and those of Stages 6 to 10 |
| **V-2** Keys | No new sealed field. The demo has a key store and keys of its own; they are in no commit | `db/test_sealed_columns.py`, `.gitignore` |
| **V-3** Approved access | No new right. API clients are refused the names of colleagues | `db/test_permissions.py`, `security/public_api_v1.txt` |
| **V-4** Operate without reading | Typed names travel in the body of a `POST`, so they stand in no address and no log. New lines of output are in the demo commands only: counts, times and the addresses of made-up accounts | `core/request_context.py`, review of the changes |
| **V-6** Self-hosted | The demo leaves nothing: pretend AI, no telemetry, no invitation, ports on `127.0.0.1` only | `test_demo_stack.py` |
| **V-7** No open door | No route without a session was added | `security/test_no_access.py::test_V7_*` |

## 2. New doors

| Door | How it is closed | Proof |
|---|---|---|
| Search of learners, people, accounts and families | The same right, place rule and page size as the list. Although a `POST`, it only reads, so it also works for a frozen customer | `security/test_stage8_route_permissions.py`, `db/m13/test_learner_search.py` |
| Names of colleagues (D362) | Staff and readers of people only; staff profiles only; name and nothing else; an unknown id is left out | `db/test_m02_api.py` |
| `?ids=` on cards, passes, copies, applications, internships | Narrows a query that is already limited to the reader; at most 100 | `db/m39`, `db/m56`, `db/m60` |
| Admission forms for the office (D363) | Only forms for enquiries and applications; they hold no personal data | `db/m08/test_configuration.py` |
| Demo commands | Refuse any database but `nexus_demo` on this machine, and any environment but `dev`; replacing data asks first | `demo/test_guard.py`, `test_demo_stack.py` |

## 3. Found and fixed in this stage

- The office got a `403` for the admission forms, so the dialog offered to make a "first" form again (NEX-922).
- **Issue card** and **Open wallets** compared 2,000 of 15,000 wallets, and could offer someone who has a card already. The server
  refused the second card; nothing was issued wrongly (NEX-922).

## 4. Still open

- **Installer (NEX-913, done 2026-12-28):** new installs have the right to keyed hashes that anonymous surveys and credentials need. An older install gets it by one run of the script with a temporary root token; until then the script prints a note.
  It waits for the OK of the Owner.
- The points in part 4 of [Stage 10](STAGE-10-SECURITY.md) stay open: real camera, law, figures for the whole customer.
- No outside penetration test was done.
