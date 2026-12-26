"""M80 devices (D246, D277, D302): certificates without their key, door events without a search by person."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, load_pem_private_key
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.vault import key_name
from nexus.modules.m80.certificates import FIELD
from tests.db.stage7 import API, OTHER, TENANT, audited, insert, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM, node
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 12, 1, 9, tzinfo=UTC)
SENSOR = {
    "name": "Room sensor",
    "kind": "environment_sensor",
    "externalId": "SN-1",
    "edgeNodeId": None,
    "utility": None,
}


def device(engine: Engine, row_id: str, tenant: str = TENANT, kind: str = "environment_sensor", **more: object) -> str:
    with engine.begin() as conn:
        insert(conn, "iot_devices", id=row_id, tenant_id=tenant, name="Device", kind=kind, provider_key="nexus",
               external_id=row_id, status="active", installed_at=AT, created_at=AT, **more)  # fmt: skip
    return row_id


def event(engine: Engine, row_id: str, device_id: str, tenant: str = TENANT, **more: object) -> None:
    values: dict[str, object] = {"subject_kind": "learner", "subject_id": "lrn-1", "outcome": "granted", **more}
    with engine.begin() as conn:
        insert(conn, "iot_access_events", id=row_id, tenant_id=tenant, device_id=device_id, client_id=row_id,
               direction="in", credential="card", occurred_at=AT, recorded_offline=False,
               synced_at=AT, **values)  # fmt: skip


def test_the_life_of_a_device(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    made = send(client, "POST", "iot-devices", SENSOR, 201)
    path = f"iot-devices/{made['id']}"
    assert made["status"] == "pending" and made["installedAt"] is None and made["providerKey"] == "nexus"
    send(client, "POST", "iot-devices", SENSOR, 409)  # the serial number is taken
    send(client, "POST", f"{path}/certificate/withdraw", None, 409)
    send(client, "POST", f"{path}/retire", None, 409)
    first = send(client, "POST", f"{path}/certificate", None, 201)
    (row,) = read(client, "iot-devices?status=active")
    assert row["installedAt"] and send(client, "PATCH", path, {"name": " Lab sensor "}, 200)["name"] == "Lab sensor"
    second = send(client, "POST", f"{path}/certificate", None, 201)
    assert second["certificateFingerprint"] != first["certificateFingerprint"]
    old, new = read(client, f"iot-device-identities?deviceId={made['id']}")
    assert old["revokedAt"] and new["revokedAt"] is None
    ended = send(client, "POST", f"{path}/certificate/withdraw", None, 200)
    assert ended["certificateFingerprint"] == new["certificateFingerprint"] and ended["revokedAt"]
    send(client, "DELETE", path, None, 409)
    send(client, "POST", f"{path}/certificate", None, 201)
    assert send(client, "POST", f"{path}/retire", None, 200)["retiredAt"]
    for tail, method in (("/certificate", "POST"), ("/certificate/withdraw", "POST"), ("/retire", "POST")):
        send(client, method, path + tail, None, 409)
    send(client, "PATCH", path, {"name": "x"}, 409)
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"]) == ["status", "retiredAt", "certificate"]
        assert conn.scalar(text("SELECT count(*) FROM iot_device_identities WHERE private_key IS NOT NULL")) == 0


def test_a_certificate_and_its_key(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    made = send(client, "POST", "iot-devices", SENSOR, 201)
    answer = client.post(f"{API}iot-devices/{made['id']}/certificate", headers={"Idempotency-Key": "once"})
    assert "PRIVATE" not in answer.text and "privateKey" not in answer.text
    again = client.post(f"{API}iot-devices/{made['id']}/certificate", headers={"Idempotency-Key": "once"})
    assert again.json() == answer.json()  # one click makes one certificate
    with stage7_db.connect() as conn:
        pem, sealed = conn.execute(text("SELECT certificate, private_key FROM iot_device_identities")).one()
        for table in ("idempotency_keys", "audit_events", "domain_events_outbox", "iot_device_identities"):
            assert "PRIVATE KEY" not in str(conn.execute(text(f"SELECT * FROM {table}")).all())  # noqa: S608
    app: Any = client.app
    opened = asyncio.run(
        app.state.field_cipher.decrypt(key_name(TENANT, "tenant_data"), FIELD, sealed),
        loop_factory=asyncio.SelectorEventLoop,
    )
    key = load_pem_private_key(opened.encode(), None)
    certificate = x509.load_pem_x509_certificate(pem.encode())
    spki = (Encoding.DER, PublicFormat.SubjectPublicKeyInfo)
    assert certificate.public_key().public_bytes(*spki) == key.public_key().public_bytes(*spki)
    certificate.verify_directly_issued_by(certificate)
    life = certificate.not_valid_after_utc - certificate.not_valid_before_utc
    assert life == timedelta(days=365)


def test_what_a_new_device_needs(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    node(stage7_db, "edg-1")
    node(stage7_db, "edg-new", status="enrolling")
    node(stage7_db, "edg-far", tenant=OTHER)
    assert client.get(API + "iot-edge-nodes").json() == [{"id": "edg-1", "name": "Gate"}]
    reader = {**SENSOR, "kind": "access_reader", "externalId": "SN-2"}
    for wrong in ("edg-new", "edg-far", "nobody", None):
        send(client, "POST", "iot-devices", {**reader, "edgeNodeId": wrong}, 422)
    assert send(client, "POST", "iot-devices", {**reader, "edgeNodeId": "edg-1"}, 201)["edgeNodeId"] == "edg-1"
    meter = {**SENSOR, "kind": "energy_meter", "externalId": "SN-3"}
    for body in (meter, {**SENSOR, "utility": "gas"}, {**SENSOR, "edgeNodeId": "edg-1"}, {**SENSOR, "name": "x" * 101},
                 {**SENSOR, "status": "active"}):  # fmt: skip
        send(client, "POST", "iot-devices", body, 422)
    made = send(client, "POST", "iot-devices", {**meter, "utility": "gas"}, 201)
    (row,) = read(client, "iot-energy-meters")
    assert (row["deviceId"], row["unit"], row["lastReadingAt"]) == (made["id"], "m3", None)
    assert send(client, "DELETE", f"iot-devices/{made['id']}", None, 200)["id"] == made["id"]
    assert read(client, "iot-energy-meters") == []


def test_door_events_are_never_searched_by_person(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    node(stage7_db, "edg-1")
    device(stage7_db, "iod-1", kind="access_reader", edge_node_id="edg-1")
    event(stage7_db, "ev-1", "iod-1")
    event(stage7_db, "ev-2", "iod-1", outcome="denied", denied_reason="unknown_card", subject_id=None)
    device(stage7_db, "iod-far", tenant=OTHER)
    event(stage7_db, "ev-far", "iod-far", tenant=OTHER)
    owner(client, kc)
    for row in read(client, "iot-access-events?deviceId=iod-1"):
        assert row["subjectId"] is None and row["clientId"] == row["id"]
    assert {row["id"] for row in read(client, "iot-access-events?deviceId=iod-1")} == {"ev-1", "ev-2"}
    assert [row["id"] for row in read(client, "iot-access-events?outcome=denied")] == ["ev-2"]
    for query in ("subjectId=lrn-1", "subjectId=", "outcome=maybe"):
        assert read(client, f"iot-access-events?{query}", 400) == "invalid_request"
    for path in ("iot-access-events", "iot-readings", "iot-device-identities"):
        assert read(client, f"{path}?deviceId=iod-far", 404) == "not_found"
    person(client, kc, TOM)
    for path in ("iot-devices", "iot-access-events", "iot-readings", "iot-energy-suggestions", "iot-edge-nodes"):
        assert read(client, path, 403) == "forbidden"


def test_readings_and_energy_ideas(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    device(stage7_db, "iod-1")
    with stage7_db.begin() as conn:
        for number, value in enumerate((410.0, 1200.5)):
            insert(conn, "iot_readings", id=f"r-{number}", tenant_id=TENANT, device_id="iod-1", metric="co2_ppm",
                   value=value, recorded_at=AT + timedelta(hours=number), received_at=datetime.now(UTC))  # fmt: skip
        for tenant in (TENANT, OTHER):
            insert(conn, "iot_energy_suggestions", id=f"s-{tenant}", tenant_id=tenant, meter_ids=["m-1"],
                   action="schedule_change", summary="Start later", reasons=["Nobody is there"], decision="pending",
                   created_at=AT)  # fmt: skip
    owner(client, kc)
    assert [row["value"] for row in read(client, "iot-readings?metric=co2_ppm")] == [1200.5, 410.0]
    assert read(client, "iot-readings?metric=noise", 400) == "invalid_request"
    path = f"iot-energy-suggestions/s-{TENANT}/decision"
    for body in ({"decision": "pending"}, {}, {"decision": "accepted", "decidedAt": None}):
        send(client, "POST", path, body, 422)
    done = send(client, "POST", path, {"decision": "accepted"}, 200)
    with stage7_db.connect() as conn:
        assert done["decidedByStaffProfileId"] == staff_of(conn) and done["decidedAt"]
    send(client, "POST", path, {"decision": "dismissed"}, 409)
    send(client, "POST", f"iot-energy-suggestions/s-{OTHER}/decision", {"decision": "accepted"}, 404)
    assert read(client, "iot-energy-suggestions?decision=pending") == []


def test_the_database_keeps_the_rules(stage7_db: Engine) -> None:
    node(stage7_db, "edg-1")
    device(stage7_db, "iod-1", kind="access_reader", edge_node_id="edg-1")
    event(stage7_db, "ev-1", "iod-1")
    for change in ("UPDATE iot_access_events SET direction = 'out'", "DELETE FROM iot_access_events"):
        with pytest.raises(ProgrammingError, match="append-only"), stage7_db.begin() as conn:
            conn.execute(text(change))
    with pytest.raises(IntegrityError):
        device(stage7_db, "iod-2", kind="access_reader")  # no campus server
    with pytest.raises(IntegrityError):
        event(stage7_db, "ev-2", "iod-1", subject_id=None)  # granted to nobody
    with pytest.raises(IntegrityError):
        event(stage7_db, "ev-3", "iod-1", tenant=OTHER)  # another institution's device
