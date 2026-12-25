"""SQLAlchemy mappings for the M19 accounting tables in revisions 0034 and 0171."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base


class AccountingRow:
    id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    list_order: Mapped[int] = mapped_column(BigInteger(), Identity())
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class LedgerAccount(AccountingRow, Base):
    __tablename__ = "ledger_accounts"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        ForeignKeyConstraint(["parent_id", "tenant_id"], ["ledger_accounts.id", "ledger_accounts.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_ledger_accounts_ref_tenant"),
        UniqueConstraint("institution_id", "code", name="uq_ledger_accounts_code"),
    )

    code: Mapped[str] = mapped_column(String(10))
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(16))
    parent_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    active: Mapped[bool] = mapped_column(Boolean())


class JournalEntry(AccountingRow, Base):
    __tablename__ = "journal_entries"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_journal_entries_ref_tenant"),
        ForeignKeyConstraint(
            ["opening_year_id", "tenant_id"],
            ["financial_years.id", "financial_years.tenant_id"],
            name="fk_journal_entries_opening_year",
        ),
        Index(
            "uq_journal_entries_opening",
            "opening_year_id",
            "currency",
            unique=True,
            postgresql_where=text("opening_year_id IS NOT NULL"),
        ),
        Index("ix_journal_entries_books", "institution_id", "posted_on"),
    )

    posted_on: Mapped[date] = mapped_column(Date())
    reference: Mapped[str] = mapped_column(String(60))
    currency: Mapped[str] = mapped_column(String(3))
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    source: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    #: Set when this entry is the opening balances of that financial year; not on the wire.
    opening_year_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))


class FinancialYear(AccountingRow, Base):
    __tablename__ = "financial_years"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_financial_years_ref_tenant"),
        UniqueConstraint("institution_id", "starts_on", name="uq_financial_years_start"),
    )

    name: Mapped[str] = mapped_column(String(40))
    starts_on: Mapped[date] = mapped_column(Date())
    ends_on: Mapped[date] = mapped_column(Date())
    status: Mapped[str] = mapped_column(String(16))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class Budget(AccountingRow, Base):
    __tablename__ = "budgets"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        ForeignKeyConstraint(
            ["academic_year_id", "tenant_id"], ["academic_calendars.id", "academic_calendars.tenant_id"]
        ),
    )

    academic_year_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(String(3))
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
