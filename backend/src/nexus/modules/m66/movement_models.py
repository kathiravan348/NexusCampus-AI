"""M66 trip movement and missing-learner SQLAlchemy mappings (NEX-834)."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class TripMovementSetting(Base):
    __tablename__ = "trip_movement_settings"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["updated_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.CheckConstraint("missing_alert_minutes BETWEEN 5 AND 120", name="rule_1"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    trip_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    missing_alert_minutes: Mapped[int] = mapped_column(sa.Integer())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class TripMovement(Base):
    __tablename__ = "trip_movements"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["accompanying_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_movements_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_movements_client"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name="rule_1"),
        sa.CheckConstraint(
            "kind IN ('not_travelling','joined','handed_over','hospital','returned')",
            name="rule_2",
        ),
        sa.CheckConstraint(
            "collector_kind IS NULL OR collector_kind IN ('guardian','authorised_person','self')",
            name="rule_3",
        ),
        sa.CheckConstraint(
            "verification IS NULL OR verification IN ('photo_id','password','known_to_staff','pin','self_confirmed')",
            name="rule_4",
        ),
        sa.CheckConstraint(
            "(kind = 'handed_over') = (collector_kind IS NOT NULL AND verification IS NOT NULL)",
            name="rule_5",
        ),
        sa.CheckConstraint(
            "kind <> 'handed_over' OR (person_kind = 'learner' "
            "AND ((collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)) "
            "AND ((collector_kind = 'self') = (verification = 'self_confirmed')))",
            name="rule_6",
        ),
        sa.CheckConstraint("kind = 'handed_over' OR collector_ref_id IS NULL", name="rule_7"),
        sa.CheckConstraint("(kind = 'hospital') = (accompanying_staff_profile_id IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint("kind <> 'hospital' OR person_kind = 'learner'", name="rule_9"),
        sa.CheckConstraint(f"device_id IS NULL OR {_label('device_id', 128)}", name="rule_10"),
        sa.Index("ix_trip_movements_trip_ver", "tenant_id", "trip_id", "trip_version", "recorded_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    collector_kind: Mapped[str | None] = mapped_column(sa.Text())
    collector_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    verification: Mapped[str | None] = mapped_column(sa.Text())
    accompanying_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripMissingCase(Base):
    __tablename__ = "trip_missing_cases"
    __table_args__ = (
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["last_confirmed_checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["opened_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["last_confirmed_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_missing_cases_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_missing_cases_client"),
        sa.CheckConstraint("person_kind IN ('learner','staff','helper')", name="rule_1"),
        sa.CheckConstraint(
            "(last_confirmed_checkpoint_id IS NULL) = (last_confirmed_at IS NULL)",
            name="rule_2",
        ),
        sa.CheckConstraint(f"device_id IS NULL OR {_label('device_id', 128)}", name="rule_3"),
        sa.Index("ix_trip_missing_cases_trip_ver", "tenant_id", "trip_id", "trip_version", "opened_at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(128))
    opened_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    opened_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    last_confirmed_checkpoint_id: Mapped[str | None] = mapped_column(sa.String(128))
    last_confirmed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    last_confirmed_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripMissingCaseAction(Base):
    __tablename__ = "trip_missing_case_actions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["case_id", "tenant_id"], ["trip_missing_cases.id", "trip_missing_cases.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["actor_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["emergency_event_id", "tenant_id"],
            ["emergency_events.id", "emergency_events.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_missing_actions_client"),
        sa.CheckConstraint(
            "kind IN ('family_call_claimed','family_call_made','emergency_linked','closed_found','closed_emergency')",
            name="rule_1",
        ),
        sa.CheckConstraint("(kind = 'closed_found') = (checkpoint_id IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint(
            "(kind IN ('emergency_linked','closed_emergency')) = (emergency_event_id IS NOT NULL)",
            name="rule_3",
        ),
        sa.CheckConstraint(f"device_id IS NULL OR {_label('device_id', 128)}", name="rule_4"),
        sa.Index("ix_trip_missing_case_actions_case", "tenant_id", "case_id", "at", "id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    case_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    actor_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    checkpoint_id: Mapped[str | None] = mapped_column(sa.String(128))
    emergency_event_id: Mapped[str | None] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class TripMessage(Base):
    """A family message about one completed count (NEX-837): one per learner and checkpoint."""

    __tablename__ = "trip_messages"
    __table_args__ = (
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "checkpoint_id", "learner_id", name="uq_trip_messages_point_learner"),
        sa.CheckConstraint("kind IN ('left','arrived','returned')", name="rule_1"),
        sa.Index("ix_trip_messages_trip", "tenant_id", "trip_id", "learner_id", "counted_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    trip_id: Mapped[str] = mapped_column(sa.String(128))
    trip_version: Mapped[int] = mapped_column(sa.Integer())
    checkpoint_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    counted_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
