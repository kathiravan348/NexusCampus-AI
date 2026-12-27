"""M92 from an incident to the recorder (NEX-870, D351): the right moment, the right people, never a video or a name."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import ProgrammingError

from tests.db.stage7 import TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.db.stage7.test_m92 import NORTH, RECORDER, SOUTH, camera
from tests.fake_keycloak import FakeKeycloak

HOUR = timedelta(hours=1)
#: Whole seconds: what the database gives back is compared.
SOS_AT = (datetime.now(UTC) - timedelta(days=3)).replace(microsecond=0)
RIGHTS = ("m92.cameras.read", "m60.visitor.read", "m52.transport.manage", "m85.emergency.manage")


@pytest.fixture
def ids(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> Iterator[dict[str, str]]:
    """An SOS on a bus of the north campus, a visitor refused there, and cameras in the bus and at both gates."""
    owner(client, kc)
    with stage7_db.begin() as conn:
        insert(conn, "transport_routes", id="rte-m92", tenant_id=TENANT, campus_id=NORTH, code="M92", name="River road",
               direction="to_campus", active=True)  # fmt: skip
        for vehicle in ("veh-m92", "veh-m92-b"):
            insert(conn, "vehicles", id=vehicle, tenant_id=TENANT, plate=vehicle.upper(), seats=30, kind="bus",
                   active=True)  # fmt: skip
        insert(conn, "transport_trips", id="trp-m92", tenant_id=TENANT, route_id="rte-m92", vehicle_id="veh-m92",
               date=SOS_AT.date(), status="scheduled")  # fmt: skip
        for row_id, kind in (("rep-m92-sos", "sos"), ("rep-m92-defect", "defect")):
            insert(conn, "bus_crew_reports", id=row_id, tenant_id=TENANT, trip_id="trp-m92", vehicle_id="veh-m92",
                   staff_id="rp-rv-tom-staff", client_id=uuid4(), at=SOS_AT, kind=kind, checks=0)  # fmt: skip
    north = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    south = send(client, "POST", "camera-recorders", {**RECORDER, "campusId": SOUTH}, 201)["id"]
    made = {"recorder": north}
    for name, body in (
        ("gate", camera(north)),
        ("corridor", camera(north, channel=2, placeKind="corridor")),
        ("bus", camera(north, channel=3, name="Bus door", placeKind="vehicle", placeId="veh-m92")),
        ("other-bus", camera(north, channel=4, placeKind="vehicle", placeId="veh-m92-b")),
        ("south", camera(south)),
    ):
        made[name] = send(client, "POST", "cameras", body, 201)["id"]
    start = datetime.now(UTC) - HOUR
    visit = {
        "campusId": NORTH, "visitorName": "Nora Nobody", "visitorPhone": None, "organisation": None, "kind": "other",
        "purpose": "Wants to collect a learner", "hostStaffProfileId": None, "expectedFrom": _z(start),
        "expectedTo": _z(start + 5 * HOUR),
    }  # fmt: skip
    made["pass"] = send(client, "POST", "visitor-passes", visit, 201)["id"]
    send(client, "POST", f"visitor-passes/{made['pass']}/deny", {"reason": "Not on the list"}, 200)
    try:
        yield made
    finally:
        with stage7_db.begin() as conn:
            for statement in (
                "bus_crew_reports WHERE trip_id = 'trp-m92'", "transport_trips WHERE id = 'trp-m92'",
                "vehicles WHERE id LIKE 'veh-m92%'", "transport_routes WHERE id = 'rte-m92'",
                "visitor_passes WHERE visitor_name = 'Nora Nobody'", "role_assignments WHERE id = 'asg-m92i'",
                "role_permissions WHERE role_id = 'rol-m92i'", "roles WHERE id = 'rol-m92i'",
            ):  # fmt: skip
                conn.execute(text(f"DELETE FROM {statement}"))  # noqa: S608
            conn.execute(
                text(
                    "UPDATE role_assignments SET effective_to = NULL "
                    "WHERE user_id = (SELECT id FROM users WHERE email = :e)"
                ),
                {"e": TOM},
            )


def _z(at: datetime) -> str:
    return at.isoformat().replace("+00:00", "Z")


def shown(client: TestClient) -> dict[str, dict[str, Any]]:
    return {row["kind"]: row for row in read(client, "camera-incidents")}


def looked(ids: dict[str, str], **more: object) -> dict[str, object]:
    plain = {"incidentKind": "gate_refusal", "incidentId": ids["pass"], "cameraId": ids["gate"], "result": "found"}
    return {**plain, **more}


def test_each_incident_names_its_own_cameras(client: TestClient, ids: dict[str, str]) -> None:
    rows = read(client, "camera-incidents")
    # The newest first. The defect of the bus check is no incident.
    assert [(row["kind"], row["placeName"], row["vehiclePlate"]) for row in rows][1] == (
        "bus_sos", "River road", "VEH-M92",
    )  # fmt: skip
    gate, sos = rows
    assert (sos["id"], datetime.fromisoformat(sos["at"])) == ("rep-m92-sos", SOS_AT)
    assert [row["id"] for row in sos["cameras"]] == [ids["bus"]]
    assert [row["id"] for row in gate["cameras"]] == [ids["gate"]]
    assert sos["cameras"][0] == {
        "id": ids["bus"], "name": "Bus door", "channel": 3, "active": True, "recorderName": "Main building",
        "clock": "unknown", "clockOffsetSeconds": None, "problems": [], "check": None,
    }  # fmt: skip
    # Neither the visitor nor the crew, no reason and no way to the recorder.
    answer = client.get("/api/v1/camera-incidents").text
    for secret in ("Nora", "Not on the list", "Thomas", "rp-rv-tom", "192.168", "viewer-7"):
        assert secret not in answer


def test_the_photo_does_not_move_the_moment(client: TestClient, stage7_db: Engine, ids: dict[str, str]) -> None:
    before = shown(client)["gate_refusal"]["at"]
    assert before == client.get(f"/api/v1/visitor-passes/{ids['pass']}").json()["deniedAt"]
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE visitor_passes SET updated_at = now() + interval '1 hour' WHERE id = :i"),
                     {"i": ids["pass"]})  # fmt: skip
    assert shown(client)["gate_refusal"]["at"] == before
    # A refusal from before, whose time is not known, is not listed with a wrong one.
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE visitor_passes SET denied_at = NULL WHERE id = :i"), {"i": ids["pass"]})
    assert set(shown(client)) == {"bus_sos"}
    send(client, "POST", "camera-incident-checks", looked(ids), 404)


def test_the_clock_and_what_was_wrong(client: TestClient, stage7_db: Engine, ids: dict[str, str]) -> None:
    def problem(kind: str, started: timedelta, ended: timedelta | None, camera_id: str | None = None) -> None:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM camera_problems"))
            insert(conn, "camera_problems", id="cpr-m92i", tenant_id=TENANT, institution_id="ins-rv", campus_id=NORTH,
                   recorder_id=ids["recorder"], camera_id=camera_id, kind=kind, started_at=SOS_AT + started,
                   ended_at=None if ended is None else SOS_AT + ended)  # fmt: skip

    def bus() -> tuple[str, int | None, list[str]]:
        row = shown(client)["bus_sos"]["cameras"][0]
        return row["clock"], row["clockOffsetSeconds"], row["problems"]

    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE camera_recorders SET clock_offset_seconds = 95, health = 'ok', checked_at = now()"))
    assert bus() == ("known", 95, [])
    # Wrong since before the incident, or right again before it: the last check holds.
    problem("clock", -2 * HOUR, None)
    assert bus() == ("known", 95, [])
    problem("clock", -2 * HOUR, -HOUR)
    assert bus() == ("known", 95, [])
    # Corrected, or gone wrong, after it: nobody knows how it stood.
    problem("clock", -2 * HOUR, HOUR)
    assert bus() == ("changed", 95, [])
    problem("clock", HOUR, None)
    assert bus() == ("changed", 95, [])
    problem("offline", -HOUR, HOUR)
    assert bus()[2] == ["offline"]
    problem("covered", -HOUR, None, ids["bus"])
    assert bus()[2] == ["covered"]
    problem("covered", -HOUR, None, ids["gate"])
    assert bus()[2] == []
    problem("gap", HOUR, None, ids["bus"])
    assert bus()[2] == []


def test_a_check_is_kept(client: TestClient, stage7_db: Engine, test_db: Any, ids: dict[str, str]) -> None:
    made = send(client, "POST", "camera-incident-checks", looked(ids, result="not_found"), 201)
    assert (made["campusId"], made["staffProfileId"]) == (NORTH, "rp-rv-helen-staff")
    send(client, "POST", "camera-incident-checks", looked(ids), 201)
    last = shown(client)["gate_refusal"]["cameras"][0]["check"]
    assert (last["result"], last["checkedByName"]) == ("found", "Helen Carter")
    assert shown(client)["bus_sos"]["cameras"][0]["check"] is None
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"]) == ["incidentKind", "incidentId", "cameraId", "result"]
        assert conn.scalar(text("SELECT count(*) FROM camera_incident_checks")) == 2
    # Only a camera that shows this incident, and only an incident that is one.
    for wrong in ("corridor", "south", "bus"):
        send(client, "POST", "camera-incident-checks", looked(ids, cameraId=ids[wrong]), 422)
    send(client, "POST", "camera-incident-checks", looked(ids, result="maybe"), 422)
    send(client, "POST", "camera-incident-checks", looked(ids, incidentKind="bus_sos"), 404)
    defect = {"incidentKind": "bus_sos", "incidentId": "rep-m92-defect", "cameraId": ids["bus"]}
    send(client, "POST", "camera-incident-checks", looked(ids, **defect), 404)
    app = create_engine(test_db.app_url)
    try:
        for statement in ("UPDATE camera_incident_checks SET result = 'found'", "DELETE FROM camera_incident_checks"):
            with pytest.raises(ProgrammingError), app.begin() as conn:
                conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                conn.execute(text(statement))
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM camera_incident_checks")) == 0
    finally:
        app.dispose()


def test_only_with_both_rights_at_that_campus(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, ids: dict[str, str]
) -> None:
    person(client, kc, TOM)
    # A teacher.
    assert read(client, "camera-incidents", 403) == "forbidden"
    send(client, "POST", "camera-incident-checks", looked(ids), 403)
    with stage7_db.begin() as conn:
        tom = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": TOM})
        # His own roles pause: a teacher sees visitors already.
        conn.execute(text("UPDATE role_assignments SET effective_to = effective_from WHERE user_id = :u"), {"u": tom})
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('rol-m92i', :t, 'M92 incidents', false, '{campus}')"
            ),
            {"t": TENANT},
        )
        insert(conn, "role_assignments", id="asg-m92i", tenant_id=TENANT, user_id=tom, role_id="rol-m92i",
               scope_kind="campus", scope_target_id=NORTH, effective_from=datetime(2026, 1, 1).date(),
               granted_by=tom)  # fmt: skip

    def kinds(*rights: str) -> set[str]:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'rol-m92i'"))
            for right in rights:
                insert(conn, "role_permissions", tenant_id=TENANT, role_id="rol-m92i", permission_code=right)
        return set(shown(client))

    cameras, visitors, transport, emergency = RIGHTS
    assert kinds(cameras) == set()
    send(client, "POST", "camera-incident-checks", looked(ids), 404)
    assert kinds(cameras, visitors) == {"gate_refusal"}
    # Half of what the bus inbox asks for is not enough.
    assert kinds(cameras, transport) == kinds(cameras, emergency) == set()
    assert kinds(cameras, transport, emergency) == {"bus_sos"}
    assert kinds(*RIGHTS) == {"bus_sos", "gate_refusal"}
    send(client, "POST", "camera-incident-checks", looked(ids), 201)
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE role_assignments SET scope_target_id = :s WHERE id = 'asg-m92i'"), {"s": SOUTH})
    assert shown(client) == {}
    send(client, "POST", "camera-incident-checks", looked(ids), 404)


def test_a_module_that_is_off_shows_nothing(client: TestClient, stage7_db: Engine, ids: dict[str, str]) -> None:
    def switch(*modules: str, on: bool) -> None:
        with stage7_db.begin() as conn:
            stmt = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = :t AND module_id = ANY(:m)")
            conn.execute(stmt, {"on": on, "t": TENANT, "m": list(modules)})

    try:
        switch("M60", on=False)
        assert set(shown(client)) == {"bus_sos"}
        switch("M52", on=False)
        assert shown(client) == {}
        send(client, "POST", "camera-incident-checks", looked(ids), 404)
        # A school with a gate and no buses (NEX-886).
        switch("M60", on=True)
        assert set(shown(client)) == {"gate_refusal"}
        assert shown(client)["gate_refusal"]["vehiclePlate"] is None
        send(client, "POST", "camera-incident-checks", looked(ids), 201)
    finally:
        switch("M60", "M52", on=True)
