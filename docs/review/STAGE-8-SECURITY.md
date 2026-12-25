# Stage 8 security review (NEX-820, NEX-880, NEX-881)

> 2026-12-25. Covers the writes and papers of the first school year (M01, M02, M09, M12–M23, M47, M54, M74, M86), four care modules (M38, M46, M61, M62), the
> launch checklist (P15), the first institution of an installation, migrations `0155`–`0177` and `c0023`. Written and
> checked by Claude. Test paths are below `backend/tests/`.

## 1. Rules V-1 to V-7

| Rule | Stage 8 | Proof |
|---|---|---|
| **V-1** No standing access | A signed-in person without rights gets `403` on 250 of 266 routes of these modules. The other 16 are listed one by one: own profile and sessions, names and calendar of the institution, papers of the own family, user directories with their own key | `security/test_stage8_route_permissions.py`; `security/test_no_access.py::test_V1_*` |
| **V-2** Keys | New free text about people is sealed: facts of a certificate, proof and old note of a lifted court restriction, reasons of refunds and concessions | `db/test_sealed_columns.py` |
| **V-3** Approved access | Unchanged | `security/test_no_access.py::test_V3_*` |
| **V-4** Operate without reading | Nexus Control gets counts and days of a launch, never names. An import file is never stored: only counts and a fingerprint. Audits name fields, not values | `db/control/test_launch_api.py`, `db/m09/test_import_jobs.py::test_create_and_audit_without_file_name` |
| **V-5** Four eyes | Unchanged. In-house approvals (moderation, report cards) are separate steps with their own rights | `db/m20/test_setup.py::test_assessment_and_steps`, `db/m22/test_make.py` |
| **V-6** Self-hosted | The launch job runs only with a Control address and never on an air-gapped install | `deploy/test_helm_chart.py` |
| **V-7** No open door | No route without a session was added | `security/test_no_access.py::test_V7_*` |

## 2. New ways to change records

| Door | How it is closed | Proof |
|---|---|---|
| Roles and accounts | Nobody gives, takes or defines more than they hold, at any place (D314) | `db/test_m02_granting.py` |
| Family invitations | Only for a person on record with a current link; nothing reaches a family before go-live (D317) | `db/test_family_invites.py` |
| Court restrictions | End only with a recorded lift; access follows the first and last day of a link (D318) | `db/m14/test_family_writes.py::test_lift`, `::test_dates` |
| Writes at a place | Refused outside the caller's own places | `db/m18/test_setup.py`, `db/m20/test_setup.py`, `db/m47/test_staff_writes.py`, `db/m86/test_run_by_class.py` |
| Severe allergies | No override for anybody (D316) | `db/m54/test_allergy_block.py` |

## 3. Found and fixed in this review (D328)

1. **Marks, exams and report cards of other places.** Staff with a right at one campus or class could list assessments, marks,
   hall tickets, report cards and documents of the whole institution, and revoke a document elsewhere. All M20–M23 lists now
   follow the place of the right. Proof: `db/first_year/test_places.py`.
2. **Admissions, learners, families, attendance, fees and people of other places** (NEX-880, D329): the same gap in M12, M13,
   M14, M17, M18 and the people and account lists. Health flags, court notes, attendance notes and hidden details of
   minors showed when the right was held anywhere; they now follow the learner's place. Recording a payment and creating
   an enquiry had no place check. Proof: `db/first_year/test_staff_lists.py`.
3. **Health, safeguarding, inclusion and early warning of other places** (NEX-881, D330): the same gap in M61, M62, M38 and
   M46, for reading and for writing. Records now follow the learner, a clinic visit or health incident also its campus, and
   an incident of several learners names only those in reach. Proof: `db/first_year/test_care_places.py`.
4. **Invitations without an e-mail** looked sent. The screen now says so (`test_keycloak_invitation.py`).

## 4. Still open

- **Staff lists of the other modules from Stages 4 to 7** (M24 and M30 to M91, except M38, M46, M61, M62 and M86) have no such
  place check. Staff with the right of such a module at one campus can list its records of the whole customer. Families see
  only their own. Other customers are never visible (row security).
- The canteen till (M54, allergies) and the medical list of a trip (M66) read health records under their own rights.
- A teacher whose role is for one class takes its roll, but the monthly attendance paper still needs a role for the campus.
- No outside penetration test was done.
