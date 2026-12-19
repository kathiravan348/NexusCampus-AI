"""M64 activities mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class CampusEvent(Base):
    __tablename__ = "campus_events"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["created_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_campus_events_ref_tenant"),
        sa.CheckConstraint(_label("title", 200), name="rule_1"),
        sa.CheckConstraint("kind IN ('academic','cultural','sports','community','open_day','other')", name="rule_2"),
        sa.CheckConstraint("ends_at > starts_at", name="rule_3"),
        sa.CheckConstraint(_label("venue", 100), name="rule_4"),
        sa.CheckConstraint(
            "cardinality(audiences) BETWEEN 1 AND 5 AND audiences <@ "
            "ARRAY['learners','staff','guardians','alumni','public'] AND array_ndims(audiences) = 1 "
            "AND array_lower(audiences, 1) = 1 AND m54_unique_tags(audiences)",
            name="rule_5",
        ),
        sa.CheckConstraint("capacity BETWEEN 1 AND 100000", name="rule_6"),
        sa.CheckConstraint("ticket_price BETWEEN 0 AND 9007199254740991", name="rule_7"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_8"),
        sa.CheckConstraint("(ticket_price IS NULL) = (currency IS NULL)", name="rule_9"),
        sa.CheckConstraint("status IN ('draft','published','cancelled','completed')", name="rule_10"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_11"),
        sa.Index("ix_campus_events_tenant_starts_at", "tenant_id", "starts_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    campus_id: Mapped[str | None] = mapped_column(sa.String(128))
    title: Mapped[str] = mapped_column(sa.Text())
    kind: Mapped[str] = mapped_column(sa.Text())
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    venue: Mapped[str] = mapped_column(sa.Text())
    audiences: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    capacity: Mapped[int | None] = mapped_column(sa.Integer())
    ticket_price: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Club(Base):
    __tablename__ = "clubs"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_clubs_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="rule_1"),
        sa.CheckConstraint(_label("category", 40), name="rule_2"),
        sa.CheckConstraint(_label("meeting_pattern", 100), name="rule_3"),
        sa.CheckConstraint("max_members BETWEEN 1 AND 500", name="rule_4"),
        sa.Index("ix_clubs_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    name: Mapped[str] = mapped_column(sa.Text())
    category: Mapped[str] = mapped_column(sa.Text())
    meeting_pattern: Mapped[str | None] = mapped_column(sa.Text())
    max_members: Mapped[int | None] = mapped_column(sa.Integer())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class ClubLeader(Base):
    __tablename__ = "club_leaders"
    __table_args__ = (
        sa.ForeignKeyConstraint(["club_id", "tenant_id"], ["clubs.id", "clubs.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "club_id", "staff_profile_id", name="uq_club_leaders_staff"),
        sa.CheckConstraint("position BETWEEN 0 AND 4", name="rule_1"),
        sa.Index("ix_club_leaders_tenant_club_id", "tenant_id", "club_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    club_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class ClubMembership(Base):
    __tablename__ = "club_memberships"
    __table_args__ = (
        sa.ForeignKeyConstraint(["club_id", "tenant_id"], ["clubs.id", "clubs.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_club_memberships_ref_tenant"),
        sa.CheckConstraint("role IN ('member','captain','secretary')", name="rule_1"),
        sa.CheckConstraint("left_on >= joined_on", name="rule_2"),
        sa.Index("ix_club_memberships_tenant_club_id", "tenant_id", "club_id"),
        sa.Index("ix_club_memberships_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index(
            "uq_club_memberships_open",
            "tenant_id",
            "club_id",
            "learner_id",
            unique=True,
            postgresql_where=sa.text("left_on IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    club_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    role: Mapped[str] = mapped_column(sa.Text())
    joined_on: Mapped[date] = mapped_column(sa.Date())
    left_on: Mapped[date | None] = mapped_column(sa.Date())


class EventRegistration(Base):
    __tablename__ = "event_registrations"
    __table_args__ = (
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_event_registrations_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_event_registrations_wallet_entry"),
        sa.CheckConstraint("attendee_kind IN ('learner','staff','guardian','guest')", name="rule_1"),
        sa.CheckConstraint("(attendee_kind <> 'guest') = (attendee_ref_id IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("(attendee_kind = 'guest') = (guest_name IS NOT NULL)", name="rule_3"),
        sa.CheckConstraint(_label("guest_name", 200), name="rule_4"),
        sa.CheckConstraint("status IN ('registered','waitlisted','cancelled','attended','no_show')", name="rule_5"),
        sa.CheckConstraint("ticket_count BETWEEN 1 AND 10", name="rule_6"),
        sa.CheckConstraint("payment IN ('free','wallet','online')", name="rule_7"),
        sa.CheckConstraint("(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint("(payment = 'online') = (provider_reference IS NOT NULL)", name="rule_9"),
        sa.CheckConstraint(_label("provider_reference", 100), name="rule_10"),
        sa.CheckConstraint("(status = 'attended') = (checked_in_at IS NOT NULL)", name="rule_11"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_12"),
        sa.Index("ix_event_registrations_tenant_event_id", "tenant_id", "event_id"),
        sa.Index("ix_event_registrations_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    event_id: Mapped[str] = mapped_column(sa.String(128))
    attendee_kind: Mapped[str] = mapped_column(sa.Text())
    attendee_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    guest_name: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    ticket_count: Mapped[int] = mapped_column(sa.Integer())
    payment: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    provider_reference: Mapped[str | None] = mapped_column(sa.Text())
    checked_in_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class House(Base):
    __tablename__ = "houses"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_houses_ref_tenant"),
        sa.CheckConstraint(_label("name", 40), name="rule_1"),
        sa.CheckConstraint("colour COLLATE \"C\" ~ '^#[0-9A-F]{6}$'", name="rule_2"),
        sa.Index("ix_houses_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    name: Mapped[str] = mapped_column(sa.Text())
    colour: Mapped[str] = mapped_column(sa.Text())
    active: Mapped[bool] = mapped_column(sa.Boolean())


class HousePoint(Base):
    __tablename__ = "house_points"
    __table_args__ = (
        sa.ForeignKeyConstraint(["house_id", "tenant_id"], ["houses.id", "houses.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["awarded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_house_points_ref_tenant"),
        sa.CheckConstraint("points BETWEEN -500 AND 500 AND points <> 0", name="rule_1"),
        sa.CheckConstraint("m87_valid_ciphertext(reason)", name="rule_2"),
        sa.Index("ix_house_points_tenant_at", "tenant_id", "at"),
        sa.Index("ix_house_points_tenant_house_id", "tenant_id", "house_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    house_id: Mapped[str] = mapped_column(sa.String(128))
    points: Mapped[int] = mapped_column(sa.Integer())
    reason: Mapped[str] = mapped_column(sa.Text())
    learner_id: Mapped[str | None] = mapped_column(sa.String(128))
    event_id: Mapped[str | None] = mapped_column(sa.String(128))
    awarded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class EventPlanDraft(Base):
    __tablename__ = "event_plan_drafts"
    __table_args__ = (
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_event_plan_drafts_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(sections) = 'array' THEN jsonb_array_length(sections) BETWEEN 1 AND 12 "
            "ELSE false END",
            name="rule_1",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)", name="rule_2"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_3"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_6"),
        sa.Index("ix_event_plan_drafts_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    event_id: Mapped[str | None] = mapped_column(sa.String(128))
    sections: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
