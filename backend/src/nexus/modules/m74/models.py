"""M74 reporting mappings (revision 0135)."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label

_DATASET = "dataset_code ~ '^[a-z][a-z0-9_]{2,63}$'"
_SHARED = "(visibility = 'shared') = (cardinality(shared_role_ids) > 0) AND cardinality(shared_role_ids) <= 20"
_SHAPE = (
    "cardinality(columns) BETWEEN 1 AND 30 AND group_by <@ columns AND cardinality(group_by) <= 3 "
    "AND jsonb_array_length(filters) <= 10 AND jsonb_array_length(aggregates) <= 10 AND jsonb_array_length(sort) <= 3"
)


def _staff(column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"])


class Row:
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))


class Shape:
    """What a report asks for; field names are checked against the dataset, never used as SQL."""

    dataset_code: Mapped[str] = mapped_column(sa.String(64))
    columns: Mapped[list[str]] = mapped_column(ARRAY(sa.String(64)))
    filters: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    group_by: Mapped[list[str]] = mapped_column(ARRAY(sa.String(64)))
    aggregates: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    sort: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())


class Shared:
    owner_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    visibility: Mapped[str] = mapped_column(sa.String(16))
    shared_role_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.String(128)))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Report(Row, Shape, Shared, Base):
    __tablename__ = "report_definitions"
    __table_args__ = (
        _staff("owner_staff_profile_id"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_report_definitions_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint(_DATASET, name="dataset"),
        sa.CheckConstraint(_SHAPE, name="shape"),
        sa.CheckConstraint("visibility IN ('private', 'shared')", name="visibility"),
        sa.CheckConstraint(_SHARED, name="shared"),
        sa.CheckConstraint("updated_at >= created_at", name="updated"),
        sa.Index("ix_report_definitions_owner", "tenant_id", "owner_staff_profile_id"),
    )


class Run(Row, Base):
    """Who ran what, when and how many rows; never the rows (D263). It stays when its report is deleted."""

    __tablename__ = "report_runs"
    __table_args__ = (
        _staff("requested_by_staff_profile_id"),
        sa.CheckConstraint("status IN ('queued', 'running', 'succeeded', 'failed')", name="status"),
        sa.CheckConstraint("format IN ('screen', 'csv', 'xlsx', 'pdf')", name="format"),
        sa.CheckConstraint("(status = 'succeeded') = (row_count IS NOT NULL) AND row_count >= 0", name="rows"),
        sa.CheckConstraint("(status = 'succeeded' AND format <> 'screen') = (file_id IS NOT NULL)", name="file"),
        sa.CheckConstraint("storage_key IS NULL OR (format <> 'screen' AND status <> 'queued')", name="storage"),
        sa.CheckConstraint("(status = 'failed') = (error_code IS NOT NULL)", name="error"),
        sa.CheckConstraint("(status <> 'queued') = (started_at IS NOT NULL)", name="started"),
        sa.CheckConstraint("(status IN ('succeeded', 'failed')) = (finished_at IS NOT NULL)", name="finished"),
        sa.CheckConstraint("finished_at >= started_at", name="order"),
        sa.Index("ix_report_runs_person", "tenant_id", "requested_by_staff_profile_id", "created_at"),
        sa.Index(
            "ix_report_runs_open",
            "tenant_id",
            "created_at",
            postgresql_where=sa.text("status IN ('queued', 'running') OR storage_key IS NOT NULL"),
        ),
    )

    report_id: Mapped[str] = mapped_column(sa.String(128))
    #: The schedule that asked for it, if any; kept after the schedule is removed.
    schedule_id: Mapped[str | None] = mapped_column(sa.String(128))
    requested_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    format: Mapped[str] = mapped_column(sa.String(8))
    row_count: Mapped[int | None] = mapped_column(sa.Integer())
    file_id: Mapped[str | None] = mapped_column(sa.String(128))
    #: Set before the upload, so a file that was cut off is found and deleted too.
    storage_key: Mapped[str | None] = mapped_column(sa.Text())
    error_code: Mapped[str | None] = mapped_column(sa.String(60))
    started_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Schedule(Row, Base):
    __tablename__ = "report_schedules"
    __table_args__ = (
        _staff("created_by_staff_profile_id"),
        sa.ForeignKeyConstraint(["report_id", "tenant_id"], ["report_definitions.id", "report_definitions.tenant_id"]),
        sa.CheckConstraint("frequency IN ('daily', 'weekly', 'monthly')", name="frequency"),
        sa.CheckConstraint(
            "(frequency = 'weekly') = (weekday IS NOT NULL) AND weekday BETWEEN 0 AND 6", name="weekday"
        ),
        sa.CheckConstraint(
            "(frequency = 'monthly') = (day_of_month IS NOT NULL) AND day_of_month BETWEEN 1 AND 28", name="month_day"
        ),
        sa.CheckConstraint("time_of_day ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", name="time"),
        sa.CheckConstraint("cardinality(recipient_staff_profile_ids) BETWEEN 1 AND 20", name="recipients"),
        sa.CheckConstraint("format IN ('csv', 'xlsx', 'pdf')", name="format"),
        sa.CheckConstraint("active = (next_run_at IS NOT NULL)", name="next"),
        sa.Index("ix_report_schedules_due", "tenant_id", "next_run_at", postgresql_where=sa.text("active")),
    )

    report_id: Mapped[str] = mapped_column(sa.String(128))
    frequency: Mapped[str] = mapped_column(sa.String(8))
    weekday: Mapped[int | None] = mapped_column(sa.SmallInteger())
    day_of_month: Mapped[int | None] = mapped_column(sa.SmallInteger())
    time_of_day: Mapped[str] = mapped_column(sa.String(5))
    time_zone: Mapped[str] = mapped_column(sa.String(64))
    recipient_staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.String(128)))
    format: Mapped[str] = mapped_column(sa.String(8))
    active: Mapped[bool] = mapped_column(sa.Boolean())
    next_run_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Dashboard(Row, Shared, Base):
    __tablename__ = "report_dashboards"
    __table_args__ = (
        _staff("owner_staff_profile_id"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint("jsonb_typeof(tiles) = 'array' AND jsonb_array_length(tiles) <= 24", name="tiles"),
        sa.CheckConstraint("visibility IN ('private', 'shared')", name="visibility"),
        sa.CheckConstraint(_SHARED, name="shared"),
        sa.CheckConstraint("cardinality(embed_origins) <= 5", name="origins"),
        sa.CheckConstraint("updated_at >= created_at", name="updated"),
        sa.Index("ix_report_dashboards_owner", "tenant_id", "owner_staff_profile_id"),
    )

    tiles: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    embed_origins: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))


class Draft(Row, Shape, Base):
    """A report an AI proposed for a question; a person decides, and nothing is run (D262)."""

    __tablename__ = "report_drafts"
    __table_args__ = (
        _staff("asked_by_staff_profile_id"),
        _staff("decided_by_staff_profile_id"),
        sa.CheckConstraint(_label("question", 500), name="question"),
        sa.CheckConstraint(_DATASET, name="dataset"),
        sa.CheckConstraint(_SHAPE, name="shape"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'edited', 'rejected')", name="decision"),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (decision <> 'pending') = (decided_at IS NOT NULL)",
            name="decided",
        ),
    )

    asked_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    question: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
