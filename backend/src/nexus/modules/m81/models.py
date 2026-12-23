"""M81 mappings (revision 0152, D216 rules 1 and 9, D247, D278, D304). Totals only: no column names a person's trip."""

from datetime import date, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

#: Activities of each category, and the unit a category is counted in.
CATEGORIES = {
    "energy": ("kwh", ("electricity", "gas", "diesel", "solar_generated")),
    "water": ("litres", ("mains", "borewell", "rainwater")),
    "waste": ("kg", ("landfill", "recycled", "composted", "hazardous")),
    "travel": ("km", ("bus", "car", "two_wheeler", "rail", "air", "walk_cycle")),
}
CATEGORY_OF = {activity: category for category, (_, activities) in CATEGORIES.items() for activity in activities}
UNIT_OF = {activity: CATEGORIES[category][0] for activity, category in CATEGORY_OF.items()}
_at = sa.DateTime(timezone=True)
_PERIOD = "period_end BETWEEN period_start AND period_start + 366"


def _amount(column: str) -> str:
    return f"{column} BETWEEN 0 AND 1e15"


_UNITS = " OR ".join(
    f"(unit = '{unit}' AND {_one_of('activity', activities)})" for unit, activities in CATEGORIES.values()
)


class EsgRecord(Row, Base):
    """One total of one activity in one institution and period."""

    __tablename__ = "esg_resource_records"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("facility_id", "rooms"),
        _ref("meter_id", "iot_energy_meters"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("meter_id", "period_start", name="uq_esg_resource_records_meter"),
        sa.CheckConstraint(
            " OR ".join(
                f"(category = '{name}' AND unit = '{unit}' AND {_one_of('activity', activities)})"
                for name, (unit, activities) in CATEGORIES.items()
            ),
            name="activity",
        ),
        sa.CheckConstraint(_amount("quantity"), name="quantity"),
        sa.CheckConstraint("source IN ('meter', 'manual', 'import')", name="source"),
        sa.CheckConstraint("(meter_id IS NOT NULL) = (source = 'meter')", name="meter"),
        sa.CheckConstraint("source <> 'meter' OR category IN ('energy', 'water')", name="metered"),
        sa.CheckConstraint("(recorded_by_staff_profile_id IS NULL) = (source = 'meter')", name="recorder"),
        sa.CheckConstraint("(participant_count IS NOT NULL) = (category = 'travel')", name="participants"),
        sa.CheckConstraint("participant_count >= 5", name="five_people"),
        sa.CheckConstraint(_PERIOD, name="period"),
        sa.Index("ix_esg_resource_records_tenant", "tenant_id", "institution_id", "activity", "period_start"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    facility_id: Mapped[str | None] = mapped_column(sa.String(128))
    category: Mapped[str] = mapped_column(sa.String(16))
    activity: Mapped[str] = mapped_column(sa.String(16))
    unit: Mapped[str] = mapped_column(sa.String(8))
    quantity: Mapped[float] = mapped_column(sa.Double())
    source: Mapped[str] = mapped_column(sa.String(8))
    meter_id: Mapped[str | None] = mapped_column(sa.String(128))
    participant_count: Mapped[int | None] = mapped_column(sa.Integer())
    period_start: Mapped[date] = mapped_column(sa.Date())
    period_end: Mapped[date] = mapped_column(sa.Date())
    recorded_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(_at)


class EsgFactor(Base):
    """What a unit costs the climate. Without a tenant it is the platform's, which nobody changes here."""

    __tablename__ = "esg_emission_factors"
    __table_args__ = (
        sa.UniqueConstraint("tenant_id", "activity", "valid_from", name="uq_esg_emission_factors_from"),
        sa.CheckConstraint(_UNITS, name="unit"),
        sa.CheckConstraint(_amount("kg_co2e_per_unit"), name="amount"),
        sa.CheckConstraint(_label("source_label", 200), name="source_label"),
        sa.CheckConstraint("valid_to >= valid_from", name="valid_to"),
        sa.Index("ix_esg_emission_factors_tenant", "tenant_id", "activity"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str | None] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    activity: Mapped[str] = mapped_column(sa.String(16))
    unit: Mapped[str] = mapped_column(sa.String(8))
    kg_co2e_per_unit: Mapped[float] = mapped_column(sa.Double())
    source_label: Mapped[str] = mapped_column(sa.Text())
    valid_from: Mapped[date] = mapped_column(sa.Date())
    valid_to: Mapped[date | None] = mapped_column(sa.Date())
    created_at: Mapped[datetime] = mapped_column(_at)


class EsgReport(Row, Base):
    """The server calculates `lines`; once approved, only the state may still change (trigger)."""

    __tablename__ = "esg_carbon_reports"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_esg_carbon_reports_ref_tenant"),
        sa.CheckConstraint(
            "jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 21", name="lines"
        ),
        sa.CheckConstraint(_amount("total_kg_co2e"), name="total"),
        sa.CheckConstraint(_label("narrative", 4000), name="narrative"),
        sa.CheckConstraint("status IN ('draft', 'approved', 'withdrawn')", name="status"),
        sa.CheckConstraint("(approved_by_staff_profile_id IS NULL) = (status = 'draft')", name="approver"),
        sa.CheckConstraint("(approved_at IS NULL) = (status = 'draft')", name="approved_at"),
        sa.CheckConstraint("approved_at >= created_at", name="approved_after"),
        sa.CheckConstraint(_PERIOD, name="period"),
        sa.Index(
            "uq_esg_carbon_reports_live",
            "tenant_id",
            sa.text("coalesce(institution_id, '')"),
            "period_start",
            "period_end",
            unique=True,
            postgresql_where=sa.text("status <> 'withdrawn'"),
        ),
        sa.Index("ix_esg_carbon_reports_tenant", "tenant_id", "period_start"),
    )

    institution_id: Mapped[str | None] = mapped_column(sa.String(128))
    period_start: Mapped[date] = mapped_column(sa.Date())
    period_end: Mapped[date] = mapped_column(sa.Date())
    lines: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    total_kg_co2e: Mapped[float] = mapped_column(sa.Double())
    narrative: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.String(16))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    approved_at: Mapped[datetime | None] = mapped_column(_at)
    created_at: Mapped[datetime] = mapped_column(_at)


class EsgReportDraft(Row, Base):
    """A text suggested by AI from the totals of a report. Accepting it never approves the report."""

    __tablename__ = "esg_report_drafts"
    __table_args__ = (
        sa.ForeignKeyConstraint(
            ["report_id", "tenant_id"], ["esg_carbon_reports.id", "esg_carbon_reports.tenant_id"], ondelete="CASCADE"
        ),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(_label("proposed_narrative", 4000), name="narrative"),
        sa.CheckConstraint("cardinality(highlights) BETWEEN 1 AND 5", name="highlights"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'dismissed')", name="decision"),
        sa.CheckConstraint("(decided_by_staff_profile_id IS NULL) = (decision = 'pending')", name="decider"),
        sa.CheckConstraint("(decided_at IS NULL) = (decision = 'pending')", name="decided_at"),
        sa.CheckConstraint("decided_at >= created_at", name="decided_after"),
        sa.Index("ix_esg_report_drafts_tenant", "tenant_id", "report_id"),
    )

    report_id: Mapped[str] = mapped_column(sa.String(128))
    locale: Mapped[str] = mapped_column(sa.String(35))
    proposed_narrative: Mapped[str] = mapped_column(sa.Text())
    highlights: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(_at)
    created_at: Mapped[datetime] = mapped_column(_at)
