"""SQLAlchemy mappings for migration 0077_payroll_outputs (M48 filings, bank files, anomaly flags; NEX-443).

Filings and bank files are produced for a person to download and submit (D140 rules 1 and 5); `file` is the
contract's file id (no storage key yet, D176). An anomaly flag is AI-generated and never changes pay by itself; a
person resolves it. `resolution_note` holds `v1:` ciphertext only, sealed under the tenant's `tenant_data` key
(V-2, V-7) and never logged.
"""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow
from nexus.modules.m48.models import _CURRENCY, _array, _ref

_KEY = "~ '^[a-z][a-z0-9_]{1,31}$'"
_FILE = "~ '^[^:/\\\\[:space:]]+$'"
_SUBMITTED = "status IN ('submitted', 'accepted', 'rejected')"
_DOWNLOADED = "status IN ('downloaded', 'confirmed_paid')"


class StatutoryFiling(StaffRow, Base):
    __tablename__ = "statutory_filings"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "submitted_by_staff_profile_id"),
        CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="country_code_valid"),
        CheckConstraint(f"kind {_KEY}", name="kind_valid"),
        CheckConstraint("period_end >= period_start", name="period_valid"),
        CheckConstraint("cardinality(pay_run_ids) >= 1 AND m29_ids_valid(pay_run_ids, 12)", name="pay_run_ids_valid"),
        CheckConstraint("status IN ('draft', 'generated', 'submitted', 'accepted', 'rejected')", name="status_valid"),
        CheckConstraint(
            f"(file IS NOT NULL) = (status <> 'draft') AND (file IS NULL OR file {_FILE})", name="file_valid"
        ),
        CheckConstraint(
            f"({_SUBMITTED}) = (submitted_by_staff_profile_id IS NOT NULL) "
            f"AND ({_SUBMITTED}) = (submitted_at IS NOT NULL)",
            name="submitted_valid",
        ),
        CheckConstraint(
            f"external_reference IS NULL OR ({_SUBMITTED} AND length(btrim(external_reference)) BETWEEN 1 AND 100)",
            name="external_reference_valid",
        ),
        CheckConstraint(
            "(rejection_note IS NOT NULL) = (status = 'rejected') "
            "AND (rejection_note IS NULL OR length(btrim(rejection_note)) BETWEEN 1 AND 500)",
            name="rejection_note_valid",
        ),
        CheckConstraint("submitted_at IS NULL OR submitted_at >= created_at", name="submitted_at_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    country_code: Mapped[str] = mapped_column(String(2))
    kind: Mapped[str] = mapped_column(String(32))
    rule_pack_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("payroll_rule_packs.id"))
    period_start: Mapped[date] = mapped_column(Date())
    period_end: Mapped[date] = mapped_column(Date())
    pay_run_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    status: Mapped[str] = mapped_column(String(16))
    file: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    submitted_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    external_reference: Mapped[str | None] = mapped_column(String(100))
    rejection_note: Mapped[str | None] = mapped_column(String(500))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class BankPaymentFile(StaffRow, Base):
    __tablename__ = "bank_payment_files"
    __table_args__ = (
        _ref("pay_runs", "pay_run_id"),
        _ref("role_profiles", "downloaded_by_staff_profile_id"),
        CheckConstraint(f"provider_key {_KEY}", name="provider_key_valid"),
        CheckConstraint("format IN ('csv', 'fixed_width', 'xml')", name="format_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint("line_count BETWEEN 1 AND 100000", name="line_count_valid"),
        CheckConstraint("total_amount >= 1", name="total_amount_valid"),
        CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="sha256_valid"),
        CheckConstraint(f"file {_FILE}", name="file_valid"),
        CheckConstraint("status IN ('generated', 'downloaded', 'confirmed_paid', 'cancelled')", name="status_valid"),
        CheckConstraint(
            f"({_DOWNLOADED}) = (downloaded_by_staff_profile_id IS NOT NULL) "
            f"AND ({_DOWNLOADED}) = (downloaded_at IS NOT NULL)",
            name="downloaded_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_bank_payment_files_pay_run", "pay_run_id"),
    )
    pay_run_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    provider_key: Mapped[str] = mapped_column(String(32))
    format: Mapped[str] = mapped_column(String(16))
    currency: Mapped[str] = mapped_column(String(3))
    line_count: Mapped[int] = mapped_column(Integer())
    total_amount: Mapped[int] = mapped_column(BigInteger())
    sha256: Mapped[str] = mapped_column(String(64))
    file: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    downloaded_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    downloaded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class PayrollAnomalyFlag(StaffRow, Base):
    __tablename__ = "payroll_anomaly_flags"
    __table_args__ = (
        _ref("pay_runs", "pay_run_id"),
        _ref("payslips", "payslip_id"),
        _ref("role_profiles", "resolved_by_staff_profile_id"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint(
            "kind IN ('pay_jump', 'negative_net_risk', 'duplicate_payee', 'missing_component', "
            "'statutory_mismatch', 'other')",
            name="kind_valid",
        ),
        CheckConstraint("severity IN ('info', 'warning', 'critical')", name="severity_valid"),
        _array("reasons", 1, 6),
        CheckConstraint("resolution IN ('open', 'confirmed_issue', 'dismissed')", name="resolution_valid"),
        CheckConstraint(
            "(resolution <> 'open') = (resolved_by_staff_profile_id IS NOT NULL) "
            "AND (resolution <> 'open') = (resolved_at IS NOT NULL) "
            "AND (resolved_at IS NULL OR resolved_at >= created_at)",
            name="resolved_valid",
        ),
        CheckConstraint(
            "(resolution_note IS NULL OR resolution_note LIKE 'v1:%') "
            "AND (resolution <> 'dismissed' OR resolution_note IS NOT NULL)",
            name="resolution_note_sealed",
        ),
        Index("ix_payroll_anomaly_flags_pay_run", "pay_run_id"),
    )
    pay_run_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    payslip_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    kind: Mapped[str] = mapped_column(String(32))
    severity: Mapped[str] = mapped_column(String(16))
    reasons: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    resolution: Mapped[str] = mapped_column(String(16))
    resolved_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution_note: Mapped[str | None] = mapped_column(Text())  # `v1:` ciphertext only; never logged
