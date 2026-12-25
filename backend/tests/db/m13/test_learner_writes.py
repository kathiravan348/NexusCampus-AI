"""Learners are created, corrected and enrolled (NEX-793)."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m13.writes import same_name
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m13 import test_learner_records as m13
from tests.fake_keycloak import FakeKeycloak

m13_vault = m13.m13_vault
URL = "/api/v1/learners"
YEAR = "cal-ls-2026"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
NEW: dict[str, Any] = {
    "institutionId": "ins-ls",
    "campusId": None,
    "legalName": "Meera Test Rao",
    "preferredName": None,
    "dateOfBirth": "2022-03-04",
    "email": None,
    "phone": "+919800000001",
    "learnerNumber": "NEX-793",
    "admissionDate": "2026-06-01",
    "enrolment": None,
    "isAnotherPerson": False,
}
ENROL = {"classGroupId": "nex793-cg", "rollNumber": "1", "effectiveFrom": "2026-06-10"}


@pytest.fixture
def school(test_db: DbUrls, m13_vault: object) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) VALUES "
                "('nex793-pr', 'ten-ls', 'ins-ls', 'N793', 'Program', 'course', true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, "
                "name, capacity) VALUES ('nex793-cg', 'ten-ls', 'ins-ls', :y, 'nex793-pr', 'group', 'N793', 'G', 1),"
                "('nex877-cg', 'ten-ls', 'ins-ls', :y, 'nex793-pr', 'group', 'N877', 'H', 1)"
            ),
            {"y": YEAR},
        )
        conn.execute(
            text(
                "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, status) "
                "SELECT 'nex793-' || d, 'ten-ls', 'ins-ls', 'daily', CAST('2026-06-' || d AS date), "
                "'nex793-cg', 'open' FROM unnest(ARRAY['09', '10']) AS d"
            )
        )
        before = set(conn.scalars(text("SELECT id FROM people")))
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            new = [row for row in conn.scalars(text("SELECT id FROM people")) if row not in before]
            for sql in (
                "DELETE FROM attendance_sessions WHERE class_group_id = 'nex793-cg'",
                "DELETE FROM enrolments WHERE program_id='nex793-pr'",
                "DELETE FROM learners WHERE person_id = ANY(:new)",
                "DELETE FROM role_profiles WHERE person_id = ANY(:new)",
                "DELETE FROM people WHERE id = ANY(:new)",
                "DELETE FROM class_groups WHERE program_id='nex793-pr'",
                "DELETE FROM programs WHERE id = 'nex793-pr'",
            ):
                conn.execute(text(sql), {"new": new} if ":new" in sql else {})
        engine.dispose()


def send(client: TestClient, method: str, path: str, body: Any) -> tuple[int, Any, str | None]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    answer = client.request(method, URL + path, json=body, headers=headers)
    data = answer.json()
    details = data.get("error", {}).get("details") or [{}]
    return answer.status_code, data, details[0].get("path")


def people(engine: Engine) -> int:
    with engine.connect() as conn:
        return conn.scalar(text("SELECT count(*) FROM people")) or 0


def test_names_match_in_any_order_or_without_a_middle_name() -> None:
    assert same_name("Meera Rao", "RAO, meera")
    assert same_name("Meera T. Rao", "Meera Rao")
    assert not same_name("Meera Rao", "Meera Shah")


def test_a_new_learner_is_enrolled_all_or_nothing(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    before = people(school)
    for change, status, path in (
        ({"enrolment": {**ENROL, "effectiveFrom": "2026-05-31"}}, 400, "enrolment.effectiveFrom"),
        ({"enrolment": {**ENROL, "classGroupId": "nope"}}, 400, "enrolment.classGroupId"),
        ({"institutionId": "ins-rv"}, 400, "institutionId"),
        ({"campusId": "cmp-rv-south"}, 400, "campusId"),
        ({"dateOfBirth": "2999-01-01"}, 400, "dateOfBirth"),
        ({"admissionDate": "2020-01-01"}, 400, "admissionDate"),
        ({"phone": "12"}, 400, "phone"),
    ):
        assert send(client, "POST", "", {**NEW, **change})[::2] == (status, path)
    assert people(school) == before

    status, data, _ = send(client, "POST", "", {**NEW, "enrolment": ENROL})
    assert status == 201, data
    learner = data["learner"]
    assert (learner["learnerNumber"], learner["status"]) == ("NEX-793", "enrolled")
    assert data["enrolment"]["programId"] == "nex793-pr" and data["enrolment"]["academicYearId"] == YEAR
    assert client.get(f"{URL}/{learner['id']}/enrolments").json()["total"] == 1
    # The learner is on the roll from the first day in the class, not before.
    rolls = [client.get(f"/api/v1/attendance-sessions/nex793-{day}/roster").json()["items"] for day in ("09", "10")]
    assert rolls == [[], [{"learnerId": learner["id"], "rollNumber": "1"}]]
    with school.connect() as conn:
        person = conn.execute(
            text("SELECT is_minor, phone FROM people WHERE id = :p"), {"p": learner["personId"]}
        ).one()
        audits = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE target_id = ANY(:ids) ORDER BY action"),
            {"ids": [learner["id"], data["enrolment"]["id"]]},
        ).all()
    assert tuple(person) == (True, NEW["phone"])
    assert [row[0] for row in audits] == ["m13.enrolment.created", "m13.learner.created"]
    assert not any(value in row[1] for row in audits for value in ("Meera", "9800000001", "2022"))

    # The same child again, a number in use, and a class group that is full.
    twin = {**NEW, "legalName": "RAO Meera", "learnerNumber": "nex-793"}
    assert send(client, "POST", "", twin)[::2] == (409, "learnerNumber")
    twin["learnerNumber"] = "NEX-793B"
    assert send(client, "POST", "", twin)[::2] == (409, "person")
    found = send(client, "POST", "/duplicate-check", {"legalName": "Meera Rao", "dateOfBirth": "2022-03-04"})[1]
    assert [row["learnerId"] for row in found["matches"]] == [learner["id"]]
    twin["isAnotherPerson"] = True
    assert send(client, "POST", "", {**twin, "enrolment": ENROL})[::2] == (409, "enrolment.capacity")
    status, second, _ = send(client, "POST", "", twin)
    assert status == 201 and second["enrolment"] is None
    with school.begin() as conn:
        conn.execute(text("UPDATE class_groups SET capacity = 5 WHERE id = 'nex793-cg'"))
    path = f"/{second['learner']['id']}/enrolments"
    assert send(client, "POST", path, ENROL)[::2] == (409, "rollNumber")
    assert send(client, "POST", path, {**ENROL, "rollNumber": "2"})[0] == 201
    assert send(client, "POST", path, {**ENROL, "rollNumber": "3"})[::2] == (409, "classGroupId")


def test_edit_keeps_what_is_not_sent(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    learner = send(client, "POST", "", NEW)[1]["learner"]
    path = f"/{learner['id']}"
    edit = {key: NEW[key] for key in ("campusId", "legalName", "preferredName", "learnerNumber", "admissionDate")}
    status, saved, _ = send(client, "PUT", path, {**edit, "learnerNumber": "N-1", "preferredName": "Mia"})
    assert status == 200 and saved["learnerNumber"] == "N-1"
    with school.connect() as conn:
        row = conn.execute(
            text("SELECT preferred_name, phone, date_of_birth::text FROM people WHERE id = :p"),
            {"p": learner["personId"]},
        ).one()
        fields = conn.scalar(
            text("SELECT changes::text FROM audit_events WHERE target_id = :l AND action = 'm13.learner.updated'"),
            {"l": learner["id"]},
        )
    assert tuple(row) == ("Mia", NEW["phone"], NEW["dateOfBirth"])
    assert "preferredName" in str(fields) and "legalName" not in str(fields) and "Mia" not in str(fields)
    assert send(client, "PUT", path, {**edit, "dateOfBirth": None})[::2] == (400, "dateOfBirth")
    assert send(client, "PUT", path, {**edit, "dateOfBirth": "2000-01-01"})[0] == 200
    assert send(client, "PUT", path, {**edit, "admissionDate": "2026-05-01"})[0] == 200
    with school.connect() as conn:
        start = conn.scalar(
            text("SELECT effective_from::text FROM role_profiles WHERE id = :p"), {"p": learner["roleProfileId"]}
        )
    assert start == "2026-05-01"
    with school.begin() as conn:
        assert conn.scalar(text("SELECT is_minor FROM people WHERE id = :p"), {"p": learner["personId"]}) is False
        conn.execute(
            text("UPDATE learners SET status = 'withdrawn', left_on = '2026-07-01' WHERE id = :l"),
            {"l": learner["id"]},
        )
    assert send(client, "POST", path + "/enrolments", ENROL)[::2] == (409, "status")


def test_hidden_contact_details_are_not_changed(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    learner = send(client, "POST", "", NEW)[1]["learner"]
    edit = {key: NEW[key] for key in ("campusId", "legalName", "preferredName", "learnerNumber", "admissionDate")}
    right = {"r": "m02.person.read_restricted"}
    with school.begin() as conn:
        rows = conn.execute(
            text("DELETE FROM role_permissions WHERE permission_code = :r RETURNING to_jsonb(role_permissions)::text"),
            right,
        ).all()
    try:
        assert rows
        for change in ({"dateOfBirth": "2021-01-01"}, {"email": None}, {"phone": None}):
            assert send(client, "PUT", f"/{learner['id']}", {**edit, **change})[::2] == (400, next(iter(change)))
        assert send(client, "PUT", f"/{learner['id']}", edit)[0] == 200
    finally:
        with school.begin() as conn:
            for row in rows:
                conn.execute(
                    text(
                        "INSERT INTO role_permissions "
                        "SELECT * FROM jsonb_populate_record(NULL::role_permissions, CAST(:v AS jsonb))"
                    ),
                    {"v": row[0]},
                )


def test_two_requests_cannot_take_one_number(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    bodies = [{**NEW, "legalName": name, "enrolment": ENROL} for name in ("Asha One", "Bala Two")]
    with ThreadPoolExecutor(2) as pool:
        answers = list(pool.map(lambda body: send(client, "POST", "", body), bodies))
    assert sorted(answer[0] for answer in answers) == [201, 409]


def test_right_and_place(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    learner = send(client, "POST", "", NEW)[1]["learner"]
    edit = {key: NEW[key] for key in ("campusId", "legalName", "preferredName", "learnerNumber", "admissionDate")}
    assert send(client, "PUT", "/lrn-unknown", edit)[0] == 404
    # The right at one campus only: a learner of the whole institution is another place.
    with school.begin() as conn:
        kept = conn.execute(
            text(
                "SELECT a.id, a.scope_kind, a.scope_target_id FROM role_assignments a JOIN users u ON u.id = a.user_id "
                "WHERE u.person_id = 'per-ls-priya'"
            )
        ).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = "
                "(SELECT id FROM campuses WHERE institution_id = 'ins-ls' ORDER BY id LIMIT 1) WHERE id = ANY(:ids)"
            ),
            {"ids": [row[0] for row in kept]},
        )
    try:
        assert send(client, "PUT", f"/{learner['id']}", edit)[0] == 404
        assert send(client, "POST", f"/{learner['id']}/enrolments", ENROL)[0] == 404
        other = {**NEW, "learnerNumber": "X", "isAnotherPerson": True}
        assert send(client, "POST", "", other)[::2] == (400, "campusId")
    finally:
        with school.begin() as conn:
            for row in kept:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :i"),
                    {"i": row[0], "k": row[1], "t": row[2]},
                )
    sign_in(client, kc, **TEACHER)
    for method, path, body in (
        ("POST", "", NEW),
        ("PUT", f"/{learner['id']}", edit),
        ("POST", f"/{learner['id']}/enrolments", ENROL),
        ("POST", f"/{learner['id']}/changes", {}),
        ("POST", "/duplicate-check", {"legalName": "A", "dateOfBirth": "2022-03-04"}),
    ):
        assert send(client, method, path, body)[0] == 403


def test_changes(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    sign_in(client, kc)
    saved = send(client, "POST", "", {**NEW, "enrolment": ENROL})[1]
    row = saved["learner"]
    path = "/" + row["id"] + "/changes"
    active = [saved["enrolment"]["id"]]

    def change(action: str, status: int = 200, **extra: Any) -> None:
        body = {"action": action, "expectedAt": row["updatedAt"], "activeIds": active, **extra}
        code, result, _ = send(client, "POST", path, body)
        assert code == status, result
        if code == 200:
            row.update(result)

    change("pause")
    change("pause", 409)
    change("resume")
    dest = {**ENROL, "classGroupId": "nex877-cg", "effectiveFrom": "2026-07-01"}
    change("move", 400, sourceId=active[0], enrolment={**dest, "rollNumber": "x", "effectiveFrom": "2026-06-01"})
    change("move", sourceId=active[0], enrolment=dest)
    change("withdraw", 409, lastDay="2026-07-10")
    with school.connect() as conn:
        active[:] = list(conn.scalars(text("SELECT id FROM enrolments WHERE class_group_id='nex877-cg'")))
    change("withdraw", lastDay="2026-07-10")
    active.clear()
    change("return", 400, enrolment=ENROL)
    change("return", 400, enrolment={**ENROL, "classGroupId": "missing", "effectiveFrom": "2026-08-01"})
    change("return", enrolment={**ENROL, "effectiveFrom": "2026-08-01"})
    assert row["status"] == "enrolled" and row["leftOn"] is None
