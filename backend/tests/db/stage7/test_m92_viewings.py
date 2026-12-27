"""M92 live view (NEX-869, D350): only a choice that stands right now, everything logged, ended at once."""

import asyncio
import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from ipaddress import IPv4Network
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m92 import viewings, watching
from tests.db.conftest import DbUrls
from tests.db.stage7 import SCHOOL, TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.db.stage7.test_m92_viewers import AMIRA, AMIRA_STAFF, RULE, TOM_STAFF, chosen
from tests.db.stage7.test_m92_viewers import cams as cams
from tests.fake_keycloak import FakeKeycloak

ALWAYS = {"weekdays": [1, 2, 3, 4, 5, 6, 7], "startTime": "00:00", "endTime": "23:59"}
OFFER = {"offer": "v=0"}


class Video:
    """A pretend video server: what it shows now, and what happens while a picture is being connected."""

    def __init__(self) -> None:
        self.ready, self.works = True, True
        self.shown: dict[str, str] = {}
        self.meanwhile: Any = None
        #: What the API takes for the time: noon in India.
        self.at = datetime.now(UTC).replace(hour=6, minute=30)

    async def paths(self) -> set[str] | None:
        return set(self.shown)

    async def view(self, viewing_id: str, source: str, offer: str) -> str | None:
        self.shown[viewing_id] = source
        if self.meanwhile:
            self.meanwhile()
        return f"answer to {offer}" if self.works else None

    async def cut(self, viewing_id: str) -> None:
        self.shown.pop(viewing_id, None)


@pytest.fixture
def video(client: TestClient, cams: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> Iterator[Video]:
    """The school has a video server, and its networks are named."""
    app: Any = client.app
    fake = Video()
    networks = {"camera_networks": [IPv4Network("192.168.10.0/24")]}
    monkeypatch.setattr(app.state, "video", fake)
    monkeypatch.setattr(app.state, "settings", app.state.settings.model_copy(update=networks))

    async def stream(http: object, protocol: str, access: Any, channel: int) -> str:
        return f"rtsp://{access.username}:{access.password}@{access.address}/{channel}"

    monkeypatch.setattr(viewings, "stream", stream)
    monkeypatch.setattr(viewings, "now", lambda: fake.at)
    yield fake


def choose(client: TestClient, staff: str, *cameras: str, **more: object) -> str:
    made = send(client, "POST", "camera-viewers", chosen(staff, *cameras, **{**ALWAYS, **more}), 201)
    return str(made["id"])


def watch(client: TestClient, camera: str) -> str:
    row = send(client, "POST", "camera-viewings", {"cameraId": camera}, 201)
    answer = send(client, "POST", f"camera-viewings/{row['id']}/connect", OFFER, 200)
    assert answer == {"answer": "answer to v=0", "problem": None}
    return str(row["id"])


def seen(client: TestClient, viewing: str) -> str | None:
    reason: str | None = send(client, "POST", f"camera-viewings/{viewing}/seen", {}, 200)["endReason"]
    return reason


def test_only_who_was_chosen(client: TestClient, kc: FakeKeycloak, cams: dict[str, str], video: Video) -> None:
    choose(client, TOM_STAFF, cams["north"])
    # Whoever chooses does not watch, and holds no view.
    send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 403)
    assert client.get("/api/v1/camera-access").json() == {"ready": True, "choices": []}
    person(client, kc, TOM)
    (choice,) = client.get("/api/v1/camera-access").json()["choices"]
    assert (choice["state"], choice["chosenByName"]) == ("now", "Helen Carter")
    assert [row["id"] for row in choice["cameras"]] == [cams["north"]]
    for camera in (cams["south"], cams["north-room"], "cam-none"):
        send(client, "POST", "camera-viewings", {"cameraId": camera}, 403)
    mine = watch(client, cams["north"])
    assert video.shown == {mine: "rtsp://viewer-7:only-for-this-test@192.168.10.20/1"}
    assert seen(client, mine) is None
    # Once for each view, and only by the person.
    send(client, "POST", f"camera-viewings/{mine}/connect", OFFER, 409)
    assert client.get("/api/v1/camera-viewings").status_code == 403
    for email in (AMIRA, "grace.bennett@family.test"):
        person(client, kc, email)
        assert client.get("/api/v1/camera-access").json()["choices"] == []
        send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 403)
        for what, body in (("connect", OFFER), ("seen", {}), ("close", {})):
            send(client, "POST", f"camera-viewings/{mine}/{what}", body, 404)
    assert set(video.shown) == {mine}


def test_the_log(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, cams: dict[str, str], video: Video) -> None:
    choice = choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)
    first = watch(client, cams["north"])
    # One view at a time: the second one ends the first.
    second = watch(client, cams["north"])
    assert set(video.shown) == {second}
    assert send(client, "POST", f"camera-viewings/{second}/close", {}, 200)["endReason"] == "closed"
    assert video.shown == {}
    video.works = False
    third = send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 201)["id"]
    failed = send(client, "POST", f"camera-viewings/{third}/connect", OFFER, 200)
    assert failed == {"answer": None, "problem": "no_picture"} and video.shown == {}
    owner(client, kc)
    rows = {row["id"]: row for row in read(client, "camera-viewings")}
    assert {key: row["endReason"] for key, row in rows.items()} == {first: "closed", second: "closed", third: "lost"}
    assert rows[first]["staffName"] == "Thomas Walsh" and rows[first]["cameraName"] == "Front gate"
    assert rows[first]["viewerId"] == choice and rows[first]["connectedAt"] and rows[third]["connectedAt"] is None
    # Nothing that is kept says how to reach the recorder.
    with stage7_db.connect() as conn:
        assert audited(conn, first) == ["cameraId", "viewerId"]
        for table in ("camera_viewings", "audit_events", "domain_events_outbox", "idempotency_keys"):
            kept = str(conn.execute(text(f"SELECT * FROM {table}")).all())  # noqa: S608
            assert not any(word in kept for word in ("192.168.10", "only-for-this-test", "rtsp:", "answer to"))
        told = text("SELECT payload FROM domain_events_outbox WHERE correlation_id = :c")
        (payload,) = conn.execute(told, {"c": f"m92-viewer-{choice}"}).scalars()
        assert payload["recipientPersonIds"] == ["per-rv-tom"] and "Front gate" not in json.dumps(payload)


def test_ended_at_once(client: TestClient, kc: FakeKeycloak, cams: dict[str, str], video: Video) -> None:
    rule = send(client, "POST", "camera-classroom-rules", RULE, 201)["id"]
    recorder = next(row["recorderId"] for row in read(client, "cameras") if row["id"] == cams["north"])
    off = {"active": False}

    def run(camera: str, *requests: tuple[str, str, dict[str, object] | None]) -> None:
        owner(client, kc)
        choice = choose(client, TOM_STAFF, camera)
        person(client, kc, TOM)
        mine = watch(client, camera)
        owner(client, kc)
        assert set(video.shown) == {mine}
        for method, path, body in requests or (("POST", f"camera-viewers/{choice}/end", None),):
            send(client, method, path, body, 200)
        # Before the page or the worker asks again.
        assert video.shown == {}
        person(client, kc, TOM)
        assert seen(client, mine) == "access_ended"
        send(client, "POST", "camera-viewings", {"cameraId": camera}, 403)

    run(cams["north"])
    run(cams["north-room"], ("POST", f"camera-classroom-rules/{rule}/end", None))
    run(cams["north"], ("PATCH", f"cameras/{cams['north']}", {"name": "Gate", **off}))
    owner(client, kc)
    send(client, "PATCH", f"cameras/{cams['north']}", {"name": "Gate", "active": True}, 200)
    run(cams["north"], ("PATCH", f"camera-recorders/{recorder}", {"name": "R", "access": None, **off}))


def test_hours_and_roles(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, cams: dict[str, str], video: Video
) -> None:
    choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)
    mine = watch(client, cams["north"])
    with stage7_db.connect() as conn:
        zone = conn.scalar(text("SELECT time_zone FROM institutions WHERE id = :i"), {"i": SCHOOL})
        last = conn.scalar(
            text("SELECT (((:d)::date + time '23:59:30') AT TIME ZONE :z)"),
            {"d": str(video.at.date()), "z": zone},
        )
    assert last is not None
    noon, video.at = video.at, last
    (choice,) = client.get("/api/v1/camera-access").json()["choices"]
    assert choice["state"] == "later"
    if last > noon:
        assert seen(client, mine) == "hours_over" and video.shown == {}
    send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 403)
    video.at = noon
    mine = watch(client, cams["north"])
    yesterday = {"d": datetime.now(UTC).date() - timedelta(days=2)}
    change = text(
        "UPDATE role_assignments SET effective_to = :d WHERE user_id = (SELECT id FROM users WHERE email = :e)"
    )
    try:
        with stage7_db.begin() as conn:
            conn.execute(change, {**yesterday, "e": TOM})
        assert seen(client, mine) == "access_ended" and video.shown == {}
        (choice,) = client.get("/api/v1/camera-access").json()["choices"]
        assert choice["state"] == "stopped"
    finally:
        with stage7_db.begin() as conn:
            conn.execute(change, {"d": None, "e": TOM})


def test_ended_while_it_connects(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, cams: dict[str, str], video: Video
) -> None:
    choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)

    def end() -> None:
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE camera_viewings SET ended_at = started_at, end_reason = 'access_ended'"))

    def end_choice() -> None:
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE camera_viewers SET ended_at = created_at"))

    for meanwhile, status in ((end, 409), (end_choice, 200)):
        row = send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 201)["id"]
        video.meanwhile = meanwhile
        answer = send(client, "POST", f"camera-viewings/{row}/connect", OFFER, status)
        assert "answer to" not in json.dumps(answer) and video.shown == {}
        video.meanwhile = None


def test_not_set_up(client: TestClient, kc: FakeKeycloak, cams: dict[str, str], video: Video) -> None:
    choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)
    app: Any = client.app
    app.state.settings.camera_networks.clear()
    row = send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 201)["id"]
    answer = send(client, "POST", f"camera-viewings/{row}/connect", OFFER, 200)
    assert answer == {"answer": None, "problem": "not_set_up"} and video.shown == {}
    video.ready = False
    assert client.get("/api/v1/camera-access").json()["ready"] is False
    send(client, "POST", "camera-viewings", {"cameraId": cams["north"]}, 503)


def test_the_worker_ends_the_rest(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls, cams: dict[str, str], video: Video,
    monkeypatch: pytest.MonkeyPatch,
) -> None:  # fmt: skip
    monkeypatch.setattr(watching, "VideoServer", lambda settings, http: video)
    app: Any = client.app

    def sweep(seconds: int = 0) -> int:
        async def work() -> int:
            engine = create_async_engine(test_db.app_url)
            sessions = async_sessionmaker(engine, expire_on_commit=False)
            try:
                at = video.at + timedelta(seconds=seconds)
                return await watching.sweep_all(sessions, app.state.settings, at)
            finally:
                await engine.dispose()

        return asyncio.run(work(), loop_factory=asyncio.SelectorEventLoop)

    def reason(viewing: str) -> str | None:
        with stage7_db.connect() as conn:
            found = text("SELECT end_reason FROM camera_viewings WHERE id = :i")
            value: str | None = conn.scalar(found, {"i": viewing})
            return value

    choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)
    mine = watch(client, cams["north"])
    video.shown["cvg_nobody"] = "rtsp://left-over"
    assert sweep(20) == 0 and set(video.shown) == {mine}
    # The page is gone.
    assert sweep(50) == 1 and video.shown == {} and reason(mine) == "lost"
    # The video server was restarted.
    mine = watch(client, cams["north"])
    video.shown.clear()
    assert sweep(2) == 0 and sweep(10) == 1 and reason(mine) == "lost"
    # A change that no route made, such as an account that was closed.
    mine = watch(client, cams["north"])
    try:
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE users SET status = 'suspended' WHERE email = :e"), {"e": TOM})
        assert sweep(5) == 1 and video.shown == {} and reason(mine) == "access_ended"
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE users SET status = 'active' WHERE email = :e"), {"e": TOM})


def test_the_log_is_final(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: Any,
                          cams: dict[str, str], video: Video) -> None:  # fmt: skip
    choose(client, TOM_STAFF, cams["north"])
    choose(client, AMIRA_STAFF, cams["south"])
    person(client, kc, TOM)
    mine = watch(client, cams["north"])
    for change in ("end_reason = 'closed'", "ended_at = started_at", "connected_at = started_at - interval '1 day'"):
        with pytest.raises(IntegrityError), stage7_db.begin() as conn:
            conn.execute(text(f"UPDATE camera_viewings SET {change}"))  # noqa: S608
    send(client, "POST", f"camera-viewings/{mine}/close", {}, 200)
    app = create_engine(test_db.app_url)
    try:
        for statement in ("UPDATE camera_viewings SET camera_id = 'x'", "DELETE FROM camera_viewings"):
            with pytest.raises(ProgrammingError), app.begin() as conn:
                conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                conn.execute(text(statement))
        with app.begin() as conn:
            conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
            again = "UPDATE camera_viewings SET ended_at = NULL, end_reason = NULL"
            assert conn.execute(text(again)).rowcount == 0
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM camera_viewings")) == 0
    finally:
        app.dispose()


def test_the_log_right_holds_at_its_place(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, cams: dict[str, str], video: Video
) -> None:
    choose(client, TOM_STAFF, cams["north"])
    person(client, kc, TOM)
    watch(client, cams["north"])
    with stage7_db.begin() as conn:
        amira = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": AMIRA})
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('rol-m92l', :t, 'M92 log', false, '{campus}')"
            ),
            {"t": TENANT},
        )
        insert(conn, "role_permissions", tenant_id=TENANT, role_id="rol-m92l", permission_code="m92.viewings.read")
        insert(conn, "role_assignments", id="asg-m92l", tenant_id=TENANT, user_id=amira, role_id="rol-m92l",
               scope_kind="campus", scope_target_id="cmp-rv-south", effective_from=datetime(2026, 1, 1).date(),
               granted_by=amira)  # fmt: skip
    try:
        person(client, kc, AMIRA)
        assert read(client, "camera-viewings") == []
        with stage7_db.begin() as conn:
            conn.execute(text("UPDATE role_assignments SET scope_target_id = 'cmp-rv-north' WHERE id = 'asg-m92l'"))
        assert len(read(client, "camera-viewings")) == 1
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'asg-m92l'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'rol-m92l'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'rol-m92l'"))
