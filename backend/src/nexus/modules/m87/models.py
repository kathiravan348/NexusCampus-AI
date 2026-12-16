"""Tenant-owned scholarship and aid records (M87)."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class AidRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class AidSponsor(AidRow, Base):
    __tablename__ = "aid_sponsors"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_sponsors_ref_tenant"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.CheckConstraint(_label("name", 200), name="name_valid"),
        sa.CheckConstraint("kind IN ('government', 'csr', 'ngo', 'donor', 'institution')", name="kind_valid"),
        sa.CheckConstraint(_label("external_ref", 100), name="external_ref_valid"),
        sa.CheckConstraint(
            "contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'", name="contact_email_valid"
        ),
    )

    name: Mapped[str] = mapped_column(sa.String(200))
    kind: Mapped[str] = mapped_column(sa.String(11))
    external_ref: Mapped[str | None] = mapped_column(sa.String(100))
    contact_email: Mapped[str | None] = mapped_column(sa.String(254))
    active: Mapped[bool] = mapped_column(sa.Boolean())


class AidProgramme(AidRow, Base):
    __tablename__ = "aid_programmes"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("sponsor_id", "aid_sponsors"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_programmes_ref_tenant"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.CheckConstraint("code ~ '^[A-Z0-9-]{2,30}$'", name="code_valid"),
        sa.CheckConstraint(_label("name", 200), name="name_valid"),
        sa.CheckConstraint("kind IN ('merit', 'need_based', 'sports', 'category', 'other')", name="kind_valid"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        sa.CheckConstraint("max_award_amount BETWEEN 1 AND 9007199254740991", name="max_award_valid"),
        sa.CheckConstraint("budget_amount BETWEEN max_award_amount AND 9007199254740991", name="budget_valid"),
        sa.CheckConstraint("closes_on >= opens_on", name="dates_valid"),
        sa.CheckConstraint("m87_valid_renewal(renewal)", name="renewal_valid"),
    )

    institution_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    code: Mapped[str] = mapped_column(sa.String(30))
    name: Mapped[str] = mapped_column(sa.String(200))
    sponsor_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(10))
    currency: Mapped[str] = mapped_column(sa.String(3))
    max_award_amount: Mapped[int] = mapped_column(sa.BigInteger())
    budget_amount: Mapped[int | None] = mapped_column(sa.BigInteger())
    opens_on: Mapped[date] = mapped_column(sa.Date())
    closes_on: Mapped[date] = mapped_column(sa.Date())
    means_tested: Mapped[bool] = mapped_column(sa.Boolean())
    renewal: Mapped[dict[str, int | float | None] | None] = mapped_column(JSONB(none_as_null=True))
    active: Mapped[bool] = mapped_column(sa.Boolean())


class AidApplication(AidRow, Base):
    __tablename__ = "aid_applications"
    __table_args__ = (
        _ref("programme_id", "aid_programmes"),
        _ref("learner_id", "learners"),
        _ref("academic_year_id", "academic_calendars"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_applications_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_aid_applications_tenant_client"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.CheckConstraint(
            "status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'withdrawn')", name="status_valid"
        ),
        sa.CheckConstraint("(submitted_at IS NOT NULL) = (status <> 'draft')", name="submitted_at_present"),
        sa.CheckConstraint(
            "(decided_by_staff_profile_id IS NOT NULL) = (status IN ('approved', 'rejected'))", name="decider_present"
        ),
        sa.CheckConstraint(
            "decided_by_staff_profile_id IS NULL OR m87_staff(tenant_id, decided_by_staff_profile_id)",
            name="decider_staff",
        ),
        sa.CheckConstraint(
            "(decided_at IS NOT NULL) = (status IN ('approved', 'rejected'))", name="decided_at_present"
        ),
        sa.CheckConstraint("status <> 'rejected' OR decision_note IS NOT NULL", name="rejection_note_present"),
        sa.CheckConstraint(_label("decision_note", 500), name="decision_note_valid"),
        sa.CheckConstraint(
            "submitted_at >= created_at AND (decided_at IS NULL OR decided_at >= submitted_at)", name="timeline_valid"
        ),
        sa.CheckConstraint("m87_valid_file_ids(document_file_ids)", name="files_valid"),
        sa.CheckConstraint("m87_valid_ciphertext(statement)", name="statement_sealed"),
        sa.Index("ix_aid_applications_scope", "tenant_id", "learner_id", "id"),
    )

    programme_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    academic_year_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid())
    status: Mapped[str] = mapped_column(sa.String(12))
    statement: Mapped[str | None] = mapped_column(sa.Text())
    document_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(sa.String(500))


class AidMeansTest(AidRow, Base):
    __tablename__ = "aid_means_tests"
    __table_args__ = (
        _ref("application_id", "aid_applications"),
        _ref("assessed_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        sa.CheckConstraint("household_size BETWEEN 1 AND 30", name="household_size_valid"),
        sa.CheckConstraint("dependants BETWEEN 0 AND household_size - 1", name="dependants_valid"),
        sa.CheckConstraint("income_band IN ('low', 'lower_middle', 'middle', 'upper')", name="band_valid"),
        sa.CheckConstraint("m87_valid_ciphertext(annual_household_income)", name="income_sealed"),
        sa.CheckConstraint("m87_valid_file_ids(evidence_file_ids)", name="files_valid"),
        sa.CheckConstraint("m87_staff(tenant_id, assessed_by_staff_profile_id)", name="assessor_staff"),
        sa.CheckConstraint("assessed_at >= created_at", name="assessment_time_valid"),
        sa.Index("ix_aid_means_tests_scope", "tenant_id", "application_id", "id"),
    )

    application_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(sa.String(3))
    household_size: Mapped[int] = mapped_column(sa.SmallInteger())
    annual_household_income: Mapped[str] = mapped_column(sa.Text())
    dependants: Mapped[int] = mapped_column(sa.SmallInteger())
    income_band: Mapped[str] = mapped_column(sa.String(12))
    evidence_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    assessed_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    assessed_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
