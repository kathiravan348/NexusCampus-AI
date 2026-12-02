"""M29 API: reads, lesson-plan workflow, coverage, replay, tenant boundaries, audit and schema (NEX-280)."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text

from nexus.core.models import Base
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m29 import service as m29_service
from nexus.modules.m29.models import CoverageEntry, LessonPlan, Outcome, OutcomeFramework, OutcomeMapping, SyllabusUnit
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
OFFERING = "m29-off"
PLAN: dict[str, object] = {
    "subjectOfferingId": OFFERING,
    "staffProfileId": "rp-ls-arjun-staff",
    "date": "2026-11-30",
    "timetableSlotId": None,
    "title": "Story sequencing",
    "topicIds": ["m29-top-1"],
    "outcomeIds": ["m29-out-1"],
    "objectives": "Retell a story in order.",
    "activities": [{"order": 1, "title": "Picture cards", "minutes": 15, "kind": "practice"}],
    "resources": "Picture cards",
    "source": "manual",
}
TOPICS = [
    {"id": "m29-top-1", "title": "Beginning, middle, end", "order": 1, "outcomeIds": ["m29-out-1"]},
    {"id": "m29-top-2", "title": "Retelling", "order": 2, "outcomeIds": []},
]


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


@pytest.fixture
def curriculum(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
                "VALUES ('m29-prog', 'ten-ls', 'ins-ls', 'M29P', 'Program', 'course', true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, credits, active) "
                "VALUES ('m29-sub', 'ten-ls', 'ins-ls', 'M29S', 'Stories', 'core', NULL, true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, "
                "code, name) VALUES ('m29-group', 'ten-ls', 'ins-ls', 'cal-ls-2026', 'm29-prog', 'batch', 'M29G', 'G')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
                "staff_profile_ids) VALUES ('m29-off', 'ten-ls', 'cal-ls-2026', 'm29-group', 'm29-sub', "
                "'{rp-ls-arjun-staff}')"
            )
        )
        for tenant, fw in (("ten-ls", "m29-fw"), ("ten-rv", "m29-fw-rv")):
            conn.execute(
                text(
                    "INSERT INTO outcome_frameworks (id, tenant_id, institution_id, code, name, kind, source, "
                    "case_document_uri, version, active) VALUES (:id, :t, NULL, 'EYFS', 'Early goals', 'milestones', "
                    "'local', NULL, '1', true)"
                ),
                {"id": fw, "t": tenant},
            )
        conn.execute(
            text(
                'INSERT INTO outcomes (id, tenant_id, framework_id, parent_id, code, statement, "order", '
                "case_item_id, subject_ids, year_level_ids) VALUES "
                "('m29-out-1', 'ten-ls', 'm29-fw', NULL, 'L1', 'Retells a story', 1, NULL, '{}', '{}'), "
                "('m29-out-2', 'ten-ls', 'm29-fw', 'm29-out-1', 'L1.a', 'Uses order words', 2, NULL, '{}', '{}')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO outcome_mappings (id, tenant_id, from_outcome_id, to_outcome_id, strength) "
                "VALUES ('m29-map', 'ten-ls', 'm29-out-2', 'm29-out-1', 2)"
            )
        )
        conn.execute(
            text(
                'INSERT INTO syllabus_units (id, tenant_id, subject_id, year_level_id, code, title, "order", '
                "planned_hours, outcome_ids, topics) VALUES ('m29-unit', 'ten-ls', 'm29-sub', NULL, 'U1', "
                "'Stories', 1, 4.5, '{m29-out-1}', CAST(:topics AS jsonb))"
            ),
            {"topics": json.dumps(TOPICS)},
        )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM coverage_entries WHERE subject_offering_id = :o"), {"o": OFFERING})
            conn.execute(text("DELETE FROM lesson_plans WHERE subject_offering_id = :o"), {"o": OFFERING})
            conn.execute(text("DELETE FROM syllabus_units WHERE id = 'm29-unit'"))
            conn.execute(text("DELETE FROM outcome_mappings WHERE id = 'm29-map'"))
            conn.execute(text("DELETE FROM outcomes WHERE id IN ('m29-out-2', 'm29-out-1')"))
            conn.execute(text("DELETE FROM outcome_frameworks WHERE id IN ('m29-fw', 'm29-fw-rv')"))
            conn.execute(text("DELETE FROM subject_offerings WHERE id = 'm29-off'"))
            conn.execute(text("DELETE FROM class_groups WHERE id = 'm29-group'"))
            conn.execute(text("DELETE FROM subjects WHERE id = 'm29-sub'"))
            conn.execute(text("DELETE FROM programs WHERE id = 'm29-prog'"))
        engine.dispose()


@pytest.mark.usefixtures("curriculum")
def test_reads_filters_and_tenant_boundaries(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **TEACHER)
    frameworks = client.get(API + "outcome-frameworks").json()
    assert [row["id"] for row in frameworks["items"]] == ["m29-fw"]
    assert frameworks["items"][0]["createdAt"].endswith("Z") and frameworks["items"][0]["institutionId"] is None
    outcomes = client.get(API + "outcomes", params={"frameworkId": "m29-fw"}).json()
    assert [row["parentId"] for row in outcomes["items"]] == [None, "m29-out-1"]
    assert client.get(API + "outcome-mappings", params={"frameworkId": "m29-fw"}).json()["total"] == 1
    units = client.get(API + "syllabus-units", params={"subjectId": "m29-sub"}).json()["items"]
    assert units[0]["plannedHours"] == 4.5 and units[0]["topics"] == TOPICS
    for route, params in (
        ("outcomes", {"frameworkId": "m29-fw-rv"}),
        ("outcome-mappings", {"frameworkId": "missing"}),
        ("syllabus-units", {"subjectId": "missing"}),
        ("lesson-plans", {"subjectOfferingId": "missing"}),
        ("syllabus-coverage", {"subjectOfferingId": "missing"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", route
    assert client.get(API + "syllabus-coverage").status_code == 400
    coverage = client.get(API + "syllabus-coverage", params={"subjectOfferingId": OFFERING}).json()
    assert coverage == {
        "coverage": {"subjectOfferingId": OFFERING, "topicsTotal": 2, "topicsCovered": 0, "percentBps": 0},
        "entries": [],
    }


@pytest.mark.usefixtures("curriculum")
def test_workflow_review_delivery_and_coverage(
    client: TestClient, kc: FakeKeycloak, curriculum: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Frozen at 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
    monkeypatch.setattr(m29_service, "_now", lambda: datetime(2026, 12, 2, 20, 0, tzinfo=UTC))
    sign_in(client, kc, **TEACHER)
    created = client.post(API + "lesson-plans", json=PLAN, headers=csrf(client))
    assert created.status_code == 201, created.text
    plan = created.json()
    assert plan["status"] == "draft" and plan["id"].startswith("lpl_") and plan["reviewNote"] is None
    url = API + f"lesson-plans/{plan['id']}"
    updated = client.put(url, json={**PLAN, "title": "Story order"}, headers=csrf(client))
    assert updated.status_code == 200 and updated.json()["title"] == "Story order"
    assert client.post(url + "/submit", json={}, headers=csrf(client)).json()["status"] == "submitted"
    edit = client.put(url, json=PLAN, headers=csrf(client))
    assert edit.status_code == 409 and edit.json()["error"]["details"][0]["path"] == "status"
    denied = client.post(url + "/review", json={"decision": "approve", "note": None}, headers=csrf(client))
    assert denied.status_code == 403  # the teacher has no review permission

    sign_in(client, kc)  # Priya, administrator: reviews someone else's plan
    note = client.post(url + "/review", json={"decision": "return", "note": None}, headers=csrf(client))
    assert note.status_code == 400 and note.json()["error"]["details"][0]["path"] == "note"
    approved = client.post(url + "/review", json={"decision": "approve", "note": None}, headers=csrf(client))
    assert approved.status_code == 200
    assert (
        approved.json()["status"] == "approved" and approved.json()["reviewedByStaffProfileId"] == "rp-ls-priya-staff"
    )
    assert client.post(url + "/delivered", json={"deliveredOn": "2026-11-30"}, headers=csrf(client)).status_code == 403

    sign_in(client, kc, **TEACHER)
    late = client.post(url + "/delivered", json={"deliveredOn": "2026-12-04"}, headers=csrf(client))
    assert late.status_code == 400 and late.json()["error"]["details"][0]["path"] == "deliveredOn"
    delivered = client.post(url + "/delivered", json={"deliveredOn": "2026-12-03"}, headers=csrf(client))
    assert delivered.status_code == 200 and delivered.json()["status"] == "delivered"
    again = client.post(url + "/submit", json={}, headers=csrf(client))
    assert again.status_code == 409 and again.json()["error"]["code"] == "conflict"
    coverage = client.get(API + "syllabus-coverage", params={"subjectOfferingId": OFFERING}).json()
    assert coverage["coverage"]["topicsCovered"] == 1 and coverage["coverage"]["percentBps"] == 5000
    assert coverage["entries"][0]["lessonPlanId"] == plan["id"] and coverage["entries"][0]["status"] == "covered"
    listed = client.get(API + "lesson-plans", params={"subjectOfferingId": OFFERING}).json()
    assert [row["status"] for row in listed["items"]] == ["delivered"]
    with curriculum.connect() as conn:
        audit = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id ORDER BY seq"), {"id": plan["id"]}
        ).all()
    assert [row.action.rsplit(".", 1)[1] for row in audit] == [
        "created",
        "updated",
        "submitted",
        "reviewed",
        "delivered",
    ]
    assert all(set(change) == {"field", "sensitive"} for row in audit for change in row.changes)


@pytest.mark.usefixtures("curriculum")
def test_invalid_plans_follow_mock_order(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **TEACHER)
    url = API + "lesson-plans"
    cases: list[tuple[dict[str, object], int, str]] = [
        ({**PLAN, "tenantId": "ten-rv"}, 400, ""),
        ({**PLAN, "topicIds": []}, 400, "topicIds"),
        ({**PLAN, "topicIds": ["m29-top-1", "m29-top-1"]}, 400, "topicIds"),
        ({**PLAN, "staffProfileId": "rp-ls-priya-staff"}, 403, ""),
        ({**PLAN, "subjectOfferingId": "missing"}, 400, "subjectOfferingId"),
        ({**PLAN, "timetableSlotId": "missing"}, 400, "timetableSlotId"),
        ({**PLAN, "topicIds": ["missing"]}, 400, "topicIds"),
        ({**PLAN, "outcomeIds": ["missing"]}, 400, "outcomeIds"),
    ]
    for body, status, path in cases:
        res = client.post(url, json=body, headers=csrf(client))
        assert res.status_code == status, (body, res.text)
        if status == 400:
            assert res.json()["error"]["details"][0]["path"] == path
    bad = client.post(url, content="{", headers={**csrf(client), "Content-Type": "application/json"})
    assert bad.status_code == 400 and bad.json()["error"]["details"][0]["path"] == ""


@pytest.mark.usefixtures("curriculum")
def test_reviewer_cannot_review_own_plan_and_replay_writes_once(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    own = {**PLAN, "staffProfileId": "rp-ls-priya-staff"}
    first = client.post(API + "lesson-plans", json=own, headers=csrf(client, "m29-replay-1"))
    second = client.post(API + "lesson-plans", json=own, headers=csrf(client, "m29-replay-1"))
    assert first.status_code == second.status_code == 201 and first.json()["id"] == second.json()["id"]
    url = API + f"lesson-plans/{first.json()['id']}"
    assert client.post(url + "/submit", json={}, headers=csrf(client)).status_code == 200
    review = client.post(url + "/review", json={"decision": "approve", "note": None}, headers=csrf(client))
    assert review.status_code == 403
    listed = client.get(API + "lesson-plans", params={"subjectOfferingId": OFFERING}).json()
    assert listed["total"] == 1


def test_module_switch_and_guard_precede_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **TEACHER)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M29'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.get(API + "outcome-frameworks"),
            client.post(API + "lesson-plans", content="{", headers=csrf(client)),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


def test_models_and_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (OutcomeFramework, Outcome, OutcomeMapping, SyllabusUnit, LessonPlan, CoverageEntry):
            name = str(model.__tablename__)
            table = Base.metadata.tables[name]
            columns = {
                c["name"]: (c["type"].compile(dialect=conn.dialect), c["nullable"]) for c in inspector.get_columns(name)
            }
            assert columns == {c.name: (str(c.type.compile(dialect=conn.dialect)), c.nullable) for c in table.columns}
            assert {tuple(u["column_names"]) for u in inspector.get_unique_constraints(name)} == {
                tuple(c.name for c in u.columns) for u in table.constraints if isinstance(u, UniqueConstraint)
            }
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True)
            assert conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name}) == (
                "tenant_isolation"
            )
    engine.dispose()
