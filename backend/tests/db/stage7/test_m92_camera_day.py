"""One day of a camera with a pretend recorder and video server (NEX-871): added, checked, watched, used after an
incident, failing, and closed to the viewer. At the end nothing said, stored or logged tells how to reach it."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m92.probe import Report
from tests.db.stage7 import owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.db.stage7.test_m92 import ACCESS, NORTH
from tests.db.stage7.test_m92_health import Watch
from tests.db.stage7.test_m92_health import watch as watch
from tests.db.stage7.test_m92_viewers import TOM_STAFF
from tests.db.stage7.test_m92_viewers import cams as cams
from tests.db.stage7.test_m92_viewings import Video, choose, seen
from tests.db.stage7.test_m92_viewings import video as video
from tests.db.stage7.test_m92_viewings import watch as open_view
from tests.fake_keycloak import FakeKeycloak

SECRETS = (str(ACCESS["address"]), str(ACCESS["username"]), str(ACCESS["password"]), "rtsp:")
LISTS = (
    "camera-recorders", "cameras", "camera-problems", "camera-places", "camera-viewers", "camera-viewer-choices",
    "camera-notice", "camera-access", "camera-viewings", "camera-incidents",
)  # fmt: skip


def _z(at: datetime) -> str:
    return at.isoformat().replace("+00:00", "Z")


def test_a_camera_day(
    client: TestClient,
    kc: FakeKeycloak,
    stage7_db: Engine,
    cams: dict[str, str],
    watch: Watch,
    video: Video,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level("DEBUG")
    # Morning: the recorder answers, 90 seconds ahead.
    watch.says = Report("ok", clock_offset=90)
    assert watch.run() == 2
    assert {row["health"] for row in read(client, "camera-recorders")} == {"ok"}
    choice = choose(client, TOM_STAFF, cams["north"])
    # The chosen person watches the gate and nothing else.
    person(client, kc, TOM)
    mine = open_view(client, cams["north"])
    assert seen(client, mine) is None
    send(client, "POST", "camera-viewings", {"cameraId": cams["south"]}, 403)
    # A visitor is refused: the office finds the camera and the time on the recorder's clock.
    owner(client, kc)
    start = datetime.now(UTC)
    visit = {
        "campusId": NORTH, "visitorName": "Nora Nobody", "visitorPhone": None, "organisation": None, "kind": "other",
        "purpose": "No reason given", "hostStaffProfileId": None, "expectedFrom": _z(start),
        "expectedTo": _z(start + timedelta(hours=1)),
    }  # fmt: skip
    refused = send(client, "POST", "visitor-passes", visit, 201)["id"]
    send(client, "POST", f"visitor-passes/{refused}/deny", {"reason": "Not on the list"}, 200)
    incident = next(row for row in read(client, "camera-incidents") if row["id"] == refused)
    (gate,) = incident["cameras"]
    assert (gate["id"], gate["clockOffsetSeconds"]) == (cams["north"], 90)
    body = {"incidentKind": "gate_refusal", "incidentId": refused, "cameraId": cams["north"], "result": "found"}
    send(client, "POST", "camera-incident-checks", body, 201)
    # The recorder falls silent, and later answers again.
    watch.says = Report("unreachable")
    for _ in range(3):
        watch.run()
    assert (None, "offline") in watch.open()
    watch.says = Report("ok", clock_offset=0)
    watch.run()
    assert (None, "offline") not in watch.open()
    # The access ends: the picture is gone before anybody asks again, and there is no way back.
    assert set(video.shown) == {mine}
    send(client, "POST", f"camera-viewers/{choice}/end", None, 200)
    assert video.shown == {}
    log = {row["id"]: row["endReason"] for row in read(client, "camera-viewings")}
    assert log[mine] == "access_ended"
    said = [client.get(f"/api/v1/{path}").text for path in LISTS]
    person(client, kc, TOM)
    send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 403)
    said += [client.get(f"/api/v1/{path}").text for path in LISTS]
    with stage7_db.begin() as conn:
        tables = conn.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).scalars().all()
        assert {"camera_recorders", "audit_events", "domain_events_outbox"} <= set(tables)
        kept = {name: str(conn.execute(text(f'SELECT * FROM "{name}"')).all()) for name in tables}  # noqa: S608
        conn.execute(text("DELETE FROM visitor_passes WHERE id = :id"), {"id": refused})
    for secret in SECRETS:
        assert not any(secret in answer for answer in said), secret
        assert [name for name, rows in kept.items() if secret in rows] == [], secret
        assert secret not in caplog.text, secret
