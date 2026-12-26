"""M92 mappings (revision 0203, D347). `access` is the sealed address and sign-in of a recorder; no other column
says how to reach one, and none holds a picture."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

PROTOCOLS = ("onvif", "rtsp")
PLACES = ("entrance", "corridor", "outdoor", "hall", "classroom", "vehicle")
_at = sa.DateTime(timezone=True)


class Placed(Row):
    institution_id: Mapped[str] = mapped_column(sa.String(128))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    active: Mapped[bool] = mapped_column(sa.Boolean())
    created_at: Mapped[datetime] = mapped_column(_at)


class CameraRecorder(Placed, Base):
    __tablename__ = "camera_recorders"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_camera_recorders_ref_tenant"),
        sa.CheckConstraint(_label("name", 100), name="name"),
        sa.CheckConstraint(_one_of("protocol", PROTOCOLS), name="protocol"),
        sa.CheckConstraint("access IS NULL OR m87_valid_ciphertext(access)", name="access_sealed"),
        sa.Index("ix_camera_recorders_tenant", "tenant_id", "created_at"),
    )

    protocol: Mapped[str] = mapped_column(sa.String(8))
    access: Mapped[str | None] = mapped_column(sa.Text())

    @property
    def access_saved(self) -> bool:
        return self.access is not None


class Camera(Placed, Base):
    __tablename__ = "cameras"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        _ref("recorder_id", "camera_recorders"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_cameras_ref_tenant"),
        sa.CheckConstraint(_label("name", 100), name="name"),
        sa.CheckConstraint("channel BETWEEN 1 AND 512", name="channel"),
        sa.CheckConstraint(_one_of("place_kind", PLACES), name="place_kind"),
        sa.CheckConstraint("(place_kind IN ('classroom', 'vehicle')) = (place_id IS NOT NULL)", name="place_id"),
        sa.Index("ix_cameras_tenant", "tenant_id", "recorder_id", "channel"),
        sa.Index("uq_cameras_live_channel", "recorder_id", "channel", unique=True, postgresql_where=sa.text("active")),
    )

    recorder_id: Mapped[str] = mapped_column(sa.String(128))
    channel: Mapped[int] = mapped_column(sa.Integer())
    place_kind: Mapped[str] = mapped_column(sa.String(16))
    #: A room (M16) or a vehicle (M52), as `place_kind` says; checked when the camera is added.
    place_id: Mapped[str | None] = mapped_column(sa.String(128))
