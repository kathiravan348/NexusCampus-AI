"""M70 database fixtures."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, text

from tests.db.m64 import activities_db as activities_db

TABLES = ("appeal_drafts", "donor_segments", "donations", "campaigns", "endowment_funds", "alumni_events", "alumni")


@pytest.fixture
def alumni_db(activities_db: Engine) -> Iterator[Engine]:
    with activities_db.begin() as conn:
        subjects = conn.execute(text("SELECT id, idp_subject FROM users WHERE tenant_id = 'ten-nb'")).all()
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M70'"))
        conn.execute(
            text("""
            INSERT INTO entitlements
            SELECT (jsonb_populate_record(NULL::entitlements,
                to_jsonb(e) || jsonb_build_object('module_id', 'M70', 'enabled', true))).*
            FROM entitlements e WHERE tenant_id = 'ten-nb' AND module_id = 'M64'
            ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
        """)
        )
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            conn.execute(text("ALTER TABLE donations DISABLE TRIGGER donation_immutable"))
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("ALTER TABLE donations ENABLE TRIGGER donation_immutable"))
            for user_id, subject in subjects:
                conn.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"),
                    {"subject": subject, "id": user_id},
                )
            if enabled is None:
                conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M70'"))
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-nb' AND module_id = 'M70'"),
                    {"enabled": enabled},
                )


def alumnus_input(learner: str | None = None) -> dict[str, object]:
    return {
        "personId": None,
        "learnerId": learner,
        "name": "Sample Alumni",
        "graduationYear": 2025,
        "programmeId": None,
        "email": "sample@example.com",
        "phone": "+12025550123",
        "city": None,
        "country": "IN",
        "employer": None,
    }


def event_input() -> dict[str, object]:
    return {
        "title": "Reunion",
        "mode": "in_person",
        "startsAt": "2026-01-01T10:00:00Z",
        "endsAt": "2026-01-01T12:00:00Z",
        "venue": "Hall",
        "capacity": 50,
    }


def fund_input() -> dict[str, object]:
    return {"name": "Library fund", "purpose": "Books", "restricted": True, "currency": "INR", "corpus": 0}


def campaign_input(fund: str | None = None) -> dict[str, object]:
    return {
        "title": "Library campaign",
        "fundId": fund,
        "goal": 1000,
        "currency": "INR",
        "startsOn": "2026-01-01",
        "endsOn": "2026-12-31",
    }


def gift_input(campaign: str | None = None, fund: str | None = None) -> dict[str, object]:
    return {
        "alumnusId": None,
        "donorName": "Private donor",
        "campaignId": campaign,
        "fundId": fund,
        "amount": 1234567,
        "currency": "INR",
        "method": "cash",
        "anonymous": False,
        "receiptNumber": None,
        "receivedAt": "2025-01-01T00:00:00Z",
    }
