"""SQLAlchemy mappings for migration 0076_payroll (M48 rule packs, salary structures, pay runs, payslips; NEX-442).

`payroll_rule_packs` is global (per country, no tenant; D176). Payslips keep only the last 4 digits of a bank
account (D140 rule 3). `file` is the contract's file id; the PDF's object-store key is `storage_key`
(`t/<tenant>/m48/obj_…`), served only through short-lived signed links.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column
from nexus.modules.m47.models import StaffRow


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _array(column: str, low: int, high: int) -> CheckConstraint:
    return CheckConstraint(
        f"jsonb_typeof({column}) = 'array' AND jsonb_array_length({column}) BETWEEN {low} AND {high}",
        name=f"{column}_valid",
    )


def _days(column: str) -> CheckConstraint:
    return CheckConstraint(f"{column} BETWEEN 0 AND 31 AND {column} * 2 = trunc({column} * 2)", name=f"{column}_valid")


_CURRENCY = "currency ~ '^[A-Z]{3}$'"


class PayrollRulePack(Base):
    __tablename__ = "payroll_rule_packs"
    __table_args__ = (
        UniqueConstraint("country_code", "version", name="uq_payroll_rule_packs_country_version"),
        CheckConstraint("country_code ~ '^[A-Z]{2}$'", name="country_code_valid"),
        CheckConstraint("version >= 1", name="version_valid"),
        CheckConstraint("effective_to IS NULL OR effective_to > effective_from", name="dates_valid"),
        CheckConstraint("length(btrim(source)) BETWEEN 1 AND 500", name="source_valid"),
        _array("components", 1, 50),
    )
    id: Mapped[str] = id_column(primary_key=True)
    country_code: Mapped[str] = mapped_column(String(2))
    version: Mapped[int] = mapped_column(Integer())
    effective_from: Mapped[date] = mapped_column(Date())
    effective_to: Mapped[date | None] = mapped_column(Date())
    source: Mapped[str] = mapped_column(String(500))
    demo: Mapped[bool] = mapped_column(Boolean())
    components: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class SalaryStructure(StaffRow, Base):
    __tablename__ = "salary_structures"
    __table_args__ = (
        _ref("staff_employments", "staff_employment_id"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        _array("lines", 1, 50),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_salary_structures_employment", "staff_employment_id"),
    )
    staff_employment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    rule_pack_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("payroll_rule_packs.id"))
    currency: Mapped[str] = mapped_column(String(3))
    effective_from: Mapped[date] = mapped_column(Date())
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class PayRun(StaffRow, Base):
    __tablename__ = "pay_runs"
    __table_args__ = (
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "approved_by_staff_profile_id"),
        UniqueConstraint("id", "tenant_id", name="uq_pay_runs_ref_tenant"),
        CheckConstraint(
            "period_end >= period_start AND date_trunc('month', period_end) = date_trunc('month', period_start)",
            name="period_valid",
        ),
        CheckConstraint("pay_date >= period_end", name="pay_date_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint("status IN ('draft', 'calculated', 'approved', 'paid', 'cancelled')", name="status_valid"),
        CheckConstraint("staff_count >= 0", name="staff_count_valid"),
        CheckConstraint(
            "gross_total >= 0 AND deduction_total >= 0 AND net_total >= 0 "
            "AND net_total = gross_total - deduction_total",
            name="totals_valid",
        ),
        CheckConstraint(
            "(status IN ('approved', 'paid')) = (approved_by_staff_profile_id IS NOT NULL) "
            "AND (status IN ('approved', 'paid')) = (approved_at IS NOT NULL)",
            name="approved_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    period_start: Mapped[date] = mapped_column(Date())
    period_end: Mapped[date] = mapped_column(Date())
    pay_date: Mapped[date] = mapped_column(Date())
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(16))
    staff_count: Mapped[int] = mapped_column(Integer())
    gross_total: Mapped[int] = mapped_column(BigInteger())
    deduction_total: Mapped[int] = mapped_column(BigInteger())
    net_total: Mapped[int] = mapped_column(BigInteger())
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class Payslip(StaffRow, Base):
    __tablename__ = "payslips"
    __table_args__ = (
        _ref("pay_runs", "pay_run_id"),
        _ref("staff_employments", "staff_employment_id"),
        UniqueConstraint("pay_run_id", "staff_employment_id", name="uq_payslips_run_employment"),
        UniqueConstraint("id", "tenant_id", name="uq_payslips_ref_tenant"),  # anomaly flag reference (NEX-443)
        CheckConstraint(_CURRENCY, name="currency_valid"),
        _array("lines", 1, 60),
        CheckConstraint(
            "gross >= 0 AND deductions >= 0 AND net >= 0 AND net = gross - deductions", name="totals_valid"
        ),
        _days("paid_days"),
        _days("loss_of_pay_days"),
        CheckConstraint("bank_account_last4 ~ '^[0-9]{4}$'", name="bank_account_last4_valid"),
        CheckConstraint("file IS NULL OR file ~ '^[^:/\\\\[:space:]]+$'", name="file_valid"),
        CheckConstraint(
            "storage_key IS NULL OR (file IS NOT NULL AND storage_key LIKE 't/' || tenant_id || '/m48/obj\\_%')",
            name="storage_key_valid",
        ),
        Index("ix_payslips_employment", "staff_employment_id"),
    )
    pay_run_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    staff_employment_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(String(3))
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    gross: Mapped[int] = mapped_column(BigInteger())
    deductions: Mapped[int] = mapped_column(BigInteger())
    net: Mapped[int] = mapped_column(BigInteger())
    paid_days: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    loss_of_pay_days: Mapped[Decimal] = mapped_column(Numeric(4, 1))
    bank_account_last4: Mapped[str | None] = mapped_column(String(4))
    file: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    storage_key: Mapped[str | None] = mapped_column(String(300))  # never in responses; signed links only
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
