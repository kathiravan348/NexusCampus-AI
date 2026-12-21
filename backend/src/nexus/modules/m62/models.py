"""M62 wellbeing records (0103)."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class SafeguardingCase(Base):
    __tablename__ = "safeguarding_cases"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("lead_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "category IN ('neglect','physical','emotional','sexual','online','self_harm','other')", name="category"
        ),
        sa.CheckConstraint("level IN ('concern','early_help','referral','statutory')", name="level"),
        sa.CheckConstraint("status IN ('open','monitoring','closed')", name="status"),
        sa.CheckConstraint("(status = 'closed') = (closed_at IS NOT NULL)", name="closed_iff"),
        sa.CheckConstraint("closed_at >= opened_at", name="closed_order"),
        sa.CheckConstraint("external_reference_last4 ~ '^[A-Za-z0-9]{4}$'", name="reference"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_safeguarding_cases_ref_tenant"),
        sa.Index("ix_safeguarding_cases_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_safeguarding_cases_tenant_opened_at", "tenant_id", "opened_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    category: Mapped[str] = mapped_column(sa.Text())
    level: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    lead_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    opened_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    external_reference_last4: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class BehaviourPoint(Base):
    __tablename__ = "behaviour_points"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("awarded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "(kind = 'positive' AND points BETWEEN 1 AND 50) OR (kind = 'negative' AND points BETWEEN -50 AND -1)",
            name="kind_points",
        ),
        sa.CheckConstraint("char_length(category) BETWEEN 1 AND 60 AND btrim(category) <> ''", name="category"),
        sa.CheckConstraint("m87_valid_ciphertext(note)", name="note_sealed"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_points_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_behaviour_points_tenant_client_id"),
        sa.Index("ix_behaviour_points_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_behaviour_points_tenant_awarded_at", "tenant_id", "awarded_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    category: Mapped[str] = mapped_column(sa.Text())
    points: Mapped[int] = mapped_column(sa.Integer())
    awarded_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    awarded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    note: Mapped[str | None] = mapped_column(sa.Text())
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class BehaviourIncident(Base):
    __tablename__ = "behaviour_incidents"
    __table_args__ = (
        _ref("escalated_case_id", "safeguarding_cases"),
        _ref("reported_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("severity IN ('low','medium','high')", name="severity"),
        sa.CheckConstraint("severity <> 'high' OR guardian_notified_at IS NOT NULL", name="notice"),
        sa.CheckConstraint("m87_valid_ciphertext(place)", name="place_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(narrative)", name="narrative_sealed"),
        sa.CheckConstraint("m87_valid_ciphertext(action_taken)", name="action_taken_sealed"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_incidents_ref_tenant"),
        sa.Index("ix_behaviour_incidents_tenant_occurred_at", "tenant_id", "occurred_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    occurred_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    place: Mapped[str] = mapped_column(sa.Text())
    severity: Mapped[str] = mapped_column(sa.Text())
    narrative: Mapped[str] = mapped_column(sa.Text())
    action_taken: Mapped[str | None] = mapped_column(sa.Text())
    guardian_notified_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    escalated_case_id: Mapped[str | None] = mapped_column(sa.String(128))
    reported_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class BehaviourIncidentLearner(Base):
    __tablename__ = "behaviour_incident_learners"
    __table_args__ = (
        _ref("incident_id", "behaviour_incidents"),
        _ref("learner_id", "learners"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="position"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_incident_learners_ref_tenant"),
        sa.UniqueConstraint("incident_id", "learner_id", name="uq_behaviour_incident_learners_incident_id_learner_id"),
        sa.UniqueConstraint("incident_id", "position", name="uq_behaviour_incident_learners_incident_id_position"),
        sa.Index("ix_behaviour_incident_learners_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_behaviour_incident_learners_tenant_incident_id", "tenant_id", "incident_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    incident_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    position: Mapped[int] = mapped_column(sa.Integer())


class CounsellingSession(Base):
    __tablename__ = "counselling_sessions"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("counsellor_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("duration_minutes BETWEEN 5 AND 180", name="duration"),
        sa.CheckConstraint("mode IN ('in_person','online','phone')", name="mode"),
        sa.CheckConstraint("m87_valid_ciphertext(notes)", name="notes_sealed"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_order"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_counselling_sessions_ref_tenant"),
        sa.Index("ix_counselling_sessions_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_counselling_sessions_tenant_starts_at", "tenant_id", "starts_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    counsellor_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    duration_minutes: Mapped[int] = mapped_column(sa.Integer())
    mode: Mapped[str] = mapped_column(sa.Text())
    notes: Mapped[str | None] = mapped_column(sa.Text())
    follow_up_on: Mapped[date | None] = mapped_column(sa.Date())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class SafeguardingChronologyEntry(Base):
    __tablename__ = "safeguarding_chronology_entries"
    __table_args__ = (
        _ref("case_id", "safeguarding_cases"),
        _ref("author_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("kind IN ('concern','action','meeting','referral','outcome')", name="kind"),
        sa.CheckConstraint("m87_valid_ciphertext(text)", name="text_sealed"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_safeguarding_chronology_entries_ref_tenant"),
        sa.Index("ix_safeguarding_chronology_entries_tenant_case_id", "tenant_id", "case_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    case_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    kind: Mapped[str] = mapped_column(sa.Text())
    text: Mapped[str] = mapped_column(sa.Text())
    author_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class RiskSignal(Base):
    __tablename__ = "risk_signals"
    __table_args__ = (
        _ref("learner_id", "learners"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("ai_generated", name="ai_generated"),
        sa.CheckConstraint("level IN ('watch','elevated')", name="level"),
        sa.CheckConstraint("m87_valid_ciphertext(reasons)", name="reasons_sealed"),
        sa.CheckConstraint("decision IN ('pending','acted_on','dismissed')", name="decision"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="decider_iff"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="decided_iff"),
        sa.CheckConstraint("decided_at >= created_at", name="decided_order"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_risk_signals_ref_tenant"),
        sa.Index("ix_risk_signals_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_risk_signals_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean())
    level: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[str] = mapped_column(sa.Text())
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class RiskSignalSetting(Base):
    __tablename__ = "risk_signal_settings"
    __table_args__ = (
        _ref("changed_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("NOT enabled OR pia_file_id IS NOT NULL", name="pia_required"),
        sa.CheckConstraint("pia_file_id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="pia_file_id"),
        sa.CheckConstraint("(changed_by_staff_profile_id IS NULL) = (changed_at IS NULL)", name="changed_iff"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    enabled: Mapped[bool] = mapped_column(sa.Boolean())
    pia_file_id: Mapped[str | None] = mapped_column(sa.String(128))
    changed_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    changed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class WellbeingFile(Base):
    __tablename__ = "wellbeing_files"
    __table_args__ = (
        _ref("uploaded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name="file_id"),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name="size"),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="sha256"),
        sa.CheckConstraint("purpose IN ('pia')", name="purpose"),
        sa.CheckConstraint("content_type IN ('application/pdf', 'image/jpeg', 'image/png')", name="content_type"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_wellbeing_files_ref_tenant"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    purpose: Mapped[str] = mapped_column(sa.Text())
    content_type: Mapped[str] = mapped_column(sa.Text())
    size_bytes: Mapped[int] = mapped_column(sa.Integer())
    sha256: Mapped[str] = mapped_column(sa.Text())
    object_key: Mapped[str] = mapped_column(sa.Text())
    uploaded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    completed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
