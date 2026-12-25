import base64

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m09.test_import_jobs import API, INPUT, STAFF, csrf
from tests.db.m09.test_import_jobs import imports as imports
from tests.fake_keycloak import FakeKeycloak


def test_apply(client: TestClient, kc: FakeKeycloak, imports: Engine) -> None:
    sign_in(client, kc)
    h = csrf(client)
    job = client.post(API, headers=h, json=INPUT).json()["id"]
    path = f"{API}/{job}"
    targets = ["learnerNumber", "legalName", "dateOfBirth", "admissionDate", "classCode"]
    raw = (
        ",".join(targets)
        + "\nNX799,Example Person,2015-01-01,2025-01-02,\nNX798,Missing,2015-01-01,2025-01-02,ZZMISSING"
    )
    data = {"content": base64.b64encode(raw.encode()).decode()}
    assert (
        client.post(path + "/preview", headers=h, json={**data, "headers": targets, "targets": targets}).status_code
        == 200
    )
    assert client.post(path + "/apply", headers=h, json={"content": "YQ=="}).status_code == 409
    assert client.post(API + "/imp-t-rv/apply", headers=h, json=data).status_code == 404
    switch = text(
        "UPDATE entitlements SET source=:source,enabled=:enabled WHERE tenant_id='ten-ls' AND module_id='M13'"
    )
    with imports.begin() as conn:
        previous = (
            conn.execute(text("SELECT source,enabled FROM entitlements WHERE tenant_id='ten-ls' AND module_id='M13'"))
            .mappings()
            .one()
        )
        conn.execute(switch, {"source": "plan", "enabled": False})
    try:
        assert client.post(path + "/apply", headers=h, json=data).status_code == 403
    finally:
        with imports.begin() as conn:
            conn.execute(switch, dict(previous))
    check = client.post(path + "/apply", headers=h, json=data)
    assert check.status_code == 200, check.text
    assert check.json()["accepted"] == [2], check.text
    assert check.json()["issues"][0]["code"] == "reference"
    assert "Example Person" not in check.text
    assert "no-store" in check.headers["cache-control"]
    assert client.post(path + "/apply", headers=h, json={**data, "accept": [3]}).status_code == 409
    query = text("SELECT count(*) FROM learners WHERE learner_number='NX799'")
    with imports.connect() as conn:
        assert conn.scalar(query) == 0
    save = {**data, "accept": [2]}
    result = client.post(path + "/apply", headers=h, json=save)
    assert result.status_code == 200, result.text
    assert result.json()["rejected"] == []
    assert client.post(path + "/apply", headers=h, json=save).status_code in (404, 409)
    with imports.connect() as conn:
        assert conn.scalar(query) == 1


def test_dependencies(client: TestClient, kc: FakeKeycloak, imports: Engine) -> None:
    sign_in(client, kc)
    h = csrf(client)

    def submit(entity: str, fields: str, row: str) -> None:
        job = client.post(API, headers=h, json={**INPUT, "entity": entity}).json()["id"]
        path = f"{API}/{job}"
        data = {"content": base64.b64encode((fields + "\n" + row).encode()).decode()}
        names = fields.split(",")
        assert (
            client.post(path + "/preview", headers=h, json={**data, "headers": names, "targets": names}).status_code
            == 200
        )
        check = client.post(path + "/apply", headers=h, json=data)
        assert check.status_code == 200 and check.json()["accepted"] == [2], (
            entity,
            check.status_code,
            check.json().get("issues"),
        )
        assert client.post(path + "/apply", headers=h, json={**data, "accept": [2]}).status_code == 200

    with imports.begin() as conn:
        inst = conn.scalar(text("SELECT institution_id FROM role_profiles WHERE id=:p"), {"p": STAFF})
        year, start = conn.execute(
            text(
                "SELECT academic_year,starts_on FROM academic_calendars WHERE institution_id=:i "
                "ORDER BY starts_on DESC LIMIT 1"
            ),
            {"i": inst},
        ).one()
        program = "NX799"
        conn.execute(
            text(
                "INSERT INTO programs (id,tenant_id,institution_id,code,name,kind,active) "
                "VALUES ('pg-nx799','ten-ls',:i,'NX799','Example','school_stage',true)"
            ),
            {"i": inst},
        )
        email = conn.scalar(
            text(
                "SELECT p.email FROM people p JOIN role_profiles r ON p.id=r.person_id "
                "WHERE r.institution_id=:i AND r.kind='staff' AND r.status='active' AND p.email IS NOT NULL "
                "AND NOT EXISTS(SELECT 1 FROM staff_employments e WHERE e.staff_profile_id=r.id) LIMIT 1"
            ),
            {"i": inst},
        )
    submit("enrolment", "classCode,className,programCode,academicYear", f"NX79,Class Example,{program},{year}")
    submit(
        "learner",
        "learnerNumber,legalName,dateOfBirth,admissionDate,classCode",
        f"NX790,Example Child,2015-02-03,{start},NX79",
    )
    submit("guardian", "learnerNumber,legalName,phone", "NX790,Example Guardian,+919812340001")
    assert email
    submit("staff", "staffEmail,employeeNumber,employmentType,startDate", f"{email},NX799,permanent,2025-01-01")
    # The year-end tests count every learner of this school in the same database.
    leave = text("DELETE FROM enrolments WHERE learner_id IN (SELECT id FROM learners WHERE learner_number = 'NX790')")
    with imports.begin() as conn:
        assert conn.execute(leave).rowcount == 1
