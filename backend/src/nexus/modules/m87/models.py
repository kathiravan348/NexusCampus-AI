"""Tenant-owned scholarship and aid records (M87)."""

from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

_FILE_ID = "^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$"
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


_CK = sa.CheckConstraint


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _staff_ck(column: str, name: str, *, nullable: bool = True) -> sa.CheckConstraint:
    expr = f"{column} IS NULL OR m87_staff(tenant_id, {column})" if nullable else f"m87_staff(tenant_id, {column})"
    return _CK(expr, name=name)


class AidRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class AidSponsor(AidRow, Base):
    __tablename__ = "aid_sponsors"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_sponsors_ref_tenant"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK(_label("name", 200), name="name_valid"),
        _CK("kind IN ('government', 'csr', 'ngo', 'donor', 'institution')", name="kind_valid"),
        _CK(_label("external_ref", 100), name="external_ref_valid"),
        _CK("contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'", name="contact_email_valid"),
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
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("code ~ '^[A-Z0-9-]{2,30}$'", name="code_valid"),
        _CK(_label("name", 200), name="name_valid"),
        _CK("kind IN ('merit', 'need_based', 'sports', 'category', 'other')", name="kind_valid"),
        _CK("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        _CK("max_award_amount BETWEEN 1 AND 9007199254740991", name="max_award_valid"),
        _CK("budget_amount BETWEEN max_award_amount AND 9007199254740991", name="budget_valid"),
        _CK("closes_on >= opens_on", name="dates_valid"),
        _CK("m87_valid_renewal(renewal)", name="renewal_valid"),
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
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK(
            "status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'withdrawn')",
            name="status_valid",
        ),
        _CK("(submitted_at IS NOT NULL) = (status <> 'draft')", name="submitted_at_present"),
        _CK("(decided_by_staff_profile_id IS NOT NULL) = (status IN ('approved', 'rejected'))", name="decider_present"),
        _staff_ck("decided_by_staff_profile_id", "decider_staff"),
        _CK("(decided_at IS NOT NULL) = (status IN ('approved', 'rejected'))", name="decided_at_present"),
        _CK("status <> 'rejected' OR decision_note IS NOT NULL", name="rejection_note_present"),
        _CK("m87_valid_ciphertext(decision_note)", name="decision_note_sealed"),
        _CK("submitted_at >= created_at AND (decided_at IS NULL OR decided_at >= submitted_at)", name="timeline_valid"),
        _CK("m87_valid_file_ids(document_file_ids)", name="files_valid"),
        _CK("m87_valid_ciphertext(statement)", name="statement_sealed"),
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
    decision_note: Mapped[str | None] = mapped_column(sa.Text())


class AidMeansTest(AidRow, Base):
    __tablename__ = "aid_means_tests"
    __table_args__ = (
        _ref("application_id", "aid_applications"),
        _ref("assessed_by_staff_profile_id", "role_profiles"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        _CK("household_size BETWEEN 1 AND 30", name="household_size_valid"),
        _CK("dependants BETWEEN 0 AND household_size - 1", name="dependants_valid"),
        _CK("income_band IN ('low', 'lower_middle', 'middle', 'upper')", name="band_valid"),
        _CK("m87_valid_ciphertext(annual_household_income)", name="income_sealed"),
        _CK("m87_valid_file_ids(evidence_file_ids)", name="files_valid"),
        _staff_ck("assessed_by_staff_profile_id", "assessor_staff", nullable=False),
        _CK("assessed_at >= created_at", name="assessment_time_valid"),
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


class AidAward(AidRow, Base):
    __tablename__ = "aid_awards"
    __table_args__ = (
        _ref("programme_id", "aid_programmes"),
        _ref("application_id", "aid_applications"),
        _ref("learner_id", "learners"),
        _ref("academic_year_id", "academic_calendars"),
        _ref("offered_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_awards_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "application_id", name="uq_aid_awards_tenant_application"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        _CK("amount BETWEEN 1 AND 9007199254740991", name="amount_valid"),
        _CK("status IN ('offered', 'accepted', 'declined', 'active', 'suspended', 'ended')", name="status_valid"),
        _staff_ck("offered_by_staff_profile_id", "offerer_staff", nullable=False),
        _CK("(responded_at IS NOT NULL) = (status <> 'offered')", name="responded_at_present"),
        _CK("responded_at IS NULL OR responded_at >= offered_at", name="responded_at_valid"),
        _CK(f"award_letter_file_id ~ '{_FILE_ID}'", name="award_letter_file_valid"),
        _CK("(end_reason IS NOT NULL) = (status IN ('suspended', 'ended'))", name="end_reason_present"),
        _CK("m87_valid_ciphertext(end_reason)", name="end_reason_sealed"),
        sa.Index("ix_aid_awards_scope", "tenant_id", "programme_id", "id"),
    )
    programme_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    application_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    academic_year_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(sa.String(3))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    status: Mapped[str] = mapped_column(sa.String(9))
    offered_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    offered_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    responded_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    award_letter_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    end_reason: Mapped[str | None] = mapped_column(sa.Text())


class AidRenewalCheck(AidRow, Base):
    __tablename__ = "aid_renewal_checks"
    __table_args__ = (
        _ref("award_id", "aid_awards"),
        _ref("academic_year_id", "academic_calendars"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("gpa BETWEEN 0 AND 10", name="gpa_valid"),
        _CK("attendance_percent BETWEEN 0 AND 100", name="attendance_valid"),
        _CK("result IN ('pending', 'met', 'not_met', 'waived')", name="result_valid"),
        _CK("(decided_by_staff_profile_id IS NOT NULL) = (result <> 'pending')", name="decider_present"),
        _staff_ck("decided_by_staff_profile_id", "decider_staff"),
        _CK("(decided_at IS NOT NULL) = (result <> 'pending')", name="decided_at_present"),
        _CK("result NOT IN ('not_met', 'waived') OR note IS NOT NULL", name="note_present"),
        _CK("m87_valid_ciphertext(note)", name="note_sealed"),
        sa.Index("ix_aid_renewal_checks_scope", "tenant_id", "award_id", "id"),
    )
    award_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    academic_year_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    gpa: Mapped[Decimal | None] = mapped_column(sa.Numeric(4, 2))
    attendance_percent: Mapped[int | None] = mapped_column(sa.SmallInteger())
    result: Mapped[str] = mapped_column(sa.String(7))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(sa.Text())


class AidDisbursement(AidRow, Base):
    __tablename__ = "aid_disbursements"
    __table_args__ = (
        _ref("award_id", "aid_awards"),
        _ref("fee_invoice_id", "fee_invoices"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        _CK("amount BETWEEN 1 AND 9007199254740991", name="amount_valid"),
        _CK("method IN ('fee_credit', 'bank_transfer', 'cheque')", name="method_valid"),
        _CK("(fee_invoice_id IS NOT NULL) = (method = 'fee_credit')", name="fee_invoice_present"),
        _CK("status IN ('scheduled', 'posted', 'reversed')", name="status_valid"),
        _CK("(posted_at IS NOT NULL) = (status IN ('posted', 'reversed'))", name="posted_at_present"),
        _CK("(reversal_reason IS NOT NULL) = (status = 'reversed')", name="reversal_reason_present"),
        _CK("m87_valid_ciphertext(reversal_reason)", name="reversal_reason_sealed"),
        sa.Index("ix_aid_disbursements_scope", "tenant_id", "award_id", "id"),
    )
    award_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(sa.String(3))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    method: Mapped[str] = mapped_column(sa.String(13))
    fee_invoice_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    status: Mapped[str] = mapped_column(sa.String(9))
    scheduled_on: Mapped[date] = mapped_column(sa.Date())
    posted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    reversal_reason: Mapped[str | None] = mapped_column(sa.Text())


class AidSponsorReport(AidRow, Base):
    __tablename__ = "aid_sponsor_reports"
    __table_args__ = (
        _ref("sponsor_id", "aid_sponsors"),
        _ref("shared_by_staff_profile_id", "role_profiles"),
        _CK("updated_at >= created_at", name="updated_at_valid"),
        _CK("period_end >= period_start", name="period_valid"),
        _CK("currency ~ '^[A-Z]{3}$'", name="currency_valid"),
        _CK("award_count >= 0", name="award_count_valid"),
        _CK("disbursed_amount BETWEEN 0 AND 9007199254740991", name="disbursed_amount_valid"),
        _CK("status IN ('draft', 'shared')", name="status_valid"),
        _CK("(file_id IS NOT NULL) = (status = 'shared')", name="file_id_present"),
        _CK(f"file_id ~ '{_FILE_ID}'", name="file_id_valid"),
        _CK("(shared_by_staff_profile_id IS NOT NULL) = (status = 'shared')", name="sharer_present"),
        _staff_ck("shared_by_staff_profile_id", "sharer_staff"),
        _CK("(shared_at IS NOT NULL) = (status = 'shared')", name="shared_at_present"),
        sa.Index("ix_aid_sponsor_reports_scope", "tenant_id", "sponsor_id", "id"),
    )
    sponsor_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    period_start: Mapped[date] = mapped_column(sa.Date())
    period_end: Mapped[date] = mapped_column(sa.Date())
    currency: Mapped[str] = mapped_column(sa.String(3))
    award_count: Mapped[int] = mapped_column(sa.Integer())
    disbursed_amount: Mapped[int] = mapped_column(sa.BigInteger())
    status: Mapped[str] = mapped_column(sa.String(6))
    file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    shared_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    shared_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class AidEligibilityMatch(StaffRow, Base):
    __tablename__ = "aid_eligibility_matches"
    __table_args__ = (
        _ref("application_id", "aid_applications"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        _CK("ai_generated IS TRUE", name="ai_generated_true"),
        _CK("m87_valid_programme_ids(suggested_programme_ids)", name="programmes_valid"),
        _CK("m87_valid_ciphertext(reasons)", name="reasons_sealed"),
        _CK("decision IN ('pending', 'accepted', 'rejected')", name="decision_valid"),
        _CK("(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')", name="decider_present"),
        _staff_ck("decided_by_staff_profile_id", "decider_staff"),
        _CK("(decided_at IS NOT NULL) = (decision <> 'pending')", name="decided_at_present"),
        _CK("decided_at IS NULL OR decided_at >= created_at", name="decided_at_valid"),
        sa.Index("ix_aid_eligibility_matches_scope", "tenant_id", "application_id", "id"),
    )
    application_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean())
    suggested_programme_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    reasons: Mapped[str] = mapped_column(sa.Text())
    decision: Mapped[str] = mapped_column(sa.String(8))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
