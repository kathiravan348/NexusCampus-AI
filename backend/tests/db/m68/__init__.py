"""M68 database test fixtures."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, text

from tests.db.m64 import activities_db as activities_db


@pytest.fixture
def internships_db(activities_db: Engine) -> Iterator[Engine]:
    with activities_db.begin() as conn:
        subjects = conn.execute(text("SELECT id, idp_subject FROM users WHERE tenant_id = 'ten-nb'")).all()
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M68'"))
        conn.execute(
            text("""
            INSERT INTO entitlements
            SELECT (jsonb_populate_record(NULL::entitlements,
                to_jsonb(e) || jsonb_build_object('module_id', 'M68', 'enabled', true))).*
            FROM entitlements e WHERE tenant_id = 'ten-nb' AND module_id = 'M64'
            ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
        """)
        )
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            conn.execute(text("ALTER TABLE employer_reviews DISABLE TRIGGER immutable_review"))
            conn.execute(text("DELETE FROM employer_reviews"))
            conn.execute(text("ALTER TABLE employer_reviews ENABLE TRIGGER immutable_review"))
            conn.execute(text("DELETE FROM logbook_summaries"))
            conn.execute(text("DELETE FROM logbook_entries"))
            conn.execute(text("DELETE FROM internships"))
            conn.execute(text("DELETE FROM learners WHERE id = 'm60-lrn-m67-own'"))
            for user_id, subject in subjects:
                conn.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"),
                    {"subject": subject, "id": user_id},
                )
            if enabled is None:
                conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M68'"))
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-nb' AND module_id = 'M68'"),
                    {"enabled": enabled},
                )


def internship_input(db: Engine) -> dict[str, object]:
    with db.begin() as conn:
        learner = conn.scalar(text("SELECT id FROM learners WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1"))
        mentor = conn.scalar(
            text("""
            SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' AND status = 'active'
            AND effective_from <= current_date AND (effective_to IS NULL OR effective_to >= current_date)
            ORDER BY id LIMIT 1
        """)
        )
    assert learner is not None and mentor is not None
    return {
        "learnerId": learner,
        "kind": "internship",
        "hostName": "Example Host",
        "recruiterId": None,
        "role": "Analyst",
        "supervisorName": "Example Supervisor",
        "supervisorEmail": "supervisor@example.test",
        "mentorStaffProfileId": mentor,
        "startsOn": "2026-01-05",
        "endsOn": "2026-12-28",
        "requiredHours": 200,
        "credits": 2.5,
        "stipendMonthly": 10000,
        "currency": "INR",
    }
