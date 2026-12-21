"""M85 emergency mappings (0101)."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class EmergencyEvent(Base):
    __tablename__ = "emergency_events"
    __table_args__ = (
        _ref("campus_id", "campuses"),
        _ref("started_by_staff_profile_id", "role_profiles"),
        _ref("ended_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_emergency_events_tenant_client_id"),
        sa.UniqueConstraint("tenant_id", "ended_client_id", name="uq_emergency_events_tenant_ended_client_id"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_events_ref_tenant"),
        sa.CheckConstraint(
            "kind IN ('fire','lockdown','shelter','weather','evacuation','medical','other')",
            name="kind",
        ),
        sa.CheckConstraint("mode IN ('drill','real')", name="mode"),
        sa.CheckConstraint("status IN ('active','ended','cancelled')", name="status"),
        sa.CheckConstraint(_label("title", 200), name="title"),
        sa.CheckConstraint("(status = 'active') = (ended_at IS NULL)", name="ended_iff"),
        sa.CheckConstraint("ended_at >= started_at", name="ended_order"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.Index("ix_emergency_events_tenant_started_at", "tenant_id", "started_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.Text())
    mode: Mapped[str] = mapped_column(sa.Text())
    title: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    started_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    started_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    ended_client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    ended_device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    ended_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class EmergencyAiDraft(Base):
    __tablename__ = "emergency_ai_drafts"
    __table_args__ = (
        _ref("event_id", "emergency_events"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_ai_drafts_ref_tenant"),
        sa.CheckConstraint("kind IN ('drill_checklist','broadcast_message')", name="kind"),
        sa.CheckConstraint("ai_generated", name="generated"),
        sa.CheckConstraint(_label("text", 2000), name="text"),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND array_position(reasons, NULL) IS NULL",
            name="reasons",
        ),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="decision"),
        sa.CheckConstraint("(decision = 'pending') = (decided_by_staff_profile_id IS NULL)", name="decider_iff"),
        sa.CheckConstraint("(decision = 'pending') = (decided_at IS NULL)", name="decided_iff"),
        sa.CheckConstraint("decided_at >= created_at", name="decided_order"),
        sa.Index("ix_emergency_ai_drafts_tenant_event_id", "tenant_id", "event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    event_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.Text())
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean())
    text: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class EmergencyBroadcast(Base):
    __tablename__ = "emergency_broadcasts"
    __table_args__ = (
        _ref("event_id", "emergency_events"),
        _ref("ai_draft_id", "emergency_ai_drafts"),
        _ref("sent_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_broadcasts_ref_tenant"),
        sa.CheckConstraint(
            "cardinality(channels) BETWEEN 1 AND 4 AND channels <@ "
            "ARRAY['push','sms','email','panel'] AND array_position(channels, NULL) IS NULL",
            name="channels",
        ),
        sa.CheckConstraint(
            "cardinality(audiences) BETWEEN 1 AND 4 AND audiences <@ "
            "ARRAY['staff','guardians','learners','visitors'] AND array_position(audiences, NULL) IS "
            "NULL",
            name="audiences",
        ),
        sa.CheckConstraint(_label("message", 500), name="message"),
        sa.CheckConstraint("queued >= 0 AND delivered >= 0 AND failed >= 0", name="counts"),
        sa.Index("ix_emergency_broadcasts_tenant_event_id", "tenant_id", "event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    event_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    channels: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    audiences: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    message: Mapped[str] = mapped_column(sa.Text())
    ai_draft_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    sent_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    sent_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    queued: Mapped[int] = mapped_column(sa.Integer())
    delivered: Mapped[int] = mapped_column(sa.Integer())
    failed: Mapped[int] = mapped_column(sa.Integer())


class MusterEntry(Base):
    __tablename__ = "muster_entries"
    __table_args__ = (
        _ref("event_id", "emergency_events"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_muster_entries_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_muster_entries_tenant_client_id"),
        sa.CheckConstraint("person_kind IN ('learner','staff','visitor')", name="person_kind"),
        sa.CheckConstraint("status IN ('safe','missing','injured','off_site','released')", name="status"),
        sa.CheckConstraint(_label("assembly_point", 60), name="assembly_point"),
        sa.Index("ix_muster_entries_tenant_event_id", "tenant_id", "event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    event_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    person_kind: Mapped[str] = mapped_column(sa.Text())
    person_ref_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    status: Mapped[str] = mapped_column(sa.Text())
    assembly_point: Mapped[str | None] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class Reunification(Base):
    __tablename__ = "reunifications"
    __table_args__ = (
        _ref("event_id", "emergency_events"),
        _ref("learner_id", "learners"),
        _ref("recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_reunifications_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_reunifications_tenant_client_id"),
        sa.UniqueConstraint("tenant_id", "event_id", "learner_id", name="uq_reunifications_tenant_event_learner"),
        sa.CheckConstraint(
            "collector_kind IN ('guardian','authorised_person','staff','transport')",
            name="collector_kind",
        ),
        sa.CheckConstraint(
            "(collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)",
            name="collector_iff",
        ),
        sa.CheckConstraint("verification IN ('photo_id','password','known_to_staff','pin')", name="verification"),
        sa.Index("ix_reunifications_tenant_event_id", "tenant_id", "event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    event_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    collector_kind: Mapped[str] = mapped_column(sa.Text())
    collector_ref_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    verification: Mapped[str] = mapped_column(sa.Text())
    released_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))


class CrisisLogEntry(Base):
    __tablename__ = "crisis_log_entries"
    __table_args__ = (
        _ref("event_id", "emergency_events"),
        _ref("author_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_crisis_log_entries_ref_tenant"),
        sa.CheckConstraint("kind IN ('decision','update','action')", name="kind"),
        sa.CheckConstraint("m87_valid_ciphertext(text)", name="text_sealed"),
        sa.Index("ix_crisis_log_entries_tenant_event_id", "tenant_id", "event_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), index=True)
    event_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.Text())
    text: Mapped[str] = mapped_column(sa.Text())
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    author_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
