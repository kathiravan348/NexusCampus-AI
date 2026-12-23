# Stage 7 security review (NEX-710)

> 2026-12-23. Covers M73–M82, M52 bus trackers and M60 visitor retention, migrations `0134`–`0154`, `nexus-edge` and
> `nexus-device`. Written and checked by Claude. Test paths are below `backend/tests/`.

## 1. Rules V-1 to V-7

| Rule | Stage 7 | Proof |
|---|---|---|
| **V-1** No standing access | All 49 tables with tenant rows enforce row security, also for the table owner. Six tables hold platform content only: the marketplace catalogue (read-only for the app) and the public trust copy | `security/test_no_access.py::test_V1_every_tenant_table_has_forced_rls`; `security/test_stage7_route_permissions.py`: every guarded route refuses a signed-in person without rights |
| **V-2** Keys | Sealed: webhook secrets, waiting device keys, refused campus-server changes. Only hashes: API client secrets, joining codes, server secrets, passes. App signing keys stay in OpenBao | `db/test_sealed_columns.py`, `db/stage7/test_m77_pipeline.py::test_the_vault_never_gives_the_key`, `test_m79_edge_secrets.py` |
| **V-3** Approved access | Unchanged | `security/test_no_access.py::test_V3_*` |
| **V-4** Operate without reading | Audit entries name fields, not values; jobs keep error codes only; addresses with tokens are not logged | `db/stage7/test_m75_sync.py::test_a_broken_source_leaves_only_a_code`; audit checks in the test file of each module |
| **V-5** Four eyes | A second person approves an extension and a campus server; AI drafts never act alone | `test_m76.py::test_from_asking_to_removing`, `test_m79.py::test_a_second_person_decides` |
| **V-6** Self-hosted | Webhooks and data sources reach public addresses only. Only the web server and sign-in ports are published | `test_m75_deliveries.py::test_no_inner_address_and_no_other_address`; `security/test_no_access.py::test_V6_*` |
| **V-7** No open door | Routes without a session are listed one by one: trust centre, public websites, app links, learning tools, extension frames, campus servers, devices, API sign-in | `security/test_no_access.py::test_V7_*` |

## 2. New doors

| Door | How it is closed | Proof |
|---|---|---|
| Public API | Clients only read; never more than their maker may hand on; limits per client and institution; the open list is a reviewed file | `test_m75.py`, `test_m75_public_api.py` |
| Learning tools (LTI) | Own keys, one use per sign-in, only the class, no names on launch | `test_m75_lti.py` |
| Extensions | Signed and reviewed packages; closed frame without cookies; reads only what was approved; stop at once | `test_m76_runtime.py` |
| Reports and exports | Run with the viewer's rights, also when shared or scheduled; small groups hidden; formulas made harmless | `test_m74_engine.py`, `test_m74_files.py`, `test_m73_figures.py` |
| Websites | Published pages only; no scripts or cookies; own name needs a DNS record | `test_m78_public.py` |
| Campus server | Sealed disk copies; each person has their own copy; never replaces a safety record | `test_m79_sync.py`, `test_m79_edge_secrets.py` |
| Devices | Signed messages; no fingerprint or face data can be stored; stolen devices are cut off | `test_m80_gateway.py` |
| Bus trackers | The vehicle only, only during a trip | `test_m80_gateway.py::test_a_bus_only_while_it_is_on_a_trip` |

## 3. Found and fixed in this review (D307)

1. **One limit for all visitors.** Behind the web server every visitor had the same address, so five website enquiries in ten
   minutes, from anybody, stopped the next family. The API now takes the address its own proxies report
   (`NEXUS_TRUSTED_PROXIES`); a faked address does not help. Checked on a real install.
2. **Moving an institution.** Refused campus-server changes would have arrived unreadable, and sign-ins kept on a campus server
   would have moved along. Both fixed; a test now finds every sealed column that the export does not know.
3. **Trust centre** showed an error before the first contact with Nexus Control (NEX-709).

## 4. Text stored readable

No Stage 7 table holds health, family or conduct notes. Readable free text that could name a person: report questions
(`report_drafts.question`), refusal reasons (`extension_installs`, `edge_enrolments`), usage and carbon texts. Row security and rights
protect them; they are written by staff about the institution.

## 5. For the Owner

- **How long to keep** bus positions, door events and gate restrictions: today without end.
- No outside penetration test was done.
