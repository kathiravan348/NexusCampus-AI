"""Dedicated device assignments. No door log is joined into attendance."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m73.models import Row, _ref


class ReaderLink(Row, Base):
    __tablename__ = "attendance_reader_links"
    __table_args__ = (
        _ref("device_id", "iot_devices"),
        _ref("profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_reader_link"),
        sa.UniqueConstraint("tenant_id", "device_id", "machine_code", "starts_on", name="uq_reader_code"),
        sa.CheckConstraint("ends_on>=starts_on", name="dates"),
        sa.CheckConstraint("machine_code ~ '^[A-Za-z0-9_-]{1,64}$'", name="code"),
    )
    device_id: Mapped[str] = mapped_column(sa.String(128))
    profile_id: Mapped[str] = mapped_column(sa.String(128))
    machine_code: Mapped[str] = mapped_column(sa.String(64))
    starts_on: Mapped[date]
    ends_on: Mapped[date]
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class ReaderScan(Row, Base):
    __tablename__ = "attendance_reader_scans"
    __table_args__ = (
        _ref("device_id", "iot_devices"),
        _ref("link_id", "attendance_reader_links"),
        sa.UniqueConstraint("tenant_id", "device_id", "reference", name="uq_reader_scan"),
        sa.CheckConstraint("direction IN ('in','out')", name="direction"),
    )
    device_id: Mapped[str] = mapped_column(sa.String(128))
    link_id: Mapped[str] = mapped_column(sa.String(128))
    reference: Mapped[str] = mapped_column(sa.String(64))
    direction: Mapped[str] = mapped_column(sa.String(3))
    scanned_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
