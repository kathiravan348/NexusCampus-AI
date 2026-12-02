"""SQLAlchemy mappings for migration 0050_early_years (M37, NEX-288). No medication, health or biometric column
exists by design; day summaries are always labelled AI."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
UUID_SQL = (
    "'^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
    "|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$'"
)


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _offline(table: str) -> tuple[Any, ...]:
    """Constraints of an offline (L2) capture: `clientId` unique per tenant, the recording staff profile."""
    return (
        UniqueConstraint("tenant_id", "client_id", name=f"uq_{table}_client"),
        CheckConstraint(f"client_id ~ {UUID_SQL}", name="client_id_valid"),
        CheckConstraint("device_id IS NULL OR length(device_id) BETWEEN 1 AND 128", name="device_id_valid"),
        _fk("recorded_by_staff_profile_id", "role_profiles"),
    )


def _ids() -> Mapped[list[str]]:
    return mapped_column(ARRAY(String(ID_LENGTH)))


class EarlyYearsRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class OfflineCapture:
    """Captured on a carer's phone and replayed through the outbox with its `clientId`."""

    client_id: Mapped[str] = mapped_column(String(36))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class DiaryEntry(EarlyYearsRow, OfflineCapture, Base):
    """A moment of a child's day. `note` is personal data (V-7): never logged or audited."""

    __tablename__ = "diary_entries"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _ref("diary_entries"),
        *_offline("diary_entries"),
        CheckConstraint("kind IN ('meal', 'drink', 'nap', 'nappy', 'toilet', 'activity', 'note')", name="kind_valid"),
        CheckConstraint(
            "(kind IN ('meal', 'drink')) = (amount IS NOT NULL) AND "
            "(amount IS NULL OR amount IN ('none', 'some', 'most', 'all'))",
            name="amount_valid",
        ),
        CheckConstraint(
            "(kind = 'nap') = (nap_ended_at IS NOT NULL) AND (nap_ended_at IS NULL OR nap_ended_at > occurred_at)",
            name="nap_ended_at_valid",
        ),
        CheckConstraint(
            "(kind = 'nappy') = (nappy_state IS NOT NULL) AND "
            "(nappy_state IS NULL OR nappy_state IN ('wet', 'dirty', 'dry'))",
            name="nappy_state_valid",
        ),
        CheckConstraint("note IS NULL OR (note = btrim(note) AND length(note) <= 500)", name="note_valid"),
        CheckConstraint("request_key IS NULL OR length(request_key) BETWEEN 1 AND 255", name="request_key_valid"),
        Index("ix_diary_entries_learner_date", "learner_id", "date"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    amount: Mapped[str | None] = mapped_column(String(8))
    nap_ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    nappy_state: Mapped[str | None] = mapped_column(String(8))
    note: Mapped[str | None] = mapped_column(Text())
    shared_with_family: Mapped[bool] = mapped_column(Boolean())
    date: Mapped[date] = mapped_column(Date())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Server-only: the `Idempotency-Key` the entry was recorded with (replays match the tenant's `client_id`).
    request_key: Mapped[str | None] = mapped_column(String(255))


class Observation(EarlyYearsRow, OfflineCapture, Base):
    """`text` is personal data (V-7); families read shared observations with the other children's ids removed."""

    __tablename__ = "observations"
    __table_args__ = (
        _ref("observations"),
        *_offline("observations"),
        CheckConstraint("cardinality(learner_ids) >= 1 AND m29_ids_valid(learner_ids, 10)", name="learner_ids_valid"),
        CheckConstraint("text = btrim(text) AND length(text) BETWEEN 1 AND 4000", name="text_valid"),
        CheckConstraint("m29_ids_valid(milestone_outcome_ids, 10)", name="milestone_outcome_ids_valid"),
        CheckConstraint("m29_ids_valid(ai_suggested_outcome_ids, 10)", name="ai_suggested_outcome_ids_valid"),
        CheckConstraint("m29_ids_valid(media_item_ids, 10)", name="media_item_ids_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_observations_learners", "learner_ids", postgresql_using="gin"),
    )
    learner_ids: Mapped[list[str]] = _ids()
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    text: Mapped[str] = mapped_column(Text())
    milestone_outcome_ids: Mapped[list[str]] = _ids()
    ai_suggested_outcome_ids: Mapped[list[str]] = _ids()
    media_item_ids: Mapped[list[str]] = _ids()
    shared_with_family: Mapped[bool] = mapped_column(Boolean())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class MilestoneProgress(EarlyYearsRow, Base):
    """One learner's progress on one M29 outcome; `id` is server-only (the contract has none)."""

    __tablename__ = "milestone_progress"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("outcome_id", "outcomes"),
        _fk("assessed_by_staff_profile_id", "role_profiles"),
        _ref("milestone_progress"),
        UniqueConstraint("learner_id", "outcome_id", name="uq_milestone_progress_learner_outcome"),
        CheckConstraint("status IN ('not_yet', 'emerging', 'achieved')", name="status_valid"),
        CheckConstraint("(status = 'achieved') = (achieved_on IS NOT NULL)", name="achieved_on_valid"),
        CheckConstraint("m29_ids_valid(evidence_observation_ids, 20)", name="evidence_valid"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    outcome_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    achieved_on: Mapped[date | None] = mapped_column(Date())
    evidence_observation_ids: Mapped[list[str]] = _ids()
    assessed_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PickupCheck(EarlyYearsRow, OfflineCapture, Base):
    """Drop-off or pick-up confirmed by a person; `refused_reason` is restricted (it may reveal a court order)."""

    __tablename__ = "pickup_checks"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _ref("pickup_checks"),
        *_offline("pickup_checks"),
        CheckConstraint("kind IN ('drop_off', 'pick_up')", name="kind_valid"),
        CheckConstraint(
            "collector_kind IN ('guardian', 'authorised_person', 'staff', 'transport')", name="collector_kind_valid"
        ),
        CheckConstraint(
            "(collector_kind IN ('guardian', 'authorised_person')) = (collector_ref_id IS NOT NULL)",
            name="collector_ref_valid",
        ),
        CheckConstraint("verification IN ('photo_id', 'password', 'known_to_staff', 'pin')", name="verification_valid"),
        CheckConstraint("outcome IN ('released', 'refused')", name="outcome_valid"),
        CheckConstraint(
            "(outcome = 'refused') = (refused_reason IS NOT NULL) AND (refused_reason IS NULL OR "
            "(refused_reason = btrim(refused_reason) AND length(refused_reason) BETWEEN 1 AND 300))",
            name="refused_reason_valid",
        ),
        Index("ix_pickup_checks_learner_date", "learner_id", "date"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    date: Mapped[date] = mapped_column(Date())
    kind: Mapped[str] = mapped_column(String(16))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    collector_kind: Mapped[str] = mapped_column(String(24))
    collector_ref_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    verification: Mapped[str] = mapped_column(String(16))
    outcome: Mapped[str] = mapped_column(String(16))
    refused_reason: Mapped[str | None] = mapped_column(String(300))


class RatioSnapshot(EarlyYearsRow, Base):
    """Children and staff present in a class group at one time; `id` is server-only (the contract has none)."""

    __tablename__ = "ratio_snapshots"
    __table_args__ = (
        _fk("class_group_id", "class_groups"),
        _ref("ratio_snapshots"),
        UniqueConstraint("class_group_id", "at", name="uq_ratio_snapshots_group_at"),
        CheckConstraint("children_present >= 0 AND staff_present >= 0", name="counts_valid"),
        CheckConstraint("max_children_per_staff BETWEEN 1 AND 30", name="max_children_valid"),
        CheckConstraint(
            "within_ratio = (children_present::bigint <= staff_present::bigint * max_children_per_staff)",
            name="within_ratio_valid",
        ),
    )
    class_group_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    children_present: Mapped[int] = mapped_column(Integer())
    staff_present: Mapped[int] = mapped_column(Integer())
    max_children_per_staff: Mapped[int] = mapped_column(Integer())
    within_ratio: Mapped[bool] = mapped_column(Boolean())


class DaySummary(EarlyYearsRow, Base):
    """An AI summary of a child's day (always labelled AI); families read it only after a person sends it."""

    __tablename__ = "day_summaries"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("sent_by_staff_profile_id", "role_profiles"),
        _ref("day_summaries"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint(f"tier IN {TIERS}", name="tier_valid"),
        CheckConstraint("length(locale) BETWEEN 2 AND 35", name="locale_valid"),
        CheckConstraint("text = btrim(text) AND length(text) BETWEEN 1 AND 3000", name="text_valid"),
        CheckConstraint(
            "jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) BETWEEN 1 AND 20", name="sources_valid"
        ),
        CheckConstraint("status IN ('draft', 'sent')", name="status_valid"),
        CheckConstraint(
            "(status = 'sent') = (sent_by_staff_profile_id IS NOT NULL) AND (status = 'sent') = (sent_at IS NOT NULL)",
            name="sent_valid",
        ),
        Index("ix_day_summaries_learner_date", "learner_id", "date"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    date: Mapped[date] = mapped_column(Date())
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    locale: Mapped[str] = mapped_column(String(35))
    text: Mapped[str] = mapped_column(Text())
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(String(16))
    sent_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
