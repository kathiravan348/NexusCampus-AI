"""Year-end by class: parallel classes, many changes, refresh, discard, and refusals after changes (NEX-815, D324)."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m86.test_rollover import INPUT, TEACHER, decisions, enrolments
from tests.db.m86.test_rollover import rollover as rollover
from tests.fake_keycloak import FakeKeycloak


def run_sql(engine: Engine, *statements: str) -> None:
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))


def test_refresh_change_many_and_confirm(client: TestClient, kc: FakeKeycloak, rollover: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    # Two classes of level 1: the second one goes to the second class of level 2.
    run_sql(
        rollover,
        "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, year_level_id, kind, "
        "code, name) SELECT 'm86-g1b', tenant_id, institution_id, academic_year_id, program_id, year_level_id, kind, "
        "'G1B', 'Second' FROM class_groups WHERE id = 'm86-g1'",
        "UPDATE enrolments SET class_group_id = 'm86-g1b' WHERE id = 'm86-a-en'",
        "UPDATE class_groups SET capacity = 1 WHERE id = 'm86-t2b'",
    )
    run = api("POST", "rollover-runs", INPUT, 201)
    path = f"rollover-runs/{run['id']}"
    plan = decisions(client, run["id"])
    assert plan["m86-a"]["toClassGroupId"] == "m86-t2b"

    def by_class() -> dict[str, Any]:
        return dict(client.get(f"/api/v1/{path}/classes").json())

    seen = by_class()
    assert seen["changedSince"] == 0
    second = next(row for row in seen["classes"] if row["classGroupId"] == "m86-g1b")
    assert (second["name"], second["counts"]["promote"]) == ("Second", 1)
    target = next(row for row in seen["targets"] if row["classGroupId"] == "m86-t2b")
    assert (target["incoming"], target["enrolled"], target["capacity"]) == (1, 0, 1)
    rows = client.get(f"/api/v1/{path}/decisions", params={"classGroupId": "m86-g1b"}).json()["items"]
    assert [row["learnerId"] for row in rows] == ["m86-a"]

    many = {
        "decisionIds": [plan["m86-c"]["id"], plan["m86-d"]["id"]],
        "action": "detain",
        "toClassGroupId": "m86-t2a",
        "reasonKey": None,
    }
    api("POST", f"{path}/decisions/change", {**many, "decisionIds": [plan["m86-c"]["id"], "none"]}, 404)
    assert api.refused("POST", f"{path}/decisions/change", {**many, "toClassGroupId": "m86-g1"}, 400)
    assert api("POST", f"{path}/decisions/change", many, 200) == {"changed": 2}
    assert decisions(client, run["id"])["m86-d"]["toClassGroupId"] == "m86-t2a"

    # Learner a leaves the class and b joins again elsewhere: nothing is confirmed until the dry run is updated.
    run_sql(
        rollover,
        "UPDATE enrolments SET status = 'withdrawn', effective_to = '2026-12-01' WHERE id = 'm86-a-en'",
        "DELETE FROM promotion_decisions WHERE learner_id = 'm86-b'",
    )
    assert by_class()["changedSince"] == 2
    assert api.refused("POST", f"{path}/confirm", None, 409) == "decisions"
    counts = api("POST", f"{path}/refresh", None, 200)["counts"]
    assert counts == {"promote": 0, "detain": 2, "graduate": 1, "transfer": 0, "skip": 1}
    plan = decisions(client, run["id"])
    assert plan["m86-a"]["reasonKey"] == "m86.promotion.placementChanged"
    assert plan["m86-c"]["overriddenByStaffProfileId"] is not None  # staff decisions stay
    before = enrolments(rollover)
    api("POST", f"{path}/confirm", None, 200)
    assert api.refused("POST", f"{path}/refresh", None, 409) == "status"
    assert api.refused("POST", f"{path}/discard", None, 409) == "status"

    # A later change of the new placement blocks the roll-back; without it everything comes back.
    new = "UPDATE enrolments SET {} WHERE learner_id = 'm86-c' AND academic_year_id = 'm86-next'"
    run_sql(rollover, new.format("status = 'withdrawn', effective_to = '2027-07-01'"))
    assert api.refused("POST", f"{path}/rollback", None, 409) == "learners"
    run_sql(rollover, new.format("status = 'active', effective_to = NULL"))
    run_sql(rollover, "UPDATE learners SET status = 'alumni' WHERE id = 'm86-b'")
    assert api.refused("POST", f"{path}/rollback", None, 409) == "learners"
    run_sql(rollover, "UPDATE learners SET status = 'graduated' WHERE id = 'm86-b'")
    api("POST", f"{path}/rollback", None, 200)
    assert enrolments(rollover) == before


def test_discard_and_places(client: TestClient, kc: FakeKeycloak, rollover: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    turned = {**INPUT, "fromAcademicYearId": INPUT["toAcademicYearId"], "toAcademicYearId": INPUT["fromAcademicYearId"]}
    assert api.refused("POST", "rollover-runs", turned, 400) == "toAcademicYearId"
    run = api("POST", "rollover-runs", INPUT, 201)
    path = f"rollover-runs/{run['id']}"
    assert api("POST", f"{path}/discard", None, 200)["status"] == "discarded"
    second = api("POST", "rollover-runs", INPUT, 201)  # the year is free again
    path = f"rollover-runs/{second['id']}"

    # The same right at another place: the run is not there.
    with rollover.connect() as conn:
        old = conn.execute(
            text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'")
        ).all()
    assert old
    try:
        run_sql(
            rollover,
            "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = (SELECT id FROM campuses "
            "WHERE institution_id = 'ins-ls' ORDER BY id LIMIT 1) WHERE user_id = 'usr-ls-priya'",
        )
        sign_in(client, kc)
        assert client.get("/api/v1/rollover-runs").json()["items"] == []
        for method, tail in (("GET", "classes"), ("GET", "decisions"), ("POST", "confirm"), ("POST", "discard")):
            api(method, f"{path}/{tail}", None, 404)
        assert api.refused("POST", "rollover-runs", INPUT, 400) == "institutionId"
    finally:
        with rollover.begin() as conn:
            for row in old:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :i"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "i": row.id},
                )
    sign_in(client, kc, **TEACHER)
    api("POST", f"{path}/refresh", None, 403)
