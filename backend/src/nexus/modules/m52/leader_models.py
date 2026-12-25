"""RLS-protected append-only preliminary records."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


class LeaderMark(Base):
    __tablename__ = "bus_leader_marks"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["transport_trips.id", "transport_trips.tenant_id"]),
        *(
            sa.ForeignKeyConstraint([key, "tenant_id"], ["learners.id", "learners.tenant_id"])
            for key in ("leader_id", "rider_id")
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="bus_leader_marks_tenant_id_client_id_key"),
        sa.UniqueConstraint(
            "tenant_id", "trip_id", "rider_id", "event", name="bus_leader_marks_tenant_id_trip_id_rider_id_event_key"
        ),
        sa.CheckConstraint("event IN ('boarded','alighted')", name="event"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    leader_id: Mapped[str] = mapped_column(sa.String(128))
    rider_id: Mapped[str] = mapped_column(sa.String(128))
    stop_id: Mapped[str] = mapped_column(sa.String(128))
    event: Mapped[str] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
