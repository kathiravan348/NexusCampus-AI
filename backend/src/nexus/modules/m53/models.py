"""M53 hostel mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class HostelBlock(Base):
    __tablename__ = "hostel_blocks"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_hostel_blocks_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="rule_1"),
        sa.CheckConstraint("gender IN ('male','female','mixed')", name="rule_2"),
        sa.Index("ix_hostel_blocks_tenant_campus_id", "tenant_id", "campus_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    gender: Mapped[str] = mapped_column(sa.Text())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class HostelBlockWarden(Base):
    __tablename__ = "hostel_block_wardens"
    __table_args__ = (
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id", "block_id", "staff_profile_id", name="uq_hostel_block_wardens_block_id_staff_profile_id"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 4", name="rule_1"),
        sa.Index("ix_hostel_block_wardens_tenant_block_id", "tenant_id", "block_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    block_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class HostelRoom(Base):
    __tablename__ = "hostel_rooms"
    __table_args__ = (
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_hostel_rooms_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "block_id", "number", name="uq_hostel_rooms_block_id_number"),
        sa.CheckConstraint(_label("number", 20), name="rule_1"),
        sa.CheckConstraint("floor BETWEEN -2 AND 50", name="rule_2"),
        sa.CheckConstraint("beds BETWEEN 1 AND 12", name="rule_3"),
        sa.Index("ix_hostel_rooms_tenant_block_id", "tenant_id", "block_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    block_id: Mapped[str] = mapped_column(sa.String(128))
    number: Mapped[str] = mapped_column(sa.Text())
    floor: Mapped[int] = mapped_column(sa.Integer())
    beds: Mapped[int] = mapped_column(sa.Integer())
    accessible: Mapped[bool] = mapped_column(sa.Boolean())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class BedAllocation(Base):
    __tablename__ = "bed_allocations"
    __table_args__ = (
        sa.ForeignKeyConstraint(["room_id", "tenant_id"], ["hostel_rooms.id", "hostel_rooms.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["allocated_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_bed_allocations_ref_tenant"),
        sa.CheckConstraint("bed_number BETWEEN 1 AND 12", name="rule_1"),
        sa.CheckConstraint("to_date >= from_date", name="rule_2"),
        sa.CheckConstraint("status IN ('active','ended')", name="rule_3"),
        sa.CheckConstraint("(status = 'ended') = (ended_reason IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint(_label("ended_reason", 200), name="rule_5"),
        sa.Index("ix_bed_allocations_tenant_room_id", "tenant_id", "room_id"),
        sa.Index("ix_bed_allocations_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index(
            "uq_bed_allocations_active_learner_id",
            "tenant_id",
            "learner_id",
            unique=True,
            postgresql_where=sa.text("status = 'active'"),
        ),
        sa.Index(
            "uq_bed_allocations_active_room_id_bed_number",
            "tenant_id",
            "room_id",
            "bed_number",
            unique=True,
            postgresql_where=sa.text("status = 'active'"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    room_id: Mapped[str] = mapped_column(sa.String(128))
    bed_number: Mapped[int] = mapped_column(sa.Integer())
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    from_date: Mapped[date] = mapped_column(sa.Date())
    to_date: Mapped[date | None] = mapped_column(sa.Date())
    status: Mapped[str] = mapped_column(sa.Text())
    ended_reason: Mapped[str | None] = mapped_column(sa.Text())
    allocated_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class RollCall(Base):
    __tablename__ = "roll_calls"
    __table_args__ = (
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["taken_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_roll_calls_client_id"),
        sa.CheckConstraint("kind IN ('night','morning','other')", name="rule_1"),
        sa.CheckConstraint("id = client_id::text", name="rule_2"),
        sa.Index("ix_roll_calls_tenant_block_id", "tenant_id", "block_id"),
        sa.Index("ix_roll_calls_tenant_taken_at", "tenant_id", "taken_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    block_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    taken_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    taken_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class RollCallMark(Base):
    __tablename__ = "roll_call_marks"
    __table_args__ = (
        sa.ForeignKeyConstraint(["roll_call_id", "tenant_id"], ["roll_calls.id", "roll_calls.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_roll_call_marks_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_roll_call_marks_client_id"),
        sa.CheckConstraint("status IN ('present','absent','on_leave','sick_bay')", name="rule_1"),
        sa.Index("ix_roll_call_marks_tenant_roll_call_id_at", "tenant_id", "roll_call_id", "at"),
        sa.Index("ix_roll_call_marks_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    roll_call_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class OutPass(Base):
    __tablename__ = "out_passes"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_out_passes_ref_tenant"),
        sa.CheckConstraint("m87_valid_ciphertext(reason)", name="rule_1"),
        sa.CheckConstraint("return_by > leave_at AND return_by <= leave_at + interval '720 hours'", name="rule_2"),
        sa.CheckConstraint("collector_kind IN ('guardian','authorised_person','staff','transport')", name="rule_3"),
        sa.CheckConstraint(
            "(collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)", name="rule_4"
        ),
        sa.CheckConstraint("status IN ('requested','approved','rejected','out','returned','overdue')", name="rule_5"),
        sa.CheckConstraint("(status <> 'requested') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("(status <> 'requested') = (decided_at IS NOT NULL)", name="rule_7"),
        sa.CheckConstraint("(status IN ('out','returned','overdue')) = (left_at IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint("(status = 'returned') = (returned_at IS NOT NULL)", name="rule_9"),
        sa.CheckConstraint("returned_at >= left_at", name="rule_10"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_11"),
        sa.Index("ix_out_passes_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_out_passes_tenant_leave_at", "tenant_id", "leave_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    reason: Mapped[str] = mapped_column(sa.Text())
    leave_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    return_by: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    collector_kind: Mapped[str] = mapped_column(sa.Text())
    collector_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    guardian_approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    returned_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class MessSubscription(Base):
    __tablename__ = "mess_subscriptions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mess_subscriptions_ref_tenant"),
        sa.CheckConstraint(
            "cardinality(services) BETWEEN 1 AND 4 AND services <@ ARRAY['breakfast','lunch','snack','dinner'] "
            "AND array_ndims(services) = 1 AND array_lower(services, 1) = 1 AND m54_unique_tags(services)",
            name="rule_1",
        ),
        sa.CheckConstraint(
            "cardinality(diet_tags) BETWEEN 0 AND 6 AND diet_tags <@ ARRAY['vegetarian','vegan','halal',"
            "'kosher','jain','no_onion_garlic'] AND m54_unique_tags(diet_tags) "
            "AND (cardinality(diet_tags) = 0 OR (array_ndims(diet_tags) = 1 AND array_lower(diet_tags, 1) = 1))",
            name="rule_2",
        ),
        sa.CheckConstraint("to_date >= from_date", name="rule_3"),
        sa.Index("ix_mess_subscriptions_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_mess_subscriptions_tenant_block_id", "tenant_id", "block_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    block_id: Mapped[str] = mapped_column(sa.String(128))
    services: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    from_date: Mapped[date] = mapped_column(sa.Date())
    to_date: Mapped[date] = mapped_column(sa.Date())
    diet_tags: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))


class AllocationSuggestion(Base):
    __tablename__ = "allocation_suggestions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_allocation_suggestions_ref_tenant"),
        sa.CheckConstraint("m53_valid_proposals(proposals)", name="rule_1"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_2"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_3"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_6"),
        sa.Index("ix_allocation_suggestions_tenant_block_id", "tenant_id", "block_id"),
        sa.Index("ix_allocation_suggestions_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    block_id: Mapped[str] = mapped_column(sa.String(128))
    proposals: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
