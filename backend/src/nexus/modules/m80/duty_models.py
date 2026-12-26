"""An immutable snapshot per change, ordered by device version."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m73.models import Row, _ref


class Duty(Row, Base):
    __tablename__ = "reader_duties"
    __table_args__ = (
        _ref("device_id", "iot_devices"),
        _ref("actor_id", "role_profiles"),
        _ref("admin_id", "role_profiles"),
        _ref("holder_id", "role_profiles"),
        _ref("link_id", "attendance_reader_links"),
        sa.UniqueConstraint("tenant_id", "device_id", "version", name="uq_reader_version"),
        sa.CheckConstraint("version>0", name="version"),
        sa.CheckConstraint(
            "(action IN ('missed','wrong') AND link_id IS NOT NULL AND day IS NOT NULL)"
            " OR (action IN ('assign','handover','takeover') AND link_id IS NULL AND day IS NULL)",
            name="action",
        ),
    )
    device_id: Mapped[str] = mapped_column(sa.String(128))
    version: Mapped[int]
    actor_id: Mapped[str] = mapped_column(sa.String(128))
    admin_id: Mapped[str] = mapped_column(sa.String(128))
    holder_id: Mapped[str] = mapped_column(sa.String(128))
    backups: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.String(128)))
    action: Mapped[str] = mapped_column(sa.String(16))
    link_id: Mapped[str | None] = mapped_column(sa.String(128))
    day: Mapped[date | None]
    changed_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
