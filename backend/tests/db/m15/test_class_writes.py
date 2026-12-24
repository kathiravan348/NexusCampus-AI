"""Class groups are changed and copied to another year, and subjects with teachers are given to them (NEX-791)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m15.test_academic_structure import GROUP, TEACHER
from tests.db.m15.test_academic_structure import academics as academics
from tests.db.m15.test_structure_writes import PROGRAM, SUBJECT, Structure
from tests.fake_keycloak import FakeKeycloak

ARJUN, PRIYA = "rp-ls-arjun-staff", "rp-ls-priya-staff"
PERIODS = """[{"id": "per-1", "name": "Term 1", "kind": "term", "startsOn": "2027-06-01", "endsOn": "2027-10-31"},
{"id": "per-2", "name": "Term 2", "kind": "term", "startsOn": "2027-11-01", "endsOn": "2028-03-31"}]"""
SUB = {"subjectId": "m15-ls-sub", "periodId": None, "staffProfileIds": [ARJUN], "weeklyPeriods": 5}


@pytest.fixture
def classes(client: TestClient, kc: FakeKeycloak, academics: Engine) -> Iterator["Structure"]:
    with academics.begin() as conn:
        conn.execute(
            text("UPDATE academic_calendars SET periods = CAST(:p AS jsonb) WHERE id = 'm15-cal'"), {"p": PERIODS}
        )
    sign_in(client, kc)
    try:
        yield Structure(client)
    finally:
        own = "SELECT id FROM class_groups WHERE institution_id = 'ins-ls'"
        with academics.begin() as conn:
            conn.execute(text(f"DELETE FROM subject_offerings WHERE class_group_id IN ({own})"))  # noqa: S608
            conn.execute(text("DELETE FROM class_groups WHERE institution_id = 'ins-ls' AND id NOT LIKE 'm15-%'"))
            conn.execute(text("DELETE FROM subjects WHERE institution_id = 'ins-ls' AND id NOT LIKE 'm15-%'"))


def new_group(classes: Structure, **fields: Any) -> dict[str, Any]:
    saved: dict[str, Any] = classes.send("POST", "class-groups", {**GROUP, "academicYearId": "m15-cal", **fields}, 201)
    return saved


def body_of(group: dict[str, Any], **fields: Any) -> dict[str, Any]:
    return {key: group[key] for key in GROUP} | fields


def offer(classes: Structure, group_id: str, *rows: dict[str, Any], status: int = 201) -> Any:
    return classes.send("POST", "subject-offerings", {"classGroupId": group_id, "offerings": list(rows)}, status)


def audits(engine: Engine, target_id: str) -> list[Any]:
    statement = text("SELECT action, changes::text AS fields FROM audit_events WHERE target_id = :id ORDER BY seq")
    with engine.connect() as conn:
        return list(conn.execute(statement, {"id": target_id}))


def test_teachers_are_the_current_staff(classes: Structure, academics: Engine, kc: FakeKeycloak) -> None:
    rows = classes.client.get("/api/v1/teachers").json()["items"]
    assert {row["staffProfileId"] for row in rows} == {ARJUN, PRIYA}
    assert set(rows[0]) == {"staffProfileId", "name", "institutionId", "campusId"}
    with academics.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET effective_to = '2026-12-01' WHERE id = :id"), {"id": ARJUN})
    try:
        rows = classes.client.get("/api/v1/teachers").json()["items"]
        assert [row["staffProfileId"] for row in rows] == [PRIYA]
        body = {**GROUP, "academicYearId": "m15-cal"}
        assert classes.refuse("POST", "class-groups", body, 400) == "homeroomStaffProfileId"
    finally:
        with academics.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET effective_to = NULL WHERE id = :id"), {"id": ARJUN})
    sign_in(classes.client, kc, **TEACHER)
    assert classes.client.get("/api/v1/teachers").status_code == 403


def test_a_class_group_changes(classes: Structure, academics: Engine) -> None:
    group = new_group(classes)
    path = f"class-groups/{group['id']}"
    changed = classes.send("PUT", path, body_of(group, name="Blue", capacity=None, yearLevelId=None), 200)
    assert (changed["name"], changed["capacity"], changed["yearLevelId"]) == ("Blue", None, None)
    assert [row.action for row in audits(academics, group["id"])] == [
        "m15.classGroup.created",
        "m15.classGroup.updated",
    ]
    assert "Blue" not in audits(academics, group["id"])[1].fields
    new_group(classes, code="Second")
    for fields, status, where in (
        ({"code": "second"}, 409, "code"),
        ({"academicYearId": "cal-ls-2026"}, 400, "academicYearId"),
        ({"programId": "m15-ls-alt", "yearLevelId": None}, 400, "programId"),
        ({"campusId": "cmp-rv-north"}, 400, "campusId"),
        ({"homeroomStaffProfileId": "rp-rv-helen-staff"}, 400, "homeroomStaffProfileId"),
    ):
        assert classes.refuse("PUT", path, body_of(group, **fields), status) == where
    classes.send("PUT", "class-groups/m15-rv-group", body_of(group), 404)


def test_subjects_and_teachers_of_a_class(classes: Structure, academics: Engine) -> None:
    group = new_group(classes)
    first, second = {**SUB, "periodId": "per-1"}, {**SUB, "periodId": "per-2", "staffProfileIds": []}
    saved = offer(classes, group["id"], first, second)["subjectOfferings"]
    assert [(row["periodId"], row["staffProfileIds"]) for row in saved] == [("per-1", [ARJUN]), ("per-2", [])]
    assert {row["academicYearId"] for row in saved} == {"m15-cal"}
    assert [row.action for row in audits(academics, saved[0]["id"])] == ["m15.subjectOffering.created"]

    path = f"subject-offerings/{saved[1]['id']}"
    edit = {"periodId": "per-2", "staffProfileIds": [PRIYA, ARJUN], "weeklyPeriods": 4}
    assert classes.send("PUT", path, edit, 200)["staffProfileIds"] == [PRIYA, ARJUN]
    assert classes.refuse("PUT", path, {**edit, "periodId": None}, 409) == "periodId"
    for fields, where in (
        ({"periodId": "per-9"}, "periodId"),
        ({"staffProfileIds": ["rp-rv-helen-staff"]}, "staffProfileIds"),
        ({"staffProfileIds": [PRIYA, PRIYA]}, "staffProfileIds"),
        ({"weeklyPeriods": 61}, "weeklyPeriods"),
    ):
        assert classes.refuse("PUT", path, {**edit, **fields}, 400) == where
    for rows, status, where in (
        ([SUB], 409, "offerings.0.subjectId"),
        ([{**SUB, "subjectId": "m15-rv-sub"}], 400, "offerings.0.subjectId"),
        ([{**SUB, "staffProfileIds": ["rp-ls-sunita-guardian"]}], 400, "offerings.0.staffProfileIds"),
        ([{**SUB, "periodId": "per-9"}], 400, "offerings.0.periodId"),
        ([], 400, "offerings"),
    ):
        assert offer(classes, group["id"], *rows, status=status)["error"]["details"][0]["path"] == where
    assert offer(classes, "m15-rv-group", SUB, status=400)["error"]["details"][0]["path"] == "classGroupId"

    # All or none: the second row is refused, so the first is not saved either.
    maths = classes.send("POST", "subjects", SUBJECT, 201)
    offer(classes, group["id"], {**SUB, "subjectId": maths["id"]}, {**SUB, "subjectId": maths["id"]}, status=409)
    listed = classes.client.get("/api/v1/subject-offerings", params={"academicYearId": "m15-cal"}).json()
    assert listed["total"] == 2
    of_class = {"classGroupId": group["id"]}
    assert classes.client.get("/api/v1/subject-offerings", params=of_class).json()["total"] == 2
    of_class = {"classGroupId": "m15-rv-group"}
    assert classes.client.get("/api/v1/subject-offerings", params=of_class).status_code == 404


def test_only_an_unused_subject_is_removed(classes: Structure, academics: Engine) -> None:
    group = new_group(classes)
    (free, used) = offer(classes, group["id"], {**SUB, "periodId": "per-1"}, {**SUB, "periodId": "per-2"})[
        "subjectOfferings"
    ]
    with academics.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO coverage_entries (id, tenant_id, subject_offering_id, topic_id, status) "
                "VALUES ('m15-cov', 'ten-ls', :id, 'topic', 'not_started')"
            ),
            {"id": used["id"]},
        )
    try:
        assert classes.remove("/api/v1/subject-offerings/" + used["id"]) == 409
    finally:
        with academics.begin() as conn:
            conn.execute(text("DELETE FROM coverage_entries WHERE id = 'm15-cov'"))
    url = "/api/v1/subject-offerings/"
    assert classes.remove(url + free["id"]) == 204
    assert classes.remove(url + free["id"]) == 404
    assert classes.remove(url + "m15-rv-off") == 404
    assert audits(academics, free["id"])[-1].action == "m15.subjectOffering.removed"


def test_copy_to_the_next_year(classes: Structure, academics: Engine) -> None:
    group = new_group(classes, academicYearId="cal-ls-2026")
    offer(classes, group["id"], SUB)
    copy = {"academicYearId": "m15-cal", "classGroupIds": [group["id"], "m15-ls-group"], "withSubjects": True}
    saved = classes.send("POST", "class-groups/copy", copy, 201)
    first = saved["classGroups"][0]
    assert first["id"] != group["id"] and first["academicYearId"] == "m15-cal"
    assert first["homeroomStaffProfileId"] is None and first["capacity"] == GROUP["capacity"]
    assert {row["code"] for row in saved["classGroups"]} == {"New_1", "G"}
    assert [(row["staffProfileIds"], row["periodId"]) for row in saved["subjectOfferings"]] == [([], None)] * 2
    assert {row["classGroupId"] for row in saved["subjectOfferings"]} == {row["id"] for row in saved["classGroups"]}
    assert "m15.classGroup.copied" in [row.action for row in audits(academics, "m15-cal")]
    # A second time every code is taken, and nothing of another institution goes along.
    assert classes.refuse("POST", "class-groups/copy", copy, 409) == "classGroupIds.0"
    for fields, where in (
        ({"academicYearId": "cal-rv-2026"}, "academicYearId"),
        ({"classGroupIds": ["m15-rv-group"]}, "classGroupIds.0"),
        ({"classGroupIds": []}, "classGroupIds"),
    ):
        assert classes.refuse("POST", "class-groups/copy", {**copy, **fields}, 400) == where


def test_only_where_the_caller_holds_the_right(classes: Structure, academics: Engine, kc: FakeKeycloak) -> None:
    everywhere = new_group(classes, campusId=None)
    own = new_group(classes, code="Own")
    offering = offer(classes, everywhere["id"], SUB)["subjectOfferings"][0]
    select = "SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'"
    narrow = (
        "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'cmp-ls-main' "
        "WHERE user_id = 'usr-ls-priya'"
    )
    with academics.begin() as conn:
        before = conn.execute(text(select)).all()
        conn.execute(text(narrow))
    try:
        classes.send("PUT", f"class-groups/{everywhere['id']}", body_of(everywhere), 404)
        assert classes.refuse("PUT", f"class-groups/{own['id']}", body_of(own, campusId=None), 400) == "campusId"
        assert classes.send("PUT", f"class-groups/{own['id']}", body_of(own, name="Mine"), 200)["name"] == "Mine"
        edit: dict[str, Any] = {"periodId": None, "staffProfileIds": [], "weeklyPeriods": None}
        classes.send("PUT", f"subject-offerings/{offering['id']}", edit, 404)
        assert classes.remove(f"/api/v1/subject-offerings/{offering['id']}") == 404
        assert offer(classes, everywhere["id"], SUB, status=400)["error"]["details"][0]["path"] == "classGroupId"
        assert classes.refuse("POST", "programs", PROGRAM, 400) == "institutionId"
        assert classes.refuse("POST", "subjects", SUBJECT, 400) == "institutionId"
        classes.send("PUT", "subjects/m15-ls-sub", SUBJECT, 404)
    finally:
        with academics.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
    sign_in(classes.client, kc, **TEACHER)
    for method, path in (
        ("PUT", f"class-groups/{own['id']}"),
        ("POST", "class-groups/copy"),
        ("POST", "subject-offerings"),
        ("PUT", f"subject-offerings/{offering['id']}"),
    ):
        classes.send(method, path, {}, 403)
    assert classes.remove(f"/api/v1/subject-offerings/{offering['id']}") == 403
