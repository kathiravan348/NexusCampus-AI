"""Report files: made with the receiver's rights, opened only by them, deleted after a week (NEX-688, D264, D266)."""

import asyncio
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from typing import Any, BinaryIO
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.core.storage import FakeStore
from nexus.modules.m74 import files, jobs, runs
from nexus.modules.m74.engine import Result
from nexus.modules.m74.run_schemas import ColumnOut
from nexus.settings import Settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import TENANT, audited, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import SCHEDULE, TOM, without
from tests.db.stage7.test_m74_engine import EMPTY
from tests.db.stage7.test_m74_engine import school as school
from tests.fake_keycloak import FakeKeycloak

STAFF: dict[str, Any] = {
    **EMPTY,
    "name": "Staff days",
    "datasetCode": "staff_attendance",
    "columns": ["date", "staffCount"],
}


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeStore]:
    fake = FakeStore(Settings())
    monkeypatch.setattr(jobs, "object_store", lambda _: fake)
    monkeypatch.setattr(runs, "object_store", lambda _: fake)
    yield fake


def work(urls: DbUrls, later: timedelta = timedelta()) -> int:
    async def run() -> int:
        engine = create_async_engine(urls.app_url)
        try:
            settings = Settings(environment="test", region="in", database_url=urls.app_url)  # type: ignore[arg-type]
            sessions = async_sessionmaker(engine, expire_on_commit=False)
            return await jobs.work_all(sessions, settings, datetime.now(UTC) + later)
        finally:
            await engine.dispose()

    return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


def content(engine: Engine, store: FakeStore, run_id: str) -> str:
    with engine.connect() as conn:
        key = conn.scalar(text("SELECT storage_key FROM report_runs WHERE id = :i"), {"i": run_id})
    return store.open_read(TENANT, key).read().decode("utf-8-sig")


def test_a_file_on_request(
    client: TestClient, kc: FakeKeycloak, school: Engine, store: FakeStore, test_db: DbUrls
) -> None:
    owner(client, kc)
    report = send(client, "POST", "report-definitions", STAFF, 201)["id"]
    path = f"report-definitions/{report}/exports"
    send(client, "POST", path, {"format": "doc"}, 422)
    run = send(client, "POST", path, {"format": "csv"}, 201)
    assert run["status"] == "queued" and run["fileId"] is None
    assert client.get(f"/api/v1/report-runs/{run['id']}/file").status_code == 404
    assert work(test_db) == 1 and work(test_db) == 0
    done = next(row for row in read(client, "report-runs") if row["id"] == run["id"])
    assert (done["status"], done["rowCount"], done["errorCode"]) == ("succeeded", 2, None) and done["fileId"]
    assert content(school, store, run["id"]) == "तारीख,कर्मचारी\r\n2026-12-01,1\r\n2026-12-01,1\r\n"
    link = client.get(f"/api/v1/report-runs/{run['id']}/file").json()
    assert datetime.fromisoformat(link["expiresAt"]) <= datetime.now(UTC) + timedelta(minutes=5)
    with school.connect() as conn:
        assert audited(conn, run["id"])  # made
        assert (
            conn.scalar(
                text("SELECT count(*) FROM audit_events WHERE target_type = 'reportFile' AND target_id = :i"),
                {"i": run["id"]},
            )
            == 1
        )
    with without(school, "m49.attendance.read"):
        assert client.get(f"/api/v1/report-runs/{run['id']}/file").status_code == 404
    with without(school, "m74.reports.export"):
        assert client.get(f"/api/v1/report-runs/{run['id']}/file").status_code == 403
        send(client, "POST", path, {"format": "csv"}, 403)
    person(client, kc, TOM)
    assert client.get(f"/api/v1/report-runs/{run['id']}/file").status_code in (403, 404)
    owner(client, kc)
    # A week later the file is gone from storage, and the record of the run stays.
    assert work(test_db, timedelta(days=8)) == 0  # the clock of the database decides which tenants have work
    with school.begin() as conn:
        week = text(
            "UPDATE report_runs SET created_at = created_at - interval '8 days', started_at = started_at - interval "
            "'8 days', finished_at = finished_at - interval '8 days' WHERE id = :i"
        )
        conn.execute(week, {"i": run["id"]})
    assert client.get(f"/api/v1/report-runs/{run['id']}/file").status_code == 404
    assert work(test_db) == 1 and store._objects == {}
    assert run["id"] in {row["id"] for row in read(client, "report-runs")}


def test_a_file_that_cannot_be_made_leaves_nothing(
    client: TestClient,
    kc: FakeKeycloak,
    school: Engine,
    store: FakeStore,
    test_db: DbUrls,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    owner(client, kc)
    path = f"report-definitions/{send(client, 'POST', 'report-definitions', STAFF, 201)['id']}/exports"

    def outcome(kind: str = "csv") -> tuple[str, str | None]:
        run = send(client, "POST", path, {"format": kind}, 201)
        work(test_db)
        row = next(item for item in read(client, "report-runs") if item["id"] == run["id"])
        return row["status"], row["errorCode"]

    assert outcome("xlsx") == ("succeeded", None) and outcome("pdf") == ("succeeded", None)
    kept = len(store._objects)
    monkeypatch.setitem(files.MAX_ROWS, "csv", 1)
    assert outcome() == ("failed", "too_many_rows")
    monkeypatch.setitem(files.MAX_ROWS, "csv", 100)
    queued = send(client, "POST", path, {"format": "csv"}, 201)
    with without(school, "m49.attendance.read"):
        work(test_db)  # the right went away after the request
    failed = next(item for item in read(client, "report-runs") if item["id"] == queued["id"])
    assert failed["errorCode"] == "not_open"
    put = store.put

    def broken(tenant_id: str, key: str, fileobj: BinaryIO, content_type: str) -> None:
        put(tenant_id, key, fileobj, content_type)
        raise RuntimeError("the connection broke after the upload")

    monkeypatch.setattr(store, "put", broken)
    assert outcome() == ("failed", "internal")
    assert len(store._objects) == kept  # the half-made file is deleted in the same turn
    with school.connect() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM report_runs WHERE status = 'failed' AND storage_key IS NOT NULL"))
            == 0
        )


def test_a_schedule_sends_each_person_what_they_may_see(
    client: TestClient, kc: FakeKeycloak, school: Engine, store: FakeStore, test_db: DbUrls
) -> None:
    owner(client, kc)
    report = send(client, "POST", "report-definitions", STAFF, 201)["id"]
    send(client, "POST", f"report-definitions/{report}/sharing", {"sharedRoleIds": ["role-rv-teacher"]}, 200)
    with school.connect() as conn:
        helen, tom = staff_of(conn), staff_of(conn, TOM)
    body = {**SCHEDULE, "reportId": report, "recipientStaffProfileIds": [helen, tom]}
    schedule = send(client, "POST", "report-schedules", body, 201)["id"]
    due = text("UPDATE report_schedules SET next_run_at = now() - interval '3 weeks' WHERE id = :i")
    made = text("SELECT id, requested_by_staff_profile_id AS who FROM report_runs WHERE schedule_id = :i")
    rights = ("m49.attendance.read", "m74.reports.export")
    with school.begin() as conn:
        conn.execute(due, {"i": schedule})
    work(test_db)
    with school.connect() as conn:
        rows = conn.execute(made, {"i": schedule}).all()
        # Three weeks were missed: one file, and the next time lies ahead. Tom's role may not hold files.
        assert [row.who for row in rows] == [helen]
        assert conn.scalar(text("SELECT next_run_at > now() FROM report_schedules WHERE id = :i"), {"i": schedule})
        notice = conn.execute(
            text("SELECT payload FROM domain_events_outbox WHERE event_type = 'm74.reportFile.ready'")
        ).all()
        assert len(notice) == 1 and "Staff days" not in str(notice)
    with school.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, tenant_id, permission_code) SELECT 'role-rv-teacher', :t, p "
                "FROM unnest(CAST(:p AS varchar[])) p ON CONFLICT DO NOTHING"
            ),
            {"t": TENANT, "p": list(rights)},
        )
        conn.execute(due, {"i": schedule})
    try:
        work(test_db)
        with school.connect() as conn:
            runs_now = {row.who: row.id for row in conn.execute(made, {"i": schedule}) if row.id != rows[0].id}
        assert set(runs_now) == {helen, tom}
        # The same report: everyone's days for the owner, only his own row for Tom.
        assert content(school, store, runs_now[helen]).count("2026-12-01") == 2
        assert content(school, store, runs_now[tom]).count("2026-12-01") == 1
    finally:
        with school.begin() as conn:
            conn.execute(
                text("DELETE FROM role_permissions WHERE role_id = 'role-rv-teacher' AND permission_code = ANY(:p)"),
                {"p": list(rights)},
            )
            conn.execute(text("DELETE FROM domain_events_outbox WHERE event_type = 'm74.reportFile.ready'"))


def test_formulas_and_money_in_files() -> None:
    assert [files.csv_text(value) for value in ("=1+1", "+x", "-x", "@x", "\tx", "-5", "+91", "a=b", None, 7)] == [
        "'=1+1", "'+x", "'-x", "'@x", "'\tx", "-5", "+91", "a=b", "", "7",
    ]  # fmt: skip
    columns = [ColumnOut(field="feeHead", type="string", fn=None), ColumnOut(field="currency", type="string", fn=None)]
    columns.append(ColumnOut(field="collectedMinor", type="minor_units", fn="sum"))
    rows: list[list[Any]] = [["=x<", "GBP", -1250], ["b\x01", "JPY", 1250], ["c", "KWD", 1250], ["d", "GBP", None]]
    result = Result(columns, rows, 4)

    def made(kind: files.FileFormat, language: str = "en") -> BytesIO:
        return files.write(kind, result, title="T", language=language, day=date(2026, 12, 23))

    assert made("csv").read().decode("utf-8-sig").splitlines() == [
        "Fee head,Currency,Sum of Amount collected", "'=x<,GBP,-12.50", "b\x01,JPY,1250", "c,KWD,1.250", "d,GBP,",
    ]  # fmt: skip
    with ZipFile(made("xlsx", "ta")) as book:
        sheet = book.read("xl/worksheets/sheet1.xml").decode()
    assert "=x&lt;" in sheet and "<f>" not in sheet and "\x01" not in sheet and "<v>-12.50</v>" in sheet
    assert made("pdf", "hi").read(5) == b"%PDF-"
    assert files.pdf_text("Zoë 李 க்ஷ") == "Zoë ? க்ஷ"
    assert files.language_of(None, "ta-IN") == "ta" and files.language_of("fr") == "en"
