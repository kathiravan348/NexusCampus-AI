"""M69 test fixtures."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, text

from tests.db.m64 import activities_db as activities_db

TABLES = (
    "mobility_checklists",
    "credit_transfers",
    "exchange_enrolments",
    "exchange_agreements",
    "visa_records",
    "international_profiles",
    "international_files",
)


@pytest.fixture
def international_db(activities_db: Engine) -> Iterator[Engine]:
    with activities_db.begin() as conn:
        subjects = conn.execute(text("SELECT id, idp_subject FROM users WHERE tenant_id = 'ten-nb'")).all()
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M69'"))
        conn.execute(
            text("""
            INSERT INTO entitlements
            SELECT (jsonb_populate_record(NULL::entitlements,
                to_jsonb(e) || jsonb_build_object('module_id', 'M69', 'enabled', true))).*
            FROM entitlements e WHERE tenant_id = 'ten-nb' AND module_id = 'M64'
            ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
        """)
        )
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for user_id, subject in subjects:
                conn.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"),
                    {"subject": subject, "id": user_id},
                )
            if enabled is None:
                conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M69'"))
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-nb' AND module_id = 'M69'"),
                    {"enabled": enabled},
                )


def profile_input(learner: str) -> dict[str, object]:
    return {
        "learnerId": learner,
        "nationality": "IN",
        "secondNationality": None,
        "passportLast4": "A123",
        "passportExpiresOn": "2090-01-01",
        "sponsor": "self",
        "arrivalOn": None,
    }


def visa_input(learner: str) -> dict[str, object]:
    return {
        "learnerId": learner,
        "country": "IN",
        "kind": "student",
        "referenceLast4": None,
        "status": "planned",
        "issuedOn": None,
        "expiresOn": None,
        "conditions": "Private note",
    }


def agreement_input() -> dict[str, object]:
    return {
        "partnerName": "Example College",
        "partnerCountry": "IN",
        "direction": "inbound",
        "startsOn": "2026-01-01",
        "endsOn": "2090-01-01",
        "seatsPerYear": 12,
        "creditSystem": "ects",
    }
