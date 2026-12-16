"""Fictional data for the M87 database tests."""

from datetime import UTC, date, datetime
from typing import cast
from uuid import uuid4

from sqlalchemy import Connection, Table, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from nexus.modules.m87.models import AidApplication, AidMeansTest, AidProgramme, AidSponsor

SPONSORS = cast(Table, AidSponsor.__table__)
PROGRAMMES = cast(Table, AidProgramme.__table__)
APPLICATIONS = cast(Table, AidApplication.__table__)
MEANS_TESTS = cast(Table, AidMeansTest.__table__)
TABLES = (SPONSORS, PROGRAMMES, APPLICATIONS, MEANS_TESTS)
STATEMENT = "Confidential fictional application statement"
INCOME = 32170425
NOW = datetime(2026, 12, 12, 6, tzinfo=UTC)


async def seal(cipher: FieldCipher, tenant_id: str) -> tuple[str, str]:
    key = key_name(tenant_id, "tenant_data")
    return (
        await cipher.encrypt(key, "aid_applications.statement", STATEMENT),
        await cipher.encrypt(key, "aid_means_tests.annual_household_income", str(INCOME)),
    )


def seed(conn: Connection, suffix: str, sealed: tuple[str, str]) -> None:
    tenant_id = f"ten-{suffix}"
    prefix = f"m87-{suffix}-"
    learner_names, staff = {
        "rv": (["oliver", "mia", "ella"], "rp-rv-helen-staff"),
        "nb": (["jordan"], "rp-nb-robert-staff"),
    }[suffix]
    conn.execute(
        SPONSORS.insert().values(
            id=prefix + "sponsor", tenant_id=tenant_id, name="Aid sponsor", kind="donor", active=True
        )
    )
    conn.execute(
        PROGRAMMES.insert().values(
            id=prefix + "programme",
            tenant_id=tenant_id,
            code="AID-2026",
            name="Study assistance",
            sponsor_id=prefix + "sponsor",
            kind="need_based",
            currency="INR",
            max_award_amount=1000000,
            budget_amount=5000000,
            opens_on=date(2026, 1, 1),
            closes_on=date(2026, 12, 31),
            means_tested=True,
            renewal={"minGpa": 3.25, "minAttendancePercent": 85},
            active=True,
        )
    )
    for index, name in enumerate(learner_names, 1):
        learner_id = prefix + name
        conn.execute(
            text("""
                INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                    learner_number, admission_date, status, retention_state)
                SELECT :learner_id, tenant_id, institution_id, person_id, id,
                    :learner_id, '2026-01-01', 'enrolled', 'active'
                FROM role_profiles WHERE tenant_id = :tenant_id AND id = :profile_id
                """),
            {"learner_id": learner_id, "tenant_id": tenant_id, "profile_id": f"rp-{suffix}-{name}-learner"},
        )
        conn.execute(
            APPLICATIONS.insert().values(
                id=prefix + f"application-{index}",
                tenant_id=tenant_id,
                learner_id=learner_id,
                programme_id=prefix + "programme",
                academic_year_id=f"cal-{suffix}-2026",
                client_id=uuid4(),
                status="submitted",
                statement=sealed[0],
                document_file_ids=["fixture-opaque-document"],
                submitted_at=NOW,
                created_at=NOW,
                updated_at=NOW,
            )
        )
    conn.execute(
        MEANS_TESTS.insert().values(
            id=prefix + "means",
            tenant_id=tenant_id,
            application_id=prefix + "application-1",
            currency="INR",
            household_size=3,
            dependants=2,
            annual_household_income=sealed[1],
            income_band="low",
            evidence_file_ids=["fixture-opaque-evidence"],
            assessed_by_staff_profile_id=staff,
            assessed_at=NOW,
            created_at=NOW,
            updated_at=NOW,
        )
    )
