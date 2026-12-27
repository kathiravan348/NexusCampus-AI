"""M92 who may watch (NEX-868, D349): chosen by name, by role and place, classrooms locked, everybody is told."""

import json
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from tests.db.stage7 import SCHOOL, TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.db.stage7.test_m92 import AT, NORTH, RECORDER, SOUTH, camera
from tests.fake_keycloak import FakeKeycloak

TOM_STAFF, AMIRA_STAFF, HELEN_STAFF = "rp-rv-tom-staff", "rp-rv-amira-staff", "rp-rv-helen-staff"
AMIRA = "amira.shah@riverside.example.edu"
#: Every day used below is 2 or more away, so the date at the school or in UTC makes no difference.
TODAY = datetime.now(UTC).date()
RULE = {"institutionId": SCHOOL, "basis": "Checked with our lawyer", "rulesChecked": True, "peopleTold": True}


def chosen(staff: str, *cameras: str, **more: object) -> dict[str, object]:
    days = {"from": str(TODAY - timedelta(days=2)), "to": str(TODAY + timedelta(days=30))}
    hours = {"weekdays": [5, 1], "startTime": "08:00", "endTime": "15:30"}
    return {"staffProfileId": staff, "cameraIds": list(cameras), **hours, **days, **more}


@pytest.fixture
def cams(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> Iterator[dict[str, str]]:
    """A gate and a classroom camera at each campus; the owner is signed in, nobody drives a bus."""
    owner(client, kc)
    made = {}
    with stage7_db.begin() as conn:
        for name, campus in (("north", NORTH), ("south", SOUTH)):
            insert(conn, "rooms", id=f"rom-t-{name}", tenant_id=TENANT, institution_id=SCHOOL, campus_id=campus,
                   code=f"t-{name}", name=name, kind="classroom", active=True,
                   created_at=AT, updated_at=AT)  # fmt: skip
    for name, campus in (("north", NORTH), ("south", SOUTH)):
        recorder = send(client, "POST", "camera-recorders", {**RECORDER, "campusId": campus}, 201)["id"]
        made[name] = send(client, "POST", "cameras", camera(recorder), 201)["id"]
        room = camera(recorder, channel=2, placeKind="classroom", placeId=f"rom-t-{name}")
        made[f"{name}-room"] = send(client, "POST", "cameras", room, 201)["id"]
    try:
        yield made
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM rooms WHERE id LIKE 'rom-t-%'"))


def test_who_can_be_chosen(client: TestClient, stage7_db: Engine, cams: dict[str, str]) -> None:
    offered = client.get("/api/v1/camera-viewer-choices").json()
    people = {row["staffProfileId"]: row for row in offered["people"]}
    # Nobody is offered to themselves; no guardian and no learner is there.
    assert set(people) == {TOM_STAFF, AMIRA_STAFF}
    assert people[TOM_STAFF]["campusIds"] == people[TOM_STAFF]["classroomCampusIds"] == [NORTH]
    assert people[AMIRA_STAFF]["campusIds"] == [SOUTH]
    for staff in ("rp-rv-grace-guardian", "rp-rv-oliver-learner", "rp-rv-amira-guardian", AMIRA_STAFF, HELEN_STAFF):
        send(client, "POST", "camera-viewers", chosen(staff, cams["north"]), 422)
    made = send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 201)
    assert (made["staffName"], made["qualifies"], made["weekdays"], made["campusId"]) == (
        "Thomas Walsh", True, [1, 5], NORTH,
    )  # fmt: skip
    assert made["chosenByStaffProfileId"] == HELEN_STAFF and made["endedAt"] is None
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"])[:2] == ["staffProfileId", "cameraIds"]

    def role(right: str | None) -> None:
        """Tom's only right becomes `right`; `None` gives the teacher role back."""
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'asg-m92v'"))
            conn.execute(
                text("UPDATE role_assignments SET effective_to = :d WHERE user_id = :u AND id <> 'asg-m92v'"),
                {"u": tom, "d": None if right is None else TODAY - timedelta(days=3)},
            )
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'rol-m92v'"))
            if right is None:
                conn.execute(text("DELETE FROM roles WHERE id = 'rol-m92v'"))
                return
            conn.execute(
                text(
                    "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                    "VALUES ('rol-m92v', :t, 'M92', false, '{campus}') ON CONFLICT DO NOTHING"
                ),
                {"t": TENANT},
            )
            insert(conn, "role_permissions", tenant_id=TENANT, role_id="rol-m92v", permission_code=right)
            insert(conn, "role_assignments", id="asg-m92v", tenant_id=TENANT, user_id=tom, role_id="rol-m92v",
                   scope_kind="campus", scope_target_id=NORTH, effective_from=TODAY - timedelta(days=9),
                   granted_by=tom)  # fmt: skip

    def tom_now() -> tuple[bool, bool, bool]:
        row = next(row for row in read(client, "camera-viewers") if row["id"] == made["id"])
        rows = client.get("/api/v1/camera-viewer-choices").json()["people"]
        who = next((row for row in rows if row["staffProfileId"] == TOM_STAFF), None)
        return row["qualifies"], who is not None, bool(who and who["classroomCampusIds"])

    with stage7_db.begin() as conn:
        tom = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": TOM})
        year = conn.scalar(text("SELECT id FROM academic_calendars WHERE institution_id = :i LIMIT 1"), {"i": SCHOOL})
        insert(conn, "programs", id="prg-m92", tenant_id=TENANT, institution_id=SCHOOL, code="M92", name="M92",
               kind="course", active=True)  # fmt: skip
        for row_id, campus in (("clg-m92-n", NORTH), ("clg-m92-s", SOUTH)):
            insert(conn, "class_groups", id=row_id, tenant_id=TENANT, institution_id=SCHOOL, campus_id=campus,
                   academic_year_id=year, program_id="prg-m92", kind="group", code=row_id, name="M92")  # fmt: skip
    try:
        # A driver or cleaner has at most a bus role: gone at once. Gate staff: gates, never classrooms.
        role("m52.attendance.take")
        assert tom_now() == (False, False, False)
        send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 422)
        role("m60.gate.record")
        assert tom_now() == (True, True, False)
        # A teacher of one class: at the campus of that class, and nowhere else.
        role("m17.attendance.mark")
        for group, there in (("clg-m92-n", True), ("clg-m92-s", False)):
            with stage7_db.begin() as conn:
                scoped = "UPDATE role_assignments SET scope_kind = 'class', scope_target_id = :g WHERE id = 'asg-m92v'"
                conn.execute(text(scoped), {"g": group})
            assert tom_now() == (there, there, there), group
        role(None)
        assert tom_now() == (True, True, True)
        with stage7_db.begin() as conn:
            insert(conn, "vehicles", id="veh-m92v", tenant_id=TENANT, plate="M 92", seats=9, kind="bus", active=True)
            insert(conn, "driver_assignments", id="drv-m92v", tenant_id=TENANT, vehicle_id="veh-m92v",
                   driver_staff_profile_id=TOM_STAFF, valid_from=TODAY - timedelta(days=5))  # fmt: skip
        assert tom_now() == (True, True, False)
        send(client, "POST", "camera-classroom-rules", RULE, 201)
        send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north-room"]), 422)
    finally:
        role(None)
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM driver_assignments WHERE id = 'drv-m92v'"))
            conn.execute(text("DELETE FROM vehicles WHERE id = 'veh-m92v'"))
            conn.execute(text("DELETE FROM class_groups WHERE id LIKE 'clg-m92-%'"))
            conn.execute(text("DELETE FROM programs WHERE id = 'prg-m92'"))


def test_what_a_choice_must_say(client: TestClient, stage7_db: Engine, cams: dict[str, str]) -> None:
    good = chosen(TOM_STAFF, cams["north"])
    wrong: tuple[dict[str, object], ...] = (
        {"cameraIds": []},
        {"cameraIds": [cams["north"]] * 2},
        {"cameraIds": [cams["north"], cams["south"]]},
        {"cameraIds": ["cam-none"]},
        {"weekdays": []},
        {"weekdays": [1, 1]},
        {"weekdays": [8]},
        {"endTime": "08:00"},
        {"startTime": "8:00"},
        {"endTime": "24:00"},
        {"to": str(TODAY - timedelta(days=5))},
        {"from": str(TODAY - timedelta(days=9)), "to": str(TODAY - timedelta(days=3))},
        {"to": str(TODAY + timedelta(days=365))},
        {"note": "x"},
    )
    for change in wrong:
        send(client, "POST", "camera-viewers", {**good, **change}, 422)
    first = send(client, "POST", "camera-viewers", good, 201)["id"]
    ended = send(client, "POST", f"camera-viewers/{first}/end", None, 200)
    assert ended["endedAt"] is not None
    with stage7_db.connect() as conn:
        assert audited(conn, first) == ["endedAt"]
    send(client, "POST", f"camera-viewers/{first}/end", None, 409)
    send(client, "POST", "camera-viewers/cvw-none/end", None, 404)
    second = send(client, "POST", "camera-viewers", good, 201)["id"]
    assert [row["id"] for row in read(client, "camera-viewers")] == [second, first]
    send(client, "PATCH", f"cameras/{cams['north']}", {"name": "Gate", "active": False}, 200)
    send(client, "POST", "camera-viewers", good, 422)


def test_classrooms_are_locked(client: TestClient, stage7_db: Engine, cams: dict[str, str]) -> None:
    mixed = chosen(TOM_STAFF, cams["north"], cams["north-room"])
    send(client, "POST", "camera-viewers", mixed, 409)
    for change in ({"rulesChecked": False}, {"peopleTold": False}, {"basis": "  "}, {"institutionId": "ins-nb"}):
        send(client, "POST", "camera-classroom-rules", {**RULE, **change}, 422)
    send(client, "POST", "camera-viewers", mixed, 409)
    rule = send(client, "POST", "camera-classroom-rules", RULE, 201)
    assert rule["confirmedByStaffProfileId"] == HELEN_STAFF
    send(client, "POST", "camera-classroom-rules", RULE, 409)
    school = next(
        row for row in client.get("/api/v1/camera-viewer-choices").json()["institutions"] if row["id"] == SCHOOL
    )
    assert school["rule"]["id"] == rule["id"] and school["confirmedByName"] == "Helen Carter" and school["mayChange"]
    room = send(client, "POST", "camera-viewers", mixed, 201)["id"]
    south = send(client, "POST", "camera-viewers", chosen(AMIRA_STAFF, cams["south-room"]), 201)["id"]
    gate = send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 201)["id"]
    send(client, "POST", f"camera-classroom-rules/{rule['id']}/end", None, 200)
    state = {row["id"]: row["endedAt"] is None for row in read(client, "camera-viewers")}
    assert state == {room: False, south: False, gate: True}
    with stage7_db.connect() as conn:
        assert audited(conn, room) == audited(conn, south) == audited(conn, rule["id"]) == ["endedAt"]
        kept = json.dumps([list(row) for row in conn.execute(text("SELECT changes FROM audit_events")).all()])
        assert "lawyer" not in kept
    send(client, "POST", f"camera-classroom-rules/{rule['id']}/end", None, 409)
    send(client, "POST", "camera-viewers", mixed, 409)
    # Opening again does not bring anybody back.
    send(client, "POST", "camera-classroom-rules", RULE, 201)
    assert sum(row["endedAt"] is None for row in read(client, "camera-viewers")) == 1


def test_the_right_holds_at_its_place(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, cams: dict[str, str]
) -> None:
    rule = send(client, "POST", "camera-classroom-rules", RULE, 201)["id"]
    north = send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 201)["id"]
    with stage7_db.begin() as conn:
        amira = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": AMIRA})
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('rol-m92s', :t, 'M92 south', false, '{campus}')"
            ),
            {"t": TENANT},
        )
        insert(conn, "role_permissions", tenant_id=TENANT, role_id="rol-m92s", permission_code="m92.viewers.manage")
        insert(conn, "role_assignments", id="asg-m92s", tenant_id=TENANT, user_id=amira, role_id="rol-m92s",
               scope_kind="campus", scope_target_id=SOUTH, effective_from=date(2026, 1, 1),
               granted_by=amira)  # fmt: skip
    try:
        person(client, kc, AMIRA)
        assert read(client, "camera-viewers") == []
        offered = client.get("/api/v1/camera-viewer-choices").json()
        assert [row["id"] for row in offered["campuses"]] == [SOUTH]
        # The owner works for the whole school; the person who asks is not offered.
        assert [(row["staffProfileId"], row["campusIds"]) for row in offered["people"]] == [(HELEN_STAFF, [SOUTH])]
        assert {row["id"] for row in offered["cameras"]} == {cams["south"], cams["south-room"]}
        assert [row["mayChange"] for row in offered["institutions"]] == [False]
        send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 422)
        # Nobody chooses themselves, and the lock belongs to the whole school.
        send(client, "POST", "camera-viewers", chosen(AMIRA_STAFF, cams["south"]), 422)
        send(client, "POST", f"camera-viewers/{north}/end", None, 404)
        send(client, "POST", f"camera-classroom-rules/{rule}/end", None, 404)
        send(client, "POST", "camera-classroom-rules", RULE, 422)
        # Choosing viewers opens neither the camera list nor its changes.
        assert client.get("/api/v1/cameras").status_code == 403
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'asg-m92s'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'rol-m92s'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'rol-m92s'"))
    person(client, kc, TOM)
    for path in ("camera-viewers", "camera-viewer-choices"):
        assert client.get(f"/api/v1/{path}").status_code == 403
    send(client, "POST", "camera-viewers", chosen(AMIRA_STAFF, cams["south"]), 403)


def test_everybody_at_the_school_is_told(client: TestClient, kc: FakeKeycloak, cams: dict[str, str]) -> None:
    def told(email: str) -> dict[str, list[str]]:
        person(client, kc, email)
        answer = client.get("/api/v1/camera-notice")
        assert answer.status_code == 200
        assert not any(value in answer.text for value in ("cam-", "crc-", "rom-", "Front gate"))
        return {row["name"]: row["places"] for row in answer.json()["campuses"]}

    everywhere = told("grace.bennett@family.test")
    assert len(everywhere) == 2 and all(row == ["entrance", "classroom"] for row in everywhere.values())
    assert len(told("oliver.bennett@riverside.example.edu")) == 1
    owner(client, kc)
    for name in ("north", "north-room"):
        send(client, "PATCH", f"cameras/{cams[name]}", {"name": "Off", "active": False}, 200)
    assert told(TOM) == {}


def test_the_tables_keep_the_rules(client: TestClient, stage7_db: Engine, test_db: Any, cams: dict[str, str]) -> None:
    send(client, "POST", "camera-classroom-rules", RULE, 201)
    send(client, "POST", "camera-viewers", chosen(TOM_STAFF, cams["north"]), 201)
    for change in (
        "staff_profile_id = chosen_by_staff_profile_id",
        "weekdays = '{0}'",
        "camera_ids = '{}'",
        "end_time = '07:00'",
        "end_time = '25:00'",
        '"to" = "from" + 367',
        "ended_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), stage7_db.begin() as conn:
            conn.execute(text(f"UPDATE camera_viewers SET {change}"))  # noqa: S608
    app = create_engine(test_db.app_url)
    try:
        for statement in (
            "UPDATE camera_viewers SET end_time = '23:59'",
            "UPDATE camera_classroom_rules SET basis = 'x'",
            "DELETE FROM camera_viewers",
            "DELETE FROM camera_classroom_rules",
        ):
            with pytest.raises(ProgrammingError), app.begin() as conn:
                conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                conn.execute(text(statement))
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM camera_viewers")) == 0
            assert conn.scalar(text("SELECT count(*) FROM camera_classroom_rules")) == 0
    finally:
        app.dispose()
