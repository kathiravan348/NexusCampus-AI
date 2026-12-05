"""M41 lists, tenant isolation and migrated schema."""

import asyncio
import json
from datetime import timedelta
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, Table, UniqueConstraint, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from nexus.modules.m41.models import (
    CatalogueCourse,
    ClassSession,
    LevelExam,
    PackPurchase,
    PracticeFeedback,
    SessionBooking,
    SessionPack,
)
from tests.db.m41 import LEARNER, NOW, OTHER_LEARNER, SESSION, Site, add_session, booking
from tests.db.m41 import site as site


def test_catalogue_requires_authentication(client: TestClient) -> None:
    assert client.get("/api/v1/catalogue-courses").status_code == 401


def test_reads_paging_filters_and_frozen_shapes(site: Site) -> None:
    cipher: FieldCipher = cast(FastAPI, site.client.app).state.field_cipher
    key = key_name("ten-hm", "tenant_data")
    note = "Private practice notes"
    focus = ["Timing", 'Repeat "slowly"']
    sealed_note = asyncio.run(cipher.encrypt(key, "practice_feedback.feedback", note))
    sealed_focus = asyncio.run(cipher.encrypt(key, "practice_feedback.focus_points", json.dumps(focus)))
    with site.owner.begin() as db:
        add_session(db, "m41-session-b", starts_at=NOW + timedelta(days=2))
        db.execute(
            text("""
                INSERT INTO level_exams (id, tenant_id, course_id, learner_id, level, exam_date, result, credential_id)
                VALUES ('m41-exam', 'ten-hm', 'm41-course-a', 'm41-learner-a', 2, DATE '2026-12-04', 'pass',
                        'f8fe836b-5ad2-4eca-bb83-b6be794655d4')
            """)
        )
        db.execute(
            text("""
                INSERT INTO media_items (id, tenant_id, institution_id, kind, file_name, content_type, size_bytes,
                                         sha256, captured_at, uploaded_by_profile_id, tagged_learner_ids,
                                         visibility, outcome_ids, ai_suggested_outcome_ids, status, created_at)
                SELECT 'm41-media', tenant_id, institution_id, 'audio', 'practice.ogg', 'audio/ogg', 10,
                       repeat('a', 64), now(), id, ARRAY[]::varchar[], 'staff_only',
                       ARRAY[]::varchar[], ARRAY[]::varchar[], 'active', now()
                FROM role_profiles WHERE tenant_id = 'ten-hm' AND kind = 'staff' ORDER BY id LIMIT 1
            """)
        )
        db.execute(
            text("""
                INSERT INTO practice_feedback (id, tenant_id, learner_id, course_id, media_item_id,
                                               ai_generated, tier, feedback, focus_points, status)
                VALUES ('m41-feedback', 'ten-hm', 'm41-learner-a', 'm41-course-a', 'm41-media',
                        true, 'fast', :feedback, :focus, 'draft')
            """),
            {"feedback": sealed_note, "focus": sealed_focus},
        )
        stored = db.execute(
            text("SELECT feedback, focus_points FROM practice_feedback WHERE id = 'm41-feedback'")
        ).one()
        assert tuple(stored) == (sealed_note, sealed_focus) and all(value.startswith("v1:") for value in stored)
    saved = site.purchase().json()
    booked = site.post("session-bookings", booking(saved["id"]), "read-booking")
    assert booked.status_code == 201, booked.text

    first = site.client.get("/api/v1/catalogue-courses", params={"pageSize": 1})
    second = site.client.get("/api/v1/catalogue-courses", params={"pageSize": 1, "page": 2})
    assert first.json()["total"] == 2
    assert first.json()["items"][0]["id"] == "m41-course-a"
    assert second.json()["items"][0]["id"] == "m41-course-b"
    assert site.client.get("/api/v1/session-packs").json()["total"] == 6
    assert (
        site.client.get("/api/v1/pack-purchases", params={"learnerId": LEARNER}).json()["items"][0]["sessionsUsed"] == 1
    )
    assert site.client.get("/api/v1/pack-purchases", params={"learnerId": OTHER_LEARNER}).json()["items"] == []
    sessions = site.client.get("/api/v1/class-sessions", params={"from": "2026-12-05", "to": "2026-12-05"}).json()
    assert [row["id"] for row in sessions["items"]] == [SESSION]
    exact = site.client.get(
        "/api/v1/class-sessions", params={"from": "2026-12-05T17:00:00Z", "to": "2026-12-05T17:00:00Z"}
    )
    assert exact.json()["items"] == sessions["items"]
    assert site.client.get("/api/v1/session-bookings", params={"sessionId": SESSION}).json()["items"] == [booked.json()]
    exam = site.client.get("/api/v1/level-exams", params={"learnerId": LEARNER}).json()["items"][0]
    assert exam["credentialId"] == "f8fe836b-5ad2-4eca-bb83-b6be794655d4"
    feedback = site.client.get("/api/v1/practice-feedback", params={"learnerId": LEARNER}).json()["items"][0]
    assert (feedback["feedback"], feedback["focusPoints"], feedback["sharedAt"], feedback["aiGenerated"]) == (
        note,
        focus,
        None,
        True,
    )


@pytest.mark.parametrize(
    ("path", "status"),
    [
        ("catalogue-courses?pageSize=0", 400),
        ("class-sessions?from=2026-02-30", 400),
        ("class-sessions?to=2026-12-04T01:00:00%2B00:00", 400),
        ("class-sessions?from=2026-12-05&to=2026-12-04", 400),
        ("pack-purchases?learnerId=unknown", 404),
        ("level-exams?learnerId=unknown", 404),
        ("practice-feedback?learnerId=unknown", 404),
        ("session-bookings?sessionId=unknown", 404),
    ],
)
def test_bad_filters(site: Site, path: str, status: int) -> None:
    assert site.client.get(f"/api/v1/{path}").status_code == status


def test_schema_checks_and_forced_rls(site: Site) -> None:
    tables = (CatalogueCourse, ClassSession, LevelExam, PackPurchase, PracticeFeedback, SessionBooking, SessionPack)
    with site.owner.connect() as db:
        schema = inspect(db)
        for model in tables:
            table = cast(Table, model.__table__)
            db_columns = {
                c["name"]: (c["nullable"], c["type"].compile(dialect=db.dialect))
                for c in schema.get_columns(model.__tablename__)
            }
            assert db_columns == {c.name: (c.nullable, c.type.compile(dialect=db.dialect)) for c in table.columns}
            assert {c["name"] for c in schema.get_check_constraints(table.name)} == {
                c.name for c in table.constraints if isinstance(c, CheckConstraint)
            }
            assert {(c["name"], tuple(c["column_names"])) for c in schema.get_unique_constraints(table.name)} == {
                (c.name, tuple(c.columns.keys())) for c in table.constraints if isinstance(c, UniqueConstraint)
            }
            assert {
                (tuple(fk["constrained_columns"]), fk["referred_table"], tuple(fk["referred_columns"]))
                for fk in schema.get_foreign_keys(table.name)
            } == {
                (tuple(fk.columns.keys()), fk.referred_table.name, tuple(e.column.name for e in fk.elements))
                for fk in table.foreign_key_constraints
            }
            flags = db.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = CAST(:table AS regclass)"),
                {"table": model.__tablename__},
            ).one()
            assert tuple(flags) == (True, True)
    with site.app_db.begin() as db:
        assert db.execute(text("SELECT count(*) FROM catalogue_courses")).scalar_one() == 0
        db.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', true)"))
        assert db.execute(text("SELECT id FROM catalogue_courses")).scalars().all() == ["m41-course-foreign"]
        assert db.execute(text("SELECT public.m41_lock_class_session(:id)"), {"id": SESSION}).scalar_one() is False
        assert not db.execute(text("SELECT has_any_column_privilege('class_sessions', 'UPDATE')")).scalar_one()
    with pytest.raises(IntegrityError, match="ck_class_sessions_times_valid"), site.owner.begin() as db:
        db.execute(text("UPDATE class_sessions SET ends_at = starts_at WHERE id = 'm41-session-a'"))
