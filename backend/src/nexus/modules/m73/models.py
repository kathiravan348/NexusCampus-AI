"""M73 group console mappings (revision 0134)."""

from datetime import date, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label

KPI_CODES = (
    "enrolment",
    "attendance_rate",
    "fee_collection_rate",
    "fees_outstanding",
    "staff_count",
    "staff_attendance_rate",
    "admissions_conversion",
    "learner_staff_ratio",
)
KINDS = (
    "fee_heads",
    "grading_schemes",
    "curriculum",
    "content",
    "policies",
    "message_templates",
    "store_items",
)
_MONEY = 9_007_199_254_740_991


def _ref(column: str, table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _one_of(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(value) for value in values)})"


class Row:
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))


class KpiValue(Base):
    """One figure of one scope; the figures job replaces the group's rows on every run."""

    __tablename__ = "group_kpi_values"
    __table_args__ = (
        _ref("group_id", "groups"),
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        sa.UniqueConstraint(
            "tenant_id",
            "group_id",
            "institution_id",
            "campus_id",
            "code",
            "period_from",
            name="uq_group_kpi_values_scope",
            postgresql_nulls_not_distinct=True,
        ),
        sa.CheckConstraint(_one_of("code", KPI_CODES), name="code"),
        sa.CheckConstraint("unit IN ('count', 'bps', 'minor_units')", name="unit"),
        sa.CheckConstraint("campus_id IS NULL OR institution_id IS NOT NULL", name="campus"),
        sa.CheckConstraint("period_to BETWEEN period_from AND period_from + 366", name="period"),
        sa.CheckConstraint("(unit = 'minor_units') = (currency IS NOT NULL)", name="currency"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency_code"),
        sa.CheckConstraint(f"value BETWEEN 0 AND {_MONEY}", name="value"),
        sa.CheckConstraint("unit <> 'bps' OR value <= 10000", name="bps"),
        sa.CheckConstraint("NOT (suppressed AND value IS NOT NULL)", name="suppressed"),
    )

    row_id: Mapped[int] = mapped_column(sa.BigInteger(), sa.Identity(), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    group_id: Mapped[str] = mapped_column(sa.String(128))
    institution_id: Mapped[str | None] = mapped_column(sa.String(128))
    campus_id: Mapped[str | None] = mapped_column(sa.String(128))
    code: Mapped[str] = mapped_column(sa.String(32))
    period_from: Mapped[date] = mapped_column(sa.Date())
    period_to: Mapped[date] = mapped_column(sa.Date())
    unit: Mapped[str] = mapped_column(sa.String(16))
    value: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str | None] = mapped_column(sa.String(3))
    suppressed: Mapped[bool] = mapped_column(sa.Boolean())
    computed_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class CatalogueItem(Row, Base):
    __tablename__ = "group_catalogue_items"
    __table_args__ = (
        _ref("group_id", "groups"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_group_catalogue_items_ref_tenant"),
        sa.CheckConstraint(_one_of("kind", KINDS), name="kind"),
        sa.CheckConstraint("length(source_ref_id) >= 1", name="source"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint("version >= 1", name="version"),
        sa.CheckConstraint("status IN ('draft', 'published', 'retired')", name="status"),
        sa.CheckConstraint("(status <> 'draft') = (published_at IS NOT NULL)", name="published"),
        sa.CheckConstraint("updated_at >= created_at", name="updated"),
        sa.Index("ix_group_catalogue_items_name", "tenant_id", "kind", "name"),
    )

    group_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.String(24))
    source_ref_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    version: Mapped[int] = mapped_column(sa.Integer())
    status: Mapped[str] = mapped_column(sa.String(16))
    published_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Adoption(Row, Base):
    __tablename__ = "catalogue_adoptions"
    __table_args__ = (
        _ref("item_id", "group_catalogue_items"),
        _ref("institution_id", "institutions"),
        sa.UniqueConstraint("tenant_id", "item_id", "institution_id", name="uq_catalogue_adoptions_once"),
        sa.CheckConstraint("adopted_version >= 1", name="version"),
        sa.CheckConstraint("mode IN ('inherit', 'copy')", name="mode"),
    )

    item_id: Mapped[str] = mapped_column(sa.String(128))
    institution_id: Mapped[str] = mapped_column(sa.String(128))
    adopted_version: Mapped[int] = mapped_column(sa.Integer())
    mode: Mapped[str] = mapped_column(sa.String(16))
    adopted_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


_KEY = "key ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*){1,4}$' AND length(key) <= 80"
_VALUE = "octet_length(value::text) <= 4608"  # 4 KB in the contract; `jsonb` text adds spaces


class GroupSetting(Row, Base):
    __tablename__ = "group_settings"
    __table_args__ = (
        _ref("group_id", "groups"),
        _ref("updated_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "group_id", "key", name="uq_group_settings_key"),
        sa.CheckConstraint(_KEY, name="key"),
        sa.CheckConstraint(_VALUE, name="value"),
        sa.CheckConstraint("lock IN ('locked', 'default')", name="lock"),
    )

    group_id: Mapped[str] = mapped_column(sa.String(128))
    key: Mapped[str] = mapped_column(sa.String(80))
    value: Mapped[Any] = mapped_column(JSONB())
    lock: Mapped[str] = mapped_column(sa.String(16))
    updated_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class SettingOverride(Row, Base):
    __tablename__ = "setting_overrides"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("set_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "institution_id", "key", name="uq_setting_overrides_key"),
        sa.CheckConstraint(_KEY, name="key"),
        sa.CheckConstraint(_VALUE, name="value"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    key: Mapped[str] = mapped_column(sa.String(80))
    value: Mapped[Any] = mapped_column(JSONB())
    set_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    set_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Agreement(Row, Base):
    __tablename__ = "franchise_agreements"
    __table_args__ = (
        _ref("group_id", "groups"),
        _ref("institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_franchise_agreements_ref_tenant"),
        sa.CheckConstraint("basis IN ('percent_of_fees', 'fixed_per_learner', 'fixed_monthly')", name="basis"),
        sa.CheckConstraint("rate_bps BETWEEN 1 AND 10000", name="rate"),
        sa.CheckConstraint(f"amount_minor BETWEEN 1 AND {_MONEY}", name="amount"),
        sa.CheckConstraint(
            "(basis = 'percent_of_fees') = (rate_bps IS NOT NULL) "
            "AND (basis <> 'percent_of_fees') = (amount_minor IS NOT NULL)",
            name="terms",
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency"),
        sa.CheckConstraint("ends_on >= starts_on", name="period"),
        sa.CheckConstraint("status IN ('active', 'ended')", name="status"),
        sa.CheckConstraint("status = 'active' OR ends_on IS NOT NULL", name="ended"),
        sa.CheckConstraint("document_file_id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="document"),
    )

    group_id: Mapped[str] = mapped_column(sa.String(128))
    institution_id: Mapped[str] = mapped_column(sa.String(128))
    basis: Mapped[str] = mapped_column(sa.String(24))
    rate_bps: Mapped[int | None] = mapped_column(sa.Integer())
    amount_minor: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.String(3))
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date | None] = mapped_column(sa.Date())
    status: Mapped[str] = mapped_column(sa.String(16))
    document_file_id: Mapped[str | None] = mapped_column(sa.String(128))


class Statement(Row, Base):
    """Never edited after it is issued (D261): a correction is a new row."""

    __tablename__ = "royalty_statements"
    __table_args__ = (
        _ref("agreement_id", "franchise_agreements"),
        _ref("institution_id", "institutions"),
        _ref("corrects_statement_id", "royalty_statements"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_royalty_statements_ref_tenant"),
        sa.Index(
            "uq_royalty_statements_corrects",
            "tenant_id",
            "corrects_statement_id",
            unique=True,
            postgresql_where=sa.text("corrects_statement_id IS NOT NULL"),
        ),
        sa.Index(
            "uq_royalty_statements_period",
            "tenant_id",
            "agreement_id",
            "period_from",
            unique=True,
            postgresql_where=sa.text("corrects_statement_id IS NULL"),
        ),
        sa.CheckConstraint("period_to >= period_from", name="period"),
        sa.CheckConstraint(f"base_minor BETWEEN 0 AND {_MONEY}", name="base"),
        sa.CheckConstraint(f"royalty_minor BETWEEN 0 AND {_MONEY}", name="royalty"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="currency"),
        sa.CheckConstraint("status IN ('draft', 'issued', 'paid', 'disputed')", name="status"),
        sa.CheckConstraint("(status <> 'draft') = (issued_at IS NOT NULL)", name="issued"),
        sa.CheckConstraint("(status = 'paid') = (paid_at IS NOT NULL)", name="paid"),
        sa.CheckConstraint("paid_at >= issued_at", name="paid_after"),
        sa.CheckConstraint(_label("provider_reference", 100), name="reference"),
    )

    agreement_id: Mapped[str] = mapped_column(sa.String(128))
    institution_id: Mapped[str] = mapped_column(sa.String(128))
    period_from: Mapped[date] = mapped_column(sa.Date())
    period_to: Mapped[date] = mapped_column(sa.Date())
    base_minor: Mapped[int] = mapped_column(sa.BigInteger())
    royalty_minor: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.String(3))
    status: Mapped[str] = mapped_column(sa.String(16))
    issued_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    paid_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    provider_reference: Mapped[str | None] = mapped_column(sa.Text())
    corrects_statement_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Comparison(Row, Base):
    """An AI suggestion from group figures only; a person decides (D216 rule 2)."""

    __tablename__ = "comparison_suggestions"
    __table_args__ = (
        _ref("group_id", "groups"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("cardinality(kpi_codes) BETWEEN 1 AND 6", name="codes"),
        sa.CheckConstraint(
            f"kpi_codes <@ ARRAY[{', '.join(repr(code) for code in KPI_CODES)}]::varchar[]", name="known_codes"
        ),
        sa.CheckConstraint("cardinality(institution_ids) BETWEEN 2 AND 20", name="institutions"),
        sa.CheckConstraint("period_to >= period_from", name="period"),
        sa.CheckConstraint(_label("summary", 2000), name="summary"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'dismissed')", name="decision"),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (decision <> 'pending') = (decided_at IS NOT NULL)",
            name="decided",
        ),
        sa.CheckConstraint("decided_at >= created_at", name="decided_after"),
    )

    group_id: Mapped[str] = mapped_column(sa.String(128))
    kpi_codes: Mapped[list[str]] = mapped_column(ARRAY(sa.String(32)))
    institution_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.String(128)))
    period_from: Mapped[date] = mapped_column(sa.Date())
    period_to: Mapped[date] = mapped_column(sa.Date())
    summary: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
