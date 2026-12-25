"""Immutable replacement and staff transfer records."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


def ref(key: str, table: str, target: str = "id") -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([key, "tenant_id"], [table + "." + target, table + ".tenant_id"])


class Replacement(Base):
    __tablename__ = "bus_replacements"
    __table_args__ = (
        ref("trip_id", "transport_trips"),
        ref("original_id", "vehicles"),
        ref("vehicle_id", "vehicles"),
        ref("original_driver_id", "role_profiles"),
        ref("driver_id", "role_profiles"),
        ref("staff_id", "role_profiles"),
        sa.UniqueConstraint("trip_id", "tenant_id", name="bus_replacements_trip_id_tenant_id_key"),
        sa.CheckConstraint("original_id<>vehicle_id", name="vehicle"),
    )
    trip_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    original_id: Mapped[str] = mapped_column(sa.String(128))
    original_driver_id: Mapped[str | None] = mapped_column(sa.String(128))
    vehicle_id: Mapped[str] = mapped_column(sa.String(128))
    driver_id: Mapped[str] = mapped_column(sa.String(128))
    staff_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Transfer(Base):
    __tablename__ = "bus_transfers"
    __table_args__ = (
        ref("trip_id", "bus_replacements", "trip_id"),
        ref("learner_id", "learners"),
        ref("staff_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "client_id", name="bus_transfers_tenant_id_client_id_key"),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "learner_id", name="bus_transfers_tenant_id_trip_id_learner_id_key"
        ),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    staff_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
