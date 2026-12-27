"""M02 API (NEX-048): backend twins of the mock's `handlers/m02.test.ts` cases, plus masking and Keycloak."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.permissions import CATALOGUE
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m04.helpers import owner_sql
from tests.db.m18 import test_fees as m18
from tests.fake_keycloak import FakeKeycloak

ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
m13_vault = m18.m13_vault
fees = m18.fees
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
TEACHER_ROLE = "role-ls-teacher"


def csrf(c: TestClient) -> dict[str, str]:
    return {CSRF_HEADER: c.cookies.get(CSRF_COOKIE) or ""}


def audit_actions(owner_url: str, n: int = 3) -> list[str]:
    engine = create_engine(owner_url)
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT action FROM audit_events WHERE tenant_id = 'ten-ls' ORDER BY seq DESC LIMIT :n"),
            {"n": n},
        ).scalars()
        out = list(rows)
    engine.dispose()
    return out


def kc_admin(c: TestClient) -> Any:
    return c.app.state.keycloak_admin  # type: ignore[attr-defined]


def test_invite_creates_person_user_assignment_and_keycloak_account(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls
) -> None:
    sign_in(client, kc)
    body = {
        "legalName": "Meera Pillai",
        "email": "Meera.Pillai@littlesteps.example.edu",
        "roleId": TEACHER_ROLE,
        "scope": {"kind": "campus", "targetId": "cmp-ls-main"},
    }
    res = client.post("/api/v1/users/invite", json=body, headers=csrf(client))
    assert res.status_code == 201, res.text
    user = res.json()
    assert user["status"] == "invited" and user["email"] == "meera.pillai@littlesteps.example.edu"
    assert ("ten-ls", "meera.pillai@littlesteps.example.edu") in kc_admin(client).invited
    assert audit_actions(test_db.owner_url, 1) == ["m02.user.invited"]
    told = owner_sql(
        test_db.owner_url,
        "SELECT payload FROM domain_events_outbox WHERE event_type = 'm02.user.invited' AND correlation_id = :u",
        {"u": user["id"]},
    )
    assert [row[0] for row in told] == [{"userId": user["id"]}]  # ids only
    assignments = client.get("/api/v1/role-assignments", params={"pageSize": 200}).json()["items"]
    assert any(a["userId"] == user["id"] and a["scope"]["kind"] == "campus" for a in assignments)


def test_duplicate_email_and_disallowed_scope(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    dup = {
        "legalName": "Priya",
        "email": "priya.raman@littlesteps.example.edu",
        "roleId": TEACHER_ROLE,
        "scope": {"kind": "campus", "targetId": "cmp-ls-main"},
    }
    res = client.post("/api/v1/users/invite", json=dup, headers=csrf(client))
    assert res.status_code == 409 and res.json()["error"]["details"][0]["path"] == "email"
    bad = {**dup, "email": "new.person@littlesteps.example.edu", "scope": {"kind": "own", "targetId": None}}
    res = client.post("/api/v1/users/invite", json=bad, headers=csrf(client))
    assert res.status_code == 400 and res.json()["error"]["details"][0]["path"] == "scope.kind"


def test_keycloak_outage_rolls_the_invite_back(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    kc_admin(client).fail = True
    body = {
        "legalName": "Ravi K",
        "email": "ravi.k@littlesteps.example.edu",
        "roleId": TEACHER_ROLE,
        "scope": {"kind": "campus", "targetId": "cmp-ls-main"},
    }
    assert client.post("/api/v1/users/invite", json=body, headers=csrf(client)).status_code == 503
    users = client.get("/api/v1/users", params={"pageSize": 200}).json()["items"]
    assert all(u["email"] != "ravi.k@littlesteps.example.edu" for u in users)


def test_custom_roles_and_read_only_system_roles(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    role = {
        "name": "Front office",
        "permissions": ["m02.user.read", "m07.notification.send"],
        "allowedScopeKinds": ["campus"],
    }
    created = client.post("/api/v1/roles", json=role, headers=csrf(client))
    assert created.status_code == 201 and created.json()["system"] is False
    rid = created.json()["id"]
    edited = client.put(f"/api/v1/roles/{rid}", json={**role, "name": "Front desk"}, headers=csrf(client))
    assert edited.status_code == 200 and edited.json()["name"] == "Front desk"
    assert client.put(f"/api/v1/roles/{TEACHER_ROLE}", json=role, headers=csrf(client)).status_code == 409
    unknown = client.post("/api/v1/roles", json={**role, "permissions": ["m02.user.fly"]}, headers=csrf(client))
    assert unknown.status_code == 400
    assert client.get("/api/v1/permissions").json()["total"] == len(CATALOGUE)


def test_assign_and_never_remove_your_own_last_admin_role(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    body = {
        "userId": "usr-ls-deepak",
        "roleId": TEACHER_ROLE,
        "scope": {"kind": "institution", "targetId": "ins-ls"},
        "effectiveFrom": "2026-11-01",
        "effectiveTo": None,
    }
    res = client.post("/api/v1/role-assignments", json=body, headers=csrf(client))
    assert res.status_code == 201 and res.json()["scope"] == {"kind": "institution", "targetId": "ins-ls"}
    backwards = {**body, "effectiveTo": "2026-10-01"}
    assert client.post("/api/v1/role-assignments", json=backwards, headers=csrf(client)).status_code == 400
    assert client.delete("/api/v1/role-assignments/ra-ls-priya-admin", headers=csrf(client)).status_code == 204
    last = client.delete("/api/v1/role-assignments/ra-ls-priya-owner", headers=csrf(client))
    assert last.status_code == 409


def test_suspend_and_reactivate_others_but_never_yourself(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    res = client.put("/api/v1/users/usr-ls-arjun/status", json={"status": "suspended"}, headers=csrf(client))
    assert res.status_code == 200 and res.json()["status"] == "suspended"
    assert kc_admin(client).enabled["arjun.mehta@littlesteps.example.edu"] is False
    res = client.put("/api/v1/users/usr-ls-arjun/status", json={"status": "active"}, headers=csrf(client))
    assert res.json()["status"] == "active"
    assert (
        client.put("/api/v1/users/usr-ls-priya/status", json={"status": "suspended"}, headers=csrf(client)).status_code
        == 409
    )


def test_sessions_revoke_and_teacher_limits(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **ARJUN)
    own = client.get("/api/v1/sessions").json()["items"]
    assert own and {s["userId"] for s in own} == {"usr-ls-arjun"}
    assert client.delete("/api/v1/sessions/ses-ls-priya-1", headers=csrf(client)).status_code == 403
    invite = {
        "legalName": "X",
        "email": "x@littlesteps.example.edu",
        "roleId": TEACHER_ROLE,
        "scope": {"kind": "campus", "targetId": "cmp-ls-main"},
    }
    assert client.post("/api/v1/users/invite", json=invite, headers=csrf(client)).status_code == 403
    revoked = client.delete(f"/api/v1/sessions/{own[0]['id']}", headers=csrf(client))
    assert revoked.status_code == 200 and revoked.json()["revokedAt"] is not None


def test_staff_read_names_of_colleagues_and_families_do_not(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls
) -> None:
    with create_engine(test_db.owner_url).connect() as db:
        query = "SELECT id, kind FROM role_profiles WHERE tenant_id = (SELECT tenant_id FROM users WHERE id = :u)"
        rows = db.execute(text(query), {"u": "usr-ls-arjun"}).all()
        other = db.execute(
            text("SELECT id FROM role_profiles WHERE kind = 'staff' AND id <> ALL(:own)"),
            {"own": [row.id for row in rows]},
        ).scalars().first()  # fmt: skip
    staff = [row.id for row in rows if row.kind == "staff"]
    ids = [*staff, *(row.id for row in rows if row.kind == "learner"), other]
    path = f"/api/v1/staff-names?pageSize=100&ids={','.join(ids[:100])}"
    sign_in(client, kc, **ARJUN)
    answer = client.get(path).json()["items"]
    assert {row["staffProfileId"] for row in answer} == set(staff)
    assert all(row.keys() == {"staffProfileId", "name"} for row in answer)
    assert client.get("/api/v1/staff-names").status_code == 400
    sign_in(client, kc, **SUNITA)
    assert client.get(path).json()["items"] == []


def test_minor_details_are_masked_except_for_family_and_restricted_access(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **SUNITA)  # guardian of Rohan and Ishaan
    people = {p["id"]: p for p in client.get("/api/v1/people").json()["items"]}
    assert set(people) == {"per-ls-sunita", "per-ls-rohan", "per-ls-ishaan"}
    assert people["per-ls-rohan"]["dateOfBirth"] is not None  # family sees it
    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc, **ARJUN)  # teacher: may read users, not restricted data
    rohan = next(
        p for p in client.get("/api/v1/people", params={"pageSize": 200}).json()["items"] if p["id"] == "per-ls-rohan"
    )
    assert rohan["dateOfBirth"] is None and rohan["phone"] is None


# --- Staff profiles (NEX-786) ---

STAFF_AT_MAIN = {"institutionId": "ins-ls", "campusId": "cmp-ls-main", "effectiveFrom": "2026-06-01"}
STAFF_INVITE = {
    "legalName": "Test Accountant",
    "roleId": "role-ls-admin",
    "scope": {"kind": "campus", "targetId": "cmp-ls-main"},
}


CLEAN_UP = (
    "CREATE TEMP TABLE gone ON COMMIT DROP AS SELECT id, person_id FROM users WHERE email LIKE 'nex786.%'",
    "DELETE FROM role_profiles WHERE person_id IN (SELECT person_id FROM gone)",
    "DELETE FROM sessions WHERE user_id IN (SELECT id FROM gone)",
    "DELETE FROM role_assignments WHERE user_id IN (SELECT id FROM gone)",
    "DELETE FROM users WHERE id IN (SELECT id FROM gone)",
    "DELETE FROM people WHERE id IN (SELECT person_id FROM gone)",
    "DELETE FROM campuses WHERE id LIKE 'nex786-%'",
    "DELETE FROM institutions WHERE id LIKE 'nex786-%'",
)


@pytest.fixture
def staff(test_db: DbUrls) -> Iterator[str]:
    """The owner url; accounts and places made by a staff profile test are removed again."""
    yield test_db.owner_url
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        for statement in CLEAN_UP:
            conn.execute(text(statement))
    engine.dispose()


def _invite(client: TestClient, name: str, **more: Any) -> Any:
    body = {**STAFF_INVITE, "email": f"nex786.{name}@littlesteps.example.edu", **more}
    return client.post("/api/v1/users/invite", json=body, headers=csrf(client))


def _sign_in_as(client: TestClient, kc: FakeKeycloak, name: str) -> None:
    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc, email=f"nex786.{name}@littlesteps.example.edu", sub=f"kc-nex786-{name}")


def _missing(client: TestClient) -> set[str]:
    res = client.get("/api/v1/users/without-staff-profile", params={"pageSize": 200})
    assert res.status_code == 200, res.text
    return {u["email"].split("@")[0] for u in res.json()["items"]}


def _profile(client: TestClient, user_id: str, **change: Any) -> Any:
    path = f"/api/v1/users/{user_id}/staff-profile"
    return client.post(path, json={**STAFF_AT_MAIN, **change}, headers=csrf(client))


def _payment(client: TestClient) -> Any:
    body = {
        "invoiceIds": ["nex786-none"],
        "currency": "INR",
        "amount": 100,
        "method": "cash",
        "receivedAt": "2026-06-10T09:30:00Z",
        "deviceId": None,
    }
    return client.post("/api/v1/fee-payments", json=body, headers=csrf(client))


def test_a_staff_invite_can_work_at_once(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    sign_in(client, kc)
    assert _invite(client, "with", staffProfile=STAFF_AT_MAIN).status_code == 201
    assert audit_actions(staff, 2) == ["m02.user.invited", "m02.staffProfile.created"]
    assert _invite(client, "without").status_code == 201
    assert _missing(client) & {"nex786.with", "nex786.without"} == {"nex786.without"}
    _sign_in_as(client, kc, "with")
    profiles = client.get("/api/v1/me").json()["roleProfiles"]
    assert [(p["kind"], p["campusId"], p["status"]) for p in profiles] == [("staff", "cmp-ls-main", "active")]
    assert _payment(client).status_code == 400  # past the staff check: only the invoice is unknown
    _sign_in_as(client, kc, "without")
    assert _payment(client).status_code == 403


def test_invited_staff_record_a_payment(client: TestClient, kc: FakeKeycloak, staff: str, fees: Engine) -> None:
    sign_in(client, kc)
    assert _invite(client, "cashier", staffProfile=STAFF_AT_MAIN).status_code == 201
    _sign_in_as(client, kc, "cashier")
    paid = client.post("/api/v1/fee-payments", json={**m18.PAY, "amount": 100}, headers=csrf(client))
    assert paid.status_code == 201, paid.text


def test_a_missing_staff_profile_is_added_once(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    sign_in(client, kc)
    user = _invite(client, "later").json()
    added = _profile(client, user["id"], campusId=None)
    assert added.status_code == 201, added.text
    assert added.json()["personId"] == user["personId"] and added.json()["campusId"] is None
    row = owner_sql(
        staff, "SELECT target_id, changes FROM audit_events WHERE target_id = :i", {"i": added.json()["id"]}
    )
    assert [c["field"] for c in row[0].changes] == ["institutionId", "campusId", "effectiveFrom"]
    assert "nex786.later" not in _missing(client)
    assert _profile(client, user["id"]).status_code == 409
    engine = create_engine(staff)  # suspended is not missing: a new profile must not lift it
    with engine.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'suspended' WHERE id = :i"), {"i": added.json()["id"]})
    engine.dispose()
    assert _profile(client, user["id"]).status_code == 409
    assert "nex786.later" not in _missing(client)


def test_a_future_staff_profile_waits_for_its_day(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    sign_in(client, kc)
    later = (datetime.now(UTC) + timedelta(days=30)).date().isoformat()
    assert _invite(client, "soon", staffProfile={**STAFF_AT_MAIN, "effectiveFrom": later}).status_code == 201
    assert "nex786.soon" not in _missing(client)
    _sign_in_as(client, kc, "soon")
    assert client.get("/api/v1/me").json()["roleProfiles"][0]["effectiveFrom"] == later
    assert _payment(client).status_code == 403


def test_staff_profile_refusals(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    engine = create_engine(staff)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO institutions SELECT (jsonb_populate_record(i, jsonb_build_object('id', 'nex786-ins'))).* "
                "FROM institutions i WHERE id = 'ins-ls'"
            )
        )
        for campus, institution in (("nex786-cmp", "nex786-ins"), ("nex786-cmp-2", "ins-ls")):
            conn.execute(
                text(
                    "INSERT INTO campuses SELECT (jsonb_populate_record(c, jsonb_build_object('id', CAST(:c AS text), "
                    "'institution_id', CAST(:i AS text), 'code', upper(:c)))).* "
                    "FROM campuses c WHERE id = 'cmp-ls-main'"
                ),
                {"c": campus, "i": institution},
            )
    engine.dispose()
    sign_in(client, kc)
    user = _invite(client, "refused", staffProfile=None).json()["id"]
    other = _profile(client, user, campusId="nex786-cmp")
    assert other.status_code == 400 and other.json()["error"]["details"][0]["path"] == "campusId"
    for change in ({"institutionId": "ins-rv"}, {"institutionId": "nope"}, {"campusId": "nope"}):
        assert _profile(client, user, **change).status_code == 404, change
    assert _profile(client, "usr-rv-nobody").status_code == 404
    assert _profile(client, user, effectiveFrom="soon").status_code == 400
    assert _profile(client, "usr-ls-sunita").status_code == 409  # a guardian's account is not a staff account
    assert "sunita.rao" not in _missing(client)
    guardian = _invite(
        client, "g", roleId="role-ls-guardian", scope={"kind": "own", "targetId": None}, staffProfile=STAFF_AT_MAIN
    )
    assert guardian.status_code == 400 and guardian.json()["error"]["details"][0]["path"] == "staffProfile"
    assert _invite(client, "campus", staffProfile=STAFF_AT_MAIN).status_code == 201

    _sign_in_as(client, kc, "campus")  # may invite at the main campus only
    assert _profile(client, user, campusId="nex786-cmp-2").status_code == 404
    assert _profile(client, user, campusId=None).status_code == 404
    refused = _invite(client, "x", staffProfile={**STAFF_AT_MAIN, "campusId": "nex786-cmp-2"})
    assert refused.status_code == 404
    assert _profile(client, user).status_code == 201

    client.post("/api/v1/auth/logout", headers=csrf(client))
    sign_in(client, kc, **ARJUN)
    assert _profile(client, user).status_code == 403
    assert client.get("/api/v1/users/without-staff-profile").status_code == 403


def test_first_administrator_adds_their_own_staff_profile(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    """Provisioning makes the first owner without a staff profile, exactly like this account."""
    sign_in(client, kc)
    scope = {"kind": "institution", "targetId": "ins-ls"}
    me = _invite(client, "first", roleId="role-ls-owner", scope=scope).json()
    _sign_in_as(client, kc, "first")
    assert "nex786.first" in _missing(client) and _payment(client).status_code == 403
    assert _profile(client, me["id"], campusId=None).status_code == 201
    assert audit_actions(staff, 1) == ["m02.staffProfile.created"]
    assert _payment(client).status_code == 400


def test_first_verified_sign_in_activates_an_invited_account(client: TestClient, kc: FakeKeycloak, staff: str) -> None:
    def status() -> str:
        rows = owner_sql(staff, "SELECT status FROM users WHERE email LIKE 'nex786.new%'", {})
        return str(rows[0][0])

    sign_in(client, kc)
    user = _invite(client, "new").json()
    client.post("/api/v1/auth/logout", headers=csrf(client))
    new = {"email": user["email"], "sub": "kc-nex786-new"}
    assert sign_in(client, kc, **new, email_verified=False).status_code == 403
    assert status() == "invited"
    engine = create_engine(staff)  # the first owner is pinned when the tenant is made: an unverified email still waits
    with engine.begin() as conn:
        conn.execute(text("UPDATE users SET idp_subject = 'kc-nex786-new' WHERE id = :u"), {"u": user["id"]})
    assert sign_in(client, kc, **new, email_verified=False).status_code == 403
    assert status() == "invited"
    assert sign_in(client, kc, **new).status_code == 302
    assert status() == "active"
    assert audit_actions(staff, 2) == ["m02.user.signedIn", "m02.user.activated"]
    with engine.begin() as conn:
        conn.execute(text("UPDATE users SET status = 'suspended' WHERE id = :u"), {"u": user["id"]})
    engine.dispose()
    assert sign_in(client, kc, **new).status_code == 403  # signing in never lifts a suspension
    assert status() == "suspended"
