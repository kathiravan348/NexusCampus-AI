"""Whole-year rehearsal: what is not ready, module by module, and the printed lists (NEX-816)."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m86.test_rollover import INPUT, TEACHER, decisions
from tests.db.m86.test_rollover import rollover as rollover
from tests.db.m86.test_run_by_class import run_sql
from tests.fake_keycloak import FakeKeycloak

INVOICE = (
    "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, lines, total, "
    "paid, status) VALUES ('m86-inv', 'ten-ls', 'm86-a', 'M86-1', 'INR', '2026-06-01', '2026-06-30', '[{}]', 50000, "
    "20000, 'part_paid')"
)
CLEAN = (
    "DELETE FROM fee_invoices WHERE id = 'm86-inv'",
    "DELETE FROM fee_plans WHERE id = 'm86-plan'",
    "DELETE FROM timetable_slots WHERE id = 'm86-slot'",
    "DELETE FROM subject_offerings WHERE id = 'm86-off'",
    "DELETE FROM subjects WHERE id = 'm86-sub'",
    "DELETE FROM exams WHERE id = 'm86-exam'",
)


def test_checks_lists_and_rights(client: TestClient, kc: FakeKeycloak, rollover: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    run_sql(rollover, INVOICE)
    try:
        run = api("POST", "rollover-runs", INPUT, 201)
        path = f"rollover-runs/{run['id']}"

        def checks() -> dict[str, dict[str, Any]]:
            body = client.get(f"/api/v1/{path}/rehearsal")
            assert body.status_code == 200, body.text
            return {row["key"]: row for row in body.json()["checks"]}

        seen = checks()
        assert len(seen) == 14
        assert (seen["placement"]["count"], seen["placement"]["classGroupIds"]) == (2, ["m86-g0", "m86-g2"])
        assert seen["capacity"]["state"] == "ok"
        for key in ("class_teacher", "subjects", "timetable", "fee_plans"):
            assert seen[key] == {
                "key": key,
                "state": "attention",
                "count": 1,
                "classGroupIds": ["m86-t2a"],
                "amounts": [],
            }
        assert seen["arrears"]["count"] == 1
        assert seen["arrears"]["amounts"] == [{"currency": "INR", "amount": 30000}]

        plan = decisions(client, run["id"])
        stays = {"action": "detain", "toClassGroupId": "m86-t2a", "reasonKey": None}
        api("PUT", f"{path}/decisions/{plan['m86-c']['id']}", stays, 200)
        # The next year gets ready: its plan, a subject without a teacher and a lesson; the class is too small.
        run_sql(
            rollover,
            "UPDATE class_groups SET capacity = 1, homeroom_staff_profile_id = 'rp-ls-priya-staff' "
            "WHERE id = 'm86-t2a'",
            "INSERT INTO fee_plans (id, tenant_id, institution_id, academic_year_id, name, currency, lines, "
            "instalments) VALUES ('m86-plan', 'ten-ls', 'ins-ls', 'm86-next', 'Plan', 'INR', '[{}]', '[{}]')",
            "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m86-sub', 'ten-ls', 'ins-ls', 'M86S', 'Subject', 'core', true)",
            "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
            "staff_profile_ids) VALUES ('m86-off', 'ten-ls', 'm86-next', 'm86-t2a', 'm86-sub', '{}')",
            "INSERT INTO timetable_slots (id, tenant_id, academic_year_id, subject_offering_id, weekday, start, "
            "\"end\", staff_profile_ids, effective_from) VALUES ('m86-slot', 'ten-ls', 'm86-next', 'm86-off', 1, "
            "'09:00', '09:40', '{}', '2027-06-01')",
            "INSERT INTO exams (id, tenant_id, institution_id, academic_year_id, name, starts_on, ends_on, status) "
            "VALUES ('m86-exam', 'ten-ls', 'ins-ls', 'cal-ls-2026', 'Late', '2027-03-01', '2027-03-05', 'planned')",
        )
        before = seen["exams"]["count"]
        seen = checks()
        for key in ("class_teacher", "subjects", "timetable", "fee_plans"):
            assert seen[key]["state"] == "ok", key
        assert seen["capacity"]["classGroupIds"] == ["m86-t2a"]
        assert (seen["teachers"]["count"], seen["teachers"]["classGroupIds"]) == (1, ["m86-t2a"])
        assert seen["exams"]["count"] == before + 1

        # A module that is off or closed to the caller is not read.
        off = "UPDATE entitlements SET enabled = {} WHERE tenant_id = 'ten-ls' AND module_id = 'M30'"
        run_sql(rollover, off.format("false"))
        try:
            hidden = checks()["courses"]
            assert (hidden["state"], hidden["count"], hidden["amounts"]) == ("module_off", 0, [])
        finally:
            run_sql(rollover, off.format("true"))

        plan = decisions(client, run["id"])
        assert plan["m86-a"]["learnerName"]
        listed = api("POST", f"{path}/prints", {"kind": "promotion", "classGroupId": None}, 200)["rows"]
        assert [(row["learnerNumber"], row["action"], row["toClass"]) for row in listed] == [
            ("m86-a", "promote", "Group"),
            ("m86-b", "graduate", None),
        ]
        assert listed[0]["name"] == plan["m86-a"]["learnerName"]
        api("POST", f"{path}/prints", {"kind": "promotion", "classGroupId": "m86-g3"}, 200)
        held = api("POST", f"{path}/prints", {"kind": "detention", "classGroupId": None}, 200)["rows"]
        assert [(row["learnerNumber"], row["action"]) for row in held] == [("m86-c", "detain")]
        assert api.refused("POST", f"{path}/prints", {"kind": "all", "classGroupId": None}, 400) == "kind"
        with rollover.connect() as conn:
            printed = conn.scalars(
                text(
                    "SELECT changes::text FROM audit_events WHERE target_id = :id AND "
                    "action = 'm86.rolloverRun.listPrinted'"
                ),
                {"id": run["id"]},
            ).all()
        assert len(printed) == 3 and listed[0]["name"] not in "".join(printed)

        api("POST", f"{path}/discard", None, 200)
        assert api.refused("POST", f"{path}/prints", {"kind": "promotion", "classGroupId": None}, 409) == "status"
        assert client.get(f"/api/v1/{path}/rehearsal").status_code == 409
        assert client.get("/api/v1/rollover-runs/none/rehearsal").status_code == 404
        sign_in(client, kc, **TEACHER)
        assert client.get(f"/api/v1/{path}/rehearsal").status_code == 403
    finally:
        run_sql(rollover, *CLEAN)


def test_a_module_without_the_right_shows_nothing(client: TestClient, kc: FakeKeycloak, rollover: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    run = api("POST", "rollover-runs", INPUT, 201)
    path = f"rollover-runs/{run['id']}"
    taken = "role_id IN (SELECT role_id FROM role_assignments WHERE user_id = 'usr-ls-priya')"
    codes = "permission_code IN ('m18.fees.read', 'm13.learner.read')"
    with rollover.begin() as conn:
        old = conn.execute(
            text(
                "DELETE FROM role_permissions WHERE "  # noqa: S608
                f"{taken} AND {codes} RETURNING role_id, permission_code, tenant_id"
            )
        ).all()
    assert old
    try:
        sign_in(client, kc)
        checks = {row["key"]: row for row in client.get(f"/api/v1/{path}/rehearsal").json()["checks"]}
        assert [checks[key]["state"] for key in ("fee_plans", "arrears", "refunds")] == ["no_access"] * 3
        assert checks["placement"]["state"] == "attention"
        assert decisions(client, run["id"])["m86-a"]["learnerName"] is None
        api("POST", f"{path}/prints", {"kind": "promotion", "classGroupId": None}, 404)
    finally:
        with rollover.begin() as conn:
            for row in old:
                conn.execute(
                    text("INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:r, :c, :t)"),
                    {"r": row.role_id, "c": row.permission_code, "t": row.tenant_id},
                )
