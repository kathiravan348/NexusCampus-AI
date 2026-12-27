"""M92 mappings (revision 0203, D347). `access` is the sealed address and sign-in of a recorder; no other column
says how to reach one, and none holds a picture."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

PROTOCOLS = ("onvif", "rtsp")
PLACES = ("entrance", "corridor", "outdoor", "hall", "classroom", "vehicle")
_at = sa.DateTime(timezone=True)
#: What the sealed `access` is bound to.
FIELD = "m92.recorder.access"
_TIME = "~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'"
HEALTH = ("ok", "unreachable", "sign_in_refused")
ENDS = ("closed", "access_ended", "hours_over", "lost")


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
        sa.CheckConstraint(_one_of("health", HEALTH), name="health"),
        sa.CheckConstraint("health IS NULL OR checked_at IS NOT NULL", name="checked"),
        sa.CheckConstraint("reports <@ ARRAY['clock', 'signal', 'picture', 'recording']::varchar[]", name="reports"),
        sa.Index("ix_camera_recorders_tenant", "tenant_id", "created_at"),
    )

    protocol: Mapped[str] = mapped_column(sa.String(8))
    access: Mapped[str | None] = mapped_column(sa.Text())
    #: The last check by the worker (NEX-867); empty until there was one.
    health: Mapped[str | None] = mapped_column(sa.String(16))
    checked_at: Mapped[datetime | None] = mapped_column(_at)
    clock_offset_seconds: Mapped[int | None] = mapped_column(sa.BigInteger())
    reports: Mapped[list[str]] = mapped_column(ARRAY(sa.String(16)), server_default=sa.text("'{}'"))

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


class CameraProblem(Row, Base):
    __tablename__ = "camera_problems"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        _ref("recorder_id", "camera_recorders"),
        _ref("camera_id", "cameras"),
        sa.CheckConstraint(
            "CASE WHEN camera_id IS NULL THEN kind IN ('offline', 'sign_in', 'clock') "
            "ELSE kind IN ('offline', 'covered', 'gap') END",
            name="kind",
        ),
        sa.CheckConstraint("ended_at >= started_at", name="period"),
        sa.Index("ix_camera_problems_tenant", "tenant_id", "started_at"),
        sa.Index(
            "uq_camera_problems_open",
            "recorder_id",
            "camera_id",
            "kind",
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=sa.text("ended_at IS NULL"),
        ),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    recorder_id: Mapped[str] = mapped_column(sa.String(128))
    #: Empty: it is about the recorder itself.
    camera_id: Mapped[str | None] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.String(16))
    started_at: Mapped[datetime] = mapped_column(_at)
    ended_at: Mapped[datetime | None] = mapped_column(_at)
    told_at: Mapped[datetime | None] = mapped_column(_at)


class ClassroomRule(Row, Base):
    """The school says that its local rules allow watching classrooms (revision 0205, D349). No open row: locked."""

    __tablename__ = "camera_classroom_rules"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        sa.ForeignKeyConstraint(
            ["confirmed_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name="fk_camera_classroom_rules_confirmed_by_staff_profile_id",
        ),
        sa.CheckConstraint("length(btrim(basis)) BETWEEN 1 AND 500", name="basis"),
        sa.CheckConstraint("ended_at >= confirmed_at", name="period"),
        sa.Index("ix_camera_classroom_rules_tenant", "tenant_id", "institution_id"),
        sa.Index(
            "uq_camera_classroom_rules_open",
            "institution_id",
            unique=True,
            postgresql_where=sa.text("ended_at IS NULL"),
        ),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    #: What was checked and by whom, in the school's own words.
    basis: Mapped[str] = mapped_column(sa.Text())
    confirmed_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    confirmed_at: Mapped[datetime] = mapped_column(_at)
    ended_at: Mapped[datetime | None] = mapped_column(_at)


class CameraViewer(Row, Base):
    """One person chosen for cameras of one campus. Never changed, only ended (D349)."""

    __tablename__ = "camera_viewers"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        _ref("staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(
            ["chosen_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name="fk_camera_viewers_chosen_by_staff_profile_id",
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_camera_viewers_ref_tenant"),
        sa.CheckConstraint(
            "cardinality(camera_ids) BETWEEN 1 AND 100 AND array_position(camera_ids, NULL) IS NULL", name="cameras"
        ),
        sa.CheckConstraint(
            "cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]", name="weekdays"
        ),
        sa.CheckConstraint(
            f'start_time {_TIME} AND end_time {_TIME} AND start_time COLLATE "C" < end_time COLLATE "C"',
            name="hours",
        ),
        sa.CheckConstraint('"to" BETWEEN "from" AND "from" + 366', name="days"),
        sa.CheckConstraint("staff_profile_id <> chosen_by_staff_profile_id", name="not_self"),
        sa.CheckConstraint("ended_at >= created_at", name="ended"),
        sa.Index("ix_camera_viewers_tenant", "tenant_id", "staff_profile_id"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    camera_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.String(128)))
    #: ISO weekdays, Monday = 1.
    weekdays: Mapped[list[int]] = mapped_column(ARRAY(sa.Integer()))
    start_time: Mapped[str] = mapped_column(sa.String(5))
    end_time: Mapped[str] = mapped_column(sa.String(5))
    from_: Mapped[date] = mapped_column("from", sa.Date())
    to: Mapped[date] = mapped_column(sa.Date())
    chosen_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(_at)
    ended_at: Mapped[datetime | None] = mapped_column(_at)


class CameraViewing(Row, Base):
    """One view of one camera (revision 0206, D350). The database refuses any change after it ended."""

    __tablename__ = "camera_viewings"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        _ref("camera_id", "cameras"),
        _ref("viewer_id", "camera_viewers"),
        _ref("staff_profile_id", "role_profiles"),
        sa.CheckConstraint(_one_of("end_reason", ENDS), name="end_reason"),
        sa.CheckConstraint("(ended_at IS NULL) = (end_reason IS NULL)", name="ended"),
        sa.CheckConstraint("ended_at >= started_at AND connected_at >= started_at", name="period"),
        sa.Index("ix_camera_viewings_tenant", "tenant_id", "started_at"),
        sa.Index(
            "uq_camera_viewings_open", "staff_profile_id", unique=True, postgresql_where=sa.text("ended_at IS NULL")
        ),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    camera_id: Mapped[str] = mapped_column(sa.String(128))
    #: The choice that let the person watch.
    viewer_id: Mapped[str] = mapped_column(sa.String(128))
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    started_at: Mapped[datetime] = mapped_column(_at)
    #: Empty: no picture was shown.
    connected_at: Mapped[datetime | None] = mapped_column(_at)
    #: The last sign of life of the page.
    seen_at: Mapped[datetime | None] = mapped_column(_at)
    ended_at: Mapped[datetime | None] = mapped_column(_at)
    end_reason: Mapped[str | None] = mapped_column(sa.String(16))


class CameraIncidentCheck(Row, Base):
    """Somebody looked for an incident on the recorder (revision 0207, D351). Append-only. The incident is named, not
    linked: a refused pass is deleted when its time is over, and this stays."""

    __tablename__ = "camera_incident_checks"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("campus_id", "campuses"),
        _ref("camera_id", "cameras"),
        _ref("staff_profile_id", "role_profiles"),
        sa.CheckConstraint("incident_kind IN ('bus_sos', 'gate_refusal')", name="incident_kind"),
        sa.CheckConstraint("result IN ('found', 'not_found')", name="result"),
        sa.Index("ix_camera_incident_checks_tenant", "tenant_id", "incident_id", "checked_at"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    incident_kind: Mapped[str] = mapped_column(sa.String(16))
    incident_id: Mapped[str] = mapped_column(sa.String(128))
    camera_id: Mapped[str] = mapped_column(sa.String(128))
    result: Mapped[str] = mapped_column(sa.String(16))
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    checked_at: Mapped[datetime] = mapped_column(_at)
