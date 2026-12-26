"""Class checks reveal only the gap and its roster key."""

from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m17.arrival_check import classify
from tests.db.auth_fixtures import sign_in
from tests.db.m17.test_attendance import API, PRIYA, guardian, items
from tests.db.m17.test_attendance import attendance as attendance
from tests.db.m17.test_attendance import m13_vault as m13_vault
from tests.db.stage7 import insert
from tests.fake_keycloak import FakeKeycloak


def test_gaps() -> None:
    assert classify(None, True, False, True) == "arrival"
    assert classify(None, False, True, True) == "pending"
    assert classify(None, False, True, False) == "missing"
    assert classify("absent", True, True, True) == "absent"
    for status in ("excused", "remote", "on_leave", "present", "late"):
        assert not classify(status, True, False, True)
        assert not classify(status, True, True, False)
    assert not classify(None, False, False, True)


def test_session(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    sign_in(client, kc)
    path = API + "attendance-sessions/m17-s1/arrival-check"
    assert items(client.get(path)) == []
    assert client.get(path.replace("m17-s1", "elsewhere")).status_code == 404
    at = datetime(2026, 6, 1, 4, tzinfo=UTC)
    try:
        with attendance.begin() as c:
            insert(
                c,
                "attendance_marks",
                id="gap-mark",
                tenant_id="ten-ls",
                session_id="m17-s1",
                learner_id="m17-a",
                status="absent",
                method="manual",
                marked_by_staff_profile_id=PRIYA,
            )
            insert(
                c,
                "gate_log_entries",
                id="check-in",
                tenant_id="ten-ls",
                campus_id="cmp-ls-main",
                gate_id="main",
                at=at,
                direction="in",
                subject_kind="learner",
                subject_ref_id="rp-ls-rohan-learner",
                method="manual",
                client_id=uuid4(),
                recorded_by_staff_profile_id=PRIYA,
            )
        assert items(client.get(path)) == [{"learnerId": "m17-a", "reason": "absent"}]
        with attendance.begin() as c:
            insert(
                c,
                "gate_log_entries",
                id="check-out",
                tenant_id="ten-ls",
                campus_id="cmp-ls-main",
                gate_id="main",
                at=at,
                direction="out",
                subject_kind="learner",
                subject_ref_id="rp-ls-rohan-learner",
                method="manual",
                client_id=uuid4(),
                recorded_by_staff_profile_id=PRIYA,
                corrects_entry_id="check-in",
            )
        assert items(client.get(path)) == []
        with attendance.begin() as c:
            insert(
                c,
                "transport_routes",
                id="gap-route",
                tenant_id="ten-ls",
                campus_id="cmp-ls-main",
                code="GAP",
                name="Gap",
                direction="to_campus",
                active=True,
            )
            insert(c, "vehicles", id="gap-bus", tenant_id="ten-ls", plate="GAP 1", seats=5, kind="bus", active=True)
            insert(
                c,
                "transport_trips",
                id="gap-trip",
                tenant_id="ten-ls",
                route_id="gap-route",
                vehicle_id="gap-bus",
                date=at.date(),
                status="completed",
                started_at=at,
                ended_at=at,
            )
            insert(
                c,
                "boarding_scans",
                id="gap-board",
                tenant_id="ten-ls",
                trip_id="gap-trip",
                learner_id="m17-a",
                stop_id="gap-stop",
                event="boarded",
                at=at,
                method="manual",
                client_id=uuid4(),
                recorded_by_staff_profile_id=PRIYA,
            )
        assert items(client.get(path)) == [{"learnerId": "m17-a", "reason": "arrival"}]
        with attendance.begin() as c:
            insert(
                c,
                "attendance_marks",
                id="gap-correction",
                tenant_id="ten-ls",
                session_id="m17-s1",
                learner_id="m17-a",
                status="excused",
                method="manual",
                marked_by_staff_profile_id=PRIYA,
            )
        assert items(client.get(path)) == []
        guardian(client, kc, attendance)
        assert client.get(path).status_code == 403
    finally:
        with attendance.begin() as c:
            c.execute(text("ALTER TABLE boarding_scans DISABLE TRIGGER USER"))
            c.execute(text("DELETE FROM boarding_scans WHERE id='gap-board'"))
            c.execute(text("ALTER TABLE boarding_scans ENABLE TRIGGER USER"))
            c.execute(text("DELETE FROM transport_trips WHERE id='gap-trip'"))
            c.execute(text("DELETE FROM vehicles WHERE id='gap-bus'"))
            c.execute(text("DELETE FROM transport_routes WHERE id='gap-route'"))
            c.execute(text("ALTER TABLE gate_log_entries DISABLE TRIGGER USER"))
            c.execute(text("DELETE FROM gate_log_entries WHERE id IN ('check-in','check-out')"))
            c.execute(text("ALTER TABLE gate_log_entries ENABLE TRIGGER USER"))
