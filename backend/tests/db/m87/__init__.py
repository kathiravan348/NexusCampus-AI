"""Fictional data for the M87 database tests."""

import json
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import cast
from uuid import uuid4

from sqlalchemy import Connection, Table, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from nexus.modules.m18.models import FeeInvoice
from nexus.modules.m87.models import (
    AidApplication,
    AidAward,
    AidDisbursement,
    AidEligibilityMatch,
    AidMeansTest,
    AidProgramme,
    AidRenewalCheck,
    AidSponsor,
    AidSponsorReport,
)

SPONSORS = cast(Table, AidSponsor.__table__)
PROGRAMMES = cast(Table, AidProgramme.__table__)
APPLICATIONS = cast(Table, AidApplication.__table__)
MEANS_TESTS = cast(Table, AidMeansTest.__table__)
AWARDS = cast(Table, AidAward.__table__)
RENEWALS = cast(Table, AidRenewalCheck.__table__)
DISBURSEMENTS = cast(Table, AidDisbursement.__table__)
REPORTS = cast(Table, AidSponsorReport.__table__)
MATCHES = cast(Table, AidEligibilityMatch.__table__)
INVOICES = cast(Table, FeeInvoice.__table__)
TABLES = (SPONSORS, PROGRAMMES, APPLICATIONS, MEANS_TESTS)
AWARD_TABLES = (AWARDS, RENEWALS, DISBURSEMENTS, REPORTS, MATCHES)
STATEMENT = "Confidential fictional application statement"
INCOME = 32170425
REASONS = ["First fictional eligibility match reason", "Second fictional eligibility match reason"]
RENEWAL_NOTE = "Meets renewal criteria"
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


async def seal_reasons(cipher: FieldCipher, tenant_id: str, reasons: list[str] = REASONS) -> str:
    return await cipher.encrypt(
        key_name(tenant_id, "tenant_data"), "aid_eligibility_matches.reasons", json.dumps(reasons)
    )


async def seal_renewal_note(cipher: FieldCipher, tenant_id: str) -> str:
    return await cipher.encrypt(key_name(tenant_id, "tenant_data"), "aid_renewal_checks.note", RENEWAL_NOTE)


def seed_awards(conn: Connection, suffix: str, sealed_reasons: str, sealed_note: str | None = None) -> None:
    tenant_id = f"ten-{suffix}"
    prefix = f"m87-{suffix}-"
    learner_name, staff = {"rv": ("oliver", "rp-rv-helen-staff"), "nb": ("jordan", "rp-nb-robert-staff")}[suffix]
    learner_id = prefix + learner_name
    conn.execute(
        INVOICES.insert().values(
            id=prefix + "invoice",
            tenant_id=tenant_id,
            learner_id=learner_id,
            invoice_number=f"INV-M87-{suffix.upper()}-001",
            currency="INR",
            issued_on=date(2026, 6, 1),
            due_on=date(2026, 7, 1),
            lines=[{"description": "Tuition", "amount": 100000}],
            total=100000,
            paid=0,
            status="issued",
            created_at=NOW,
            updated_at=NOW,
        )
    )
    conn.execute(
        AWARDS.insert().values(
            id=prefix + "award",
            tenant_id=tenant_id,
            programme_id=prefix + "programme",
            application_id=prefix + "application-1",
            learner_id=learner_id,
            academic_year_id=f"cal-{suffix}-2026",
            currency="INR",
            amount=50000,
            status="active",
            offered_by_staff_profile_id=staff,
            offered_at=NOW,
            responded_at=NOW,
            award_letter_file_id="fixture-opaque-award-letter",
            end_reason=None,
            created_at=NOW,
            updated_at=NOW,
        )
    )
    conn.execute(
        RENEWALS.insert().values(
            id=prefix + "renewal",
            tenant_id=tenant_id,
            award_id=prefix + "award",
            academic_year_id=f"cal-{suffix}-2026",
            gpa=Decimal("3.75"),
            attendance_percent=92,
            result="met",
            decided_by_staff_profile_id=staff,
            decided_at=NOW,
            note=sealed_note,
            created_at=NOW,
            updated_at=NOW,
        )
    )
    conn.execute(
        DISBURSEMENTS.insert().values(
            id=prefix + "disbursement",
            tenant_id=tenant_id,
            award_id=prefix + "award",
            currency="INR",
            amount=50000,
            method="fee_credit",
            fee_invoice_id=prefix + "invoice",
            status="posted",
            scheduled_on=date(2026, 6, 15),
            posted_at=NOW,
            reversal_reason=None,
            created_at=NOW,
            updated_at=NOW,
        )
    )
    conn.execute(
        REPORTS.insert().values(
            id=prefix + "report",
            tenant_id=tenant_id,
            sponsor_id=prefix + "sponsor",
            period_start=date(2026, 1, 1),
            period_end=date(2026, 12, 31),
            currency="INR",
            award_count=1,
            disbursed_amount=50000,
            status="shared",
            file_id="fixture-opaque-report-file",
            shared_by_staff_profile_id=staff,
            shared_at=NOW,
            created_at=NOW,
            updated_at=NOW,
        )
    )
    conn.execute(
        MATCHES.insert().values(
            id=prefix + "match",
            tenant_id=tenant_id,
            application_id=prefix + "application-1",
            ai_generated=True,
            suggested_programme_ids=[prefix + "programme"],
            reasons=sealed_reasons,
            decision="pending",
            decided_by_staff_profile_id=None,
            decided_at=None,
            created_at=NOW,
        )
    )


def add_programme(
    conn: Connection,
    programme_id: str,
    *,
    opens_on: date,
    closes_on: date,
    active: bool = True,
    code: str = "AID-WIN",
) -> None:
    conn.execute(
        PROGRAMMES.insert().values(
            id=programme_id,
            tenant_id="ten-rv",
            code=code,
            name="Window programme",
            sponsor_id="m87-rv-sponsor",
            kind="merit",
            currency="INR",
            max_award_amount=500000,
            budget_amount=1000000,
            opens_on=opens_on,
            closes_on=closes_on,
            means_tested=False,
            renewal=None,
            active=active,
        )
    )
