"""M92 recorders and cameras (NEX-866, D346, D347): sealed sign-in, refused places, rights by place."""

import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.vault import key_name
from nexus.modules.m92.router import FIELD
from tests.db.stage7 import TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 12, 1, 9, tzinfo=UTC)
NORTH, SOUTH = "cmp-rv-north", "cmp-rv-south"
ACCESS = {"address": "192.168.10.20", "port": 554, "username": "viewer-7", "password": "only-for-this-test"}
RECORDER = {"campusId": NORTH, "name": " Main building ", "protocol": "onvif", "access": ACCESS}


def camera(recorder: str, **more: object) -> dict[str, object]:
    plain = {"recorderId": recorder, "channel": 1, "name": "Front gate", "placeKind": "entrance", "placeId": None}
    return {**plain, "noPrivateView": True, **more}


def test_a_recorder_and_its_sign_in(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    for address in ("8.8.8.8", "127.0.0.1", "169.254.169.254", "0.0.0.0", "nvr.local", "192.168.1", "::1", ""):  # noqa: S104
        send(client, "POST", "camera-recorders", {**RECORDER, "access": {**ACCESS, "address": address}}, 422)
    send(client, "POST", "camera-recorders", {**RECORDER, "campusId": "cmp-nb-main"}, 422)
    made = send(client, "POST", "camera-recorders", RECORDER, 201)
    assert made["name"] == "Main building" and made["accessSaved"] is True and made["institutionId"] == "ins-rv"
    path = f"camera-recorders/{made['id']}"
    with stage7_db.connect() as conn:
        sealed = conn.scalar(text("SELECT access FROM camera_recorders"))
        assert audited(conn, made["id"]) == ["campusId", "name", "protocol", "access"]
    app: Any = client.app
    opened = asyncio.run(
        app.state.field_cipher.decrypt(key_name(TENANT, "tenant_data"), FIELD, sealed),
        loop_factory=asyncio.SelectorEventLoop,
    )
    assert json.loads(opened) == ACCESS
    # Without a new sign-in the saved one stays.
    assert send(client, "PATCH", path, {"name": "Block A", "active": True, "access": None}, 200)["name"] == "Block A"
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"]) == ["name"]
        assert conn.scalar(text("SELECT access FROM camera_recorders")) == sealed
    send(client, "PATCH", path, {"name": "Block A", "active": True, "access": {**ACCESS, "port": 8000}}, 200)
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"]) == ["access"]
        assert conn.scalar(text("SELECT access FROM camera_recorders")) != sealed
        for table in ("idempotency_keys", "audit_events", "domain_events_outbox", "camera_recorders"):
            kept = str(conn.execute(text(f"SELECT * FROM {table}")).all())  # noqa: S608
            assert not any(value in kept for value in ("192.168.10.20", "viewer-7", "only-for-this-test")), table
    answers = json.dumps([made, *read(client, "camera-recorders")])
    assert not any(value in answers for value in ("192.168", "viewer-7", "only-for"))


def test_where_a_camera_may_be(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    recorder = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    for kind in ("toilet", "changing_area", "sick_room", "counselling_room"):
        send(client, "POST", "cameras", camera(recorder, placeKind=kind), 422)
    for wrong in ({"noPrivateView": False}, {"placeKind": "classroom"}, {"placeId": "rom-rv-n1"}, {"channel": 0}):
        send(client, "POST", "cameras", camera(recorder, **wrong), 422)
    with stage7_db.begin() as conn:
        for row_id, place, kind, active in (
            ("rom-t-class", NORTH, "classroom", True),
            ("rom-t-shared", None, "hall", True),
            ("rom-t-south", SOUTH, "classroom", True),
            ("rom-t-other", NORTH, "other", True),
            ("rom-t-closed", NORTH, "classroom", False),
        ):
            insert(conn, "rooms", id=row_id, tenant_id=TENANT, institution_id="ins-rv", campus_id=place, code=row_id,
                   name=row_id, kind=kind, active=active, created_at=AT, updated_at=AT)  # fmt: skip
        for row_id, plate, active in (("veh-t-bus", "T 1", True), ("veh-t-old", "T 2", False)):
            insert(conn, "vehicles", id=row_id, tenant_id=TENANT, plate=plate, seats=30, kind="bus", active=active)
    try:
        for room in ("rom-t-south", "rom-t-other", "rom-t-closed", "veh-t-bus", "rom-none"):
            send(client, "POST", "cameras", camera(recorder, placeKind="classroom", placeId=room), 422)
        for bus in ("veh-t-old", "rom-t-class"):
            send(client, "POST", "cameras", camera(recorder, placeKind="vehicle", placeId=bus), 422)
        options = client.get("/api/v1/camera-places").json()
        usable = {row["id"]: row["usable"] for row in options["rooms"] + options["vehicles"]}
        assert usable == {
            "rom-t-class": True, "rom-t-shared": True, "rom-t-south": True, "rom-t-other": False,
            "rom-t-closed": False, "veh-t-bus": True, "veh-t-old": False,
        }  # fmt: skip
        send(client, "POST", "cameras", camera(recorder, channel=2, placeKind="classroom", placeId="rom-t-shared"), 201)
        send(client, "POST", "cameras", camera(recorder, channel=3, placeKind="vehicle", placeId="veh-t-bus"), 201)
        made = send(client, "POST", "cameras", camera(recorder, placeKind="classroom", placeId="rom-t-class"), 201)
        assert (made["campusId"], made["placeId"], made["active"]) == (NORTH, "rom-t-class", True)
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM rooms WHERE id LIKE 'rom-t-%'"))
            conn.execute(text("DELETE FROM vehicles WHERE id LIKE 'veh-t-%'"))
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"])[-1] == "noPrivateView"
    send(client, "PATCH", f"cameras/{made['id']}", {"name": "x", "active": True, "placeId": "rom-t-shared"}, 422)


def test_one_active_camera_per_channel(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    recorder = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    first = send(client, "POST", "cameras", camera(recorder), 201)["id"]
    send(client, "POST", "cameras", camera(recorder, name="Side gate"), 409)
    send(client, "PATCH", f"cameras/{first}", {"name": "Front gate", "active": False}, 200)
    second = send(client, "POST", "cameras", camera(recorder, name="Side gate"), 201)["id"]
    send(client, "PATCH", f"cameras/{first}", {"name": "Front gate", "active": True}, 409)
    send(client, "PATCH", f"camera-recorders/{recorder}", {"name": "Old", "active": False, "access": None}, 200)
    send(client, "POST", "cameras", camera(recorder, channel=2), 409)
    assert [row["id"] for row in read(client, "cameras")] == sorted((first, second))


def test_two_people_take_the_same_channel(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    recorder = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    with ThreadPoolExecutor(1) as pool, stage7_db.connect() as conn:
        # The first person has taken channel 1 and is not finished yet.
        conn.execute(text("SELECT 1 FROM camera_recorders WHERE id = :r FOR UPDATE"), {"r": recorder})
        insert(
            conn,
            "cameras",
            id="cam-t-first",
            tenant_id=TENANT,
            institution_id="ins-rv",
            campus_id=NORTH,
            recorder_id=recorder,
            channel=1,
            name="First",
            place_kind="entrance",
            active=True,
            created_at=AT,
        )
        second = pool.submit(send, client, "POST", "cameras", camera(recorder), 409)
        with pytest.raises(TimeoutError):
            second.result(timeout=1.5)
        conn.commit()
        second.result(timeout=20)
    assert [row["id"] for row in read(client, "cameras")] == ["cam-t-first"]


def test_rights_hold_at_their_places(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    north = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    south = send(client, "POST", "camera-recorders", {**RECORDER, "campusId": SOUTH}, 201)["id"]
    there = send(client, "POST", "cameras", camera(south), 201)["id"]
    role = send(
        client,
        "POST",
        "roles",
        {"name": "North cameras", "permissions": ["m92.cameras.manage"], "allowedScopeKinds": ["campus"]},
        201,
    )["id"]
    with stage7_db.begin() as conn:
        tom = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": TOM})
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, granted_by) VALUES ('asg-m92', :t, :u, :r, 'campus', :c, '2026-01-01', :u)"
            ),
            {"t": TENANT, "u": tom, "r": role, "c": NORTH},
        )
    try:
        person(client, kc, TOM)
        assert [row["id"] for row in read(client, "camera-recorders")] == [north] and read(client, "cameras") == []
        assert [row["id"] for row in client.get("/api/v1/camera-places").json()["campuses"]] == [NORTH]
        send(client, "POST", "camera-recorders", {**RECORDER, "campusId": SOUTH}, 422)
        send(client, "POST", "cameras", camera(south, channel=2), 422)
        send(client, "PATCH", f"cameras/{there}", {"name": "x", "active": False}, 404)
        send(client, "PATCH", f"camera-recorders/{south}", {"name": "x", "active": False, "access": None}, 404)
        send(client, "POST", "cameras", camera(north), 201)
        with stage7_db.begin() as conn:
            conn.execute(
                text("UPDATE role_permissions SET permission_code = 'm92.cameras.read' WHERE role_id = :r"), {"r": role}
            )
        assert len(read(client, "cameras")) == 1
        send(client, "POST", "cameras", camera(north, channel=2), 403)
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'asg-m92'"))
        for path in ("camera-recorders", "cameras", "camera-places"):
            assert client.get(f"/api/v1/{path}").status_code == 403
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'asg-m92'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = :r"), {"r": role})
            conn.execute(text("DELETE FROM roles WHERE id = :r"), {"r": role})


def test_the_tables_keep_the_rules(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: Any) -> None:
    owner(client, kc)
    recorder = send(client, "POST", "camera-recorders", RECORDER, 201)["id"]
    send(client, "POST", "cameras", camera(recorder), 201)
    for change in ("place_kind = 'toilet'", "place_kind = 'classroom'", "channel = 513"):
        with pytest.raises(IntegrityError), stage7_db.begin() as conn:
            conn.execute(text(f"UPDATE cameras SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), stage7_db.begin() as conn:
        conn.execute(text("UPDATE camera_recorders SET access = '192.168.10.20'"))
    app = create_engine(test_db.app_url)
    try:
        for statement in (
            "UPDATE cameras SET place_kind = 'hall'",
            "DELETE FROM cameras",
            "DELETE FROM camera_recorders",
        ):
            with pytest.raises(ProgrammingError), app.begin() as conn:
                conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                conn.execute(text(statement))
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM cameras")) == 0
    finally:
        app.dispose()
