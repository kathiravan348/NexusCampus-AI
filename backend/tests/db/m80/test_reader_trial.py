"""A trial is scoped and leaves the manual register intact."""

from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from tests.db.m80.test_reader_duties import duties as duties
from tests.db.m80.test_readers import clean as clean
from tests.db.stage7 import TENANT, insert, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m80_gateway import limiter as limiter
from tests.db.stage7.test_m80_gateway import put_up as put_up
from tests.db.stage7.test_m80_gateway import world as world

from nexus.modules.m80.reader_trial import Tap, compare


def test_comparison() -> None:
    at = datetime.now(UTC)
    day = at.date()
    tap = Tap(direction="in", scanned_at=at, received_at=at)
    assert compare("link", "A", day, ["late"], []).finding == "missed"
    assert compare("link", "A", day, ["remote"], [tap]).finding == "mismatch"
    assert compare("link", "A", day, [], [tap]).finding == "unmarked"
    assert compare("link", "A", day, ["present"], [tap, tap]).repeated


def test_week(client: TestClient, put_up: Any, stage7_db: Engine, duties: None) -> None:
    device, _ = put_up("access_reader")
    people = {p["profileId"] for p in read(client, "attendance-reader-people?pageSize=100") if p["kind"] == "learner"}
    with stage7_db.begin() as c:
        me = staff_of(c)
        profile, school, campus, zone = c.execute(
            text("""
          SELECT p.id,p.institution_id,p.campus_id,i.time_zone FROM role_profiles p
          JOIN institutions i ON i.id=p.institution_id JOIN role_profiles r ON r.id=:me
          WHERE p.id=ANY(:ids) AND p.institution_id=r.institution_id
          AND p.campus_id IS NOT NULL AND (r.campus_id IS NULL OR p.campus_id=r.campus_id) LIMIT 1
        """),
            {"me": me, "ids": list(people)},
        ).one()
        day = datetime.now(ZoneInfo(zone)).date()
        learner, group = "trial-student", "trial-group"
        c.execute(
            text("""
          INSERT INTO learners(id,tenant_id,institution_id,campus_id,person_id,role_profile_id,
          learner_number,status,admission_date,retention_state,custom_fields)
          SELECT 'trial-student',tenant_id,institution_id,campus_id,person_id,id,'trial','enrolled',
          current_date-7,'active','{}' FROM role_profiles WHERE id=:p"""),
            {"p": profile},
        )
        c.execute(
            text("""
          INSERT INTO academic_calendars(id,tenant_id,institution_id,academic_year,starts_on,ends_on,
          display_calendar,periods,holidays) VALUES ('trial-cal',:t,:i,'2039','2039-01-01','2039-12-31',
          'gregory','[]','[]')"""),
            {"t": TENANT, "i": school},
        )
        insert(
            c,
            "programs",
            id="trial-pr",
            tenant_id=TENANT,
            institution_id=school,
            code="trial",
            name="Trial",
            kind="course",
            active=True,
        )
        insert(
            c,
            "class_groups",
            id=group,
            tenant_id=TENANT,
            institution_id=school,
            campus_id=campus,
            academic_year_id="trial-cal",
            program_id="trial-pr",
            kind="group",
            code="trial",
            name="Trial",
        )
        insert(
            c,
            "enrolments",
            id="trial-en",
            tenant_id=TENANT,
            learner_id=learner,
            academic_year_id="trial-cal",
            program_id="trial-pr",
            class_group_id=group,
            status="active",
            effective_from=day,
        )
    try:
        link = send(
            client,
            "POST",
            "attendance-reader-links",
            {
                "deviceId": device,
                "profileId": profile,
                "machineCode": "test",
                "startsOn": str(day),
                "endsOn": str(day + timedelta(days=8)),
            },
            201,
        )
        path = f"reader-trial?deviceId={device}&first={day}"
        read(client, path, 404)
        send(
            client, "POST", "reader-duties", {"deviceId": device, "action": "assign", "targetId": me, "version": 0}, 200
        )
        read(client, f"reader-trial?deviceId=other&first={day}", 404)
        with without(stage7_db, "m17.attendance.read"):
            read(client, path, 403)
        at = datetime.combine(day, datetime.min.time(), tzinfo=ZoneInfo(zone)) + timedelta(minutes=1)
        with stage7_db.begin() as c:
            insert(
                c,
                "attendance_sessions",
                id="trial-test",
                tenant_id=TENANT,
                institution_id=school,
                class_group_id=group,
                date=day,
                mode="daily",
                status="submitted",
                submitted_at=at,
            )
            for n, status in enumerate(("absent", "present")):
                insert(
                    c,
                    "attendance_marks",
                    id=f"trial-mark-{n}",
                    tenant_id=TENANT,
                    learner_id=learner,
                    session_id="trial-test",
                    method="manual",
                    status=status,
                    marked_at=at,
                )
            for n in (0, 1, 7):
                instant = at + timedelta(days=7 if n == 7 else 0, seconds=n)
                insert(
                    c,
                    "attendance_reader_scans",
                    id=f"trial-{n}",
                    device_id=device,
                    tenant_id=TENANT,
                    link_id=link["id"],
                    direction="in",
                    scanned_at=instant,
                    received_at=instant + timedelta(days=1),
                    reference=f"sample-{n}",
                )
        first = read(client, path)
        assert read(client, path) == first
        (one,) = first
        assert one["day"] == str(day) and one["marks"] == ["present"]
        assert one["finding"] == "agree" and one["repeated"] and len(one["taps"]) == 2
        with stage7_db.begin() as c:
            assert c.scalar(text("SELECT count(*) FROM attendance_marks WHERE session_id='trial-test'")) == 2
    finally:
        with stage7_db.begin() as c:
            c.execute(text("ALTER TABLE attendance_marks DISABLE TRIGGER USER"))
            c.execute(text("DELETE FROM attendance_marks WHERE session_id='trial-test'"))
            c.execute(text("ALTER TABLE attendance_marks ENABLE TRIGGER USER"))
            c.execute(text("DELETE FROM attendance_sessions WHERE id='trial-test'"))

            c.execute(text("DELETE FROM enrolments WHERE id='trial-en'"))
            c.execute(text("DELETE FROM class_groups WHERE id='trial-group'"))
            c.execute(text("DELETE FROM programs WHERE id='trial-pr'"))
            c.execute(text("DELETE FROM academic_calendars WHERE id='trial-cal'"))
            c.execute(text("DELETE FROM learners WHERE id='trial-student'"))
