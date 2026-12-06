"""M91 metadata mappings. Media and export bytes stay in private object storage.

A media item's consent state is worked out on read. Captions and reflections are never logged or audited.
Storage keys and consent answer replay keys are server-only."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
FILE_NAME = r"file_name !~ '[\x01-\x1f/:\\]' AND btrim(file_name) NOT IN ('', '.', '..') AND length(file_name) <= 200"
PRODUCED = "status IN ('ready', 'expired')"


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _ids() -> Mapped[list[str]]:
    return mapped_column(ARRAY(String(ID_LENGTH)))


class MediaRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class MediaItem(MediaRow, Base):
    """A photo, video, audio or document's metadata; people are tagged by hand, never by face recognition."""

    __tablename__ = "media_items"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        _fk("uploaded_by_profile_id", "role_profiles"),
        _ref("media_items"),
        CheckConstraint("kind IN ('photo', 'video', 'audio', 'document')", name="kind_valid"),
        CheckConstraint(FILE_NAME, name="file_name_valid"),
        CheckConstraint(_text("content_type", 1, 100), name="content_type_valid"),
        CheckConstraint("size_bytes BETWEEN 1 AND 2000000000", name="size_bytes_valid"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_valid"),
        CheckConstraint("m29_ids_valid(tagged_learner_ids, 30)", name="tagged_learner_ids_valid"),
        CheckConstraint("visibility IN ('staff_only', 'tagged_families', 'class_families')", name="visibility_valid"),
        CheckConstraint("visibility = 'staff_only' OR cardinality(tagged_learner_ids) > 0", name="shared_tagged"),
        CheckConstraint(f"caption IS NULL OR caption ~ {CIPHER}", name="caption_encrypted"),
        CheckConstraint(
            f"(ai_caption_text IS NULL) = (ai_caption_tier IS NULL) "
            f"AND (ai_caption_tier IS NULL OR ai_caption_tier IN {TIERS})",
            name="ai_caption_valid",
        ),
        CheckConstraint(f"ai_caption_text IS NULL OR ai_caption_text ~ {CIPHER}", name="ai_caption_text_encrypted"),
        CheckConstraint("m29_ids_valid(outcome_ids, 10)", name="outcome_ids_valid"),
        CheckConstraint("m29_ids_valid(ai_suggested_outcome_ids, 10)", name="ai_suggested_outcome_ids_valid"),
        CheckConstraint("status IN ('active', 'archived', 'deleted')", name="status_valid"),
        CheckConstraint("length(storage_key) <= 512", name="storage_key_valid"),
        CheckConstraint("upload_state IN ('pending', 'stored')", name="upload_state_valid"),
        CheckConstraint("upload_state <> 'pending' OR storage_key IS NOT NULL", name="pending_has_key"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    file_name: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger())
    sha256: Mapped[str] = mapped_column(String(64))
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    uploaded_by_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    tagged_learner_ids: Mapped[list[str]] = _ids()
    visibility: Mapped[str] = mapped_column(String(16))
    caption: Mapped[str | None] = mapped_column(Text())
    ai_caption_text: Mapped[str | None] = mapped_column(Text())
    ai_caption_tier: Mapped[str | None] = mapped_column(String(16))
    outcome_ids: Mapped[list[str]] = _ids()
    ai_suggested_outcome_ids: Mapped[list[str]] = _ids()
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    storage_key: Mapped[str | None] = mapped_column(Text())
    upload_state: Mapped[str] = mapped_column(String(7), server_default="stored")


class LearnerMediaConsent(Base):
    """A guardian's media-sharing answer for one learner (one row per learner, no id), linked to the learner's
    `media_sharing` consent once answered."""

    __tablename__ = "learner_media_consents"
    __table_args__ = (
        PrimaryKeyConstraint("tenant_id", "learner_id"),
        _fk("learner_id", "learners"),
        _fk("consent_id", "consents"),
        CheckConstraint("status IN ('allowed', 'opted_out', 'pending')", name="status_valid"),
        CheckConstraint("(status <> 'pending') = (consent_id IS NOT NULL)", name="answered_valid"),
        CheckConstraint("m46_keys_valid(answer_keys)", name="answer_keys_valid"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(16))
    consent_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    answer_keys: Mapped[list[str]] = mapped_column(ARRAY(Text()))


class Portfolio(MediaRow, Base):
    __tablename__ = "portfolios"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _ref("portfolios"),
        CheckConstraint(_text("title", 1, 200), name="title_valid"),
        CheckConstraint("visibility IN ('learner_and_family', 'staff_only')", name="visibility_valid"),
        CheckConstraint("status IN ('open', 'archived')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        Index("ix_portfolios_learner", "learner_id"),
    )
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    visibility: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PortfolioEntry(MediaRow, Base):
    """Evidence in a portfolio: a reference to a record, or (exactly for a reflection) the learner's own text."""

    __tablename__ = "portfolio_entries"
    __table_args__ = (
        _fk("portfolio_id", "portfolios"),
        _fk("added_by_profile_id", "role_profiles"),
        _ref("portfolio_entries"),
        CheckConstraint(
            "kind IN ('media', 'observation', 'assignment_submission', 'credential', 'reflection')", name="kind_valid"
        ),
        CheckConstraint(
            "(kind = 'reflection') = (ref_id IS NULL) AND (ref_id IS NULL OR length(ref_id) > 0)", name="ref_valid"
        ),
        CheckConstraint("(kind = 'reflection') = (reflection IS NOT NULL)", name="reflection_valid"),
        CheckConstraint(f"reflection IS NULL OR reflection ~ {CIPHER}", name="reflection_encrypted"),
        CheckConstraint("m29_ids_valid(outcome_ids, 10)", name="outcome_ids_valid"),
        CheckConstraint("added_by_role IN ('learner', 'guardian', 'staff')", name="added_by_role_valid"),
        Index("ix_portfolio_entries_portfolio", "portfolio_id"),
    )
    portfolio_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(24))
    ref_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    reflection: Mapped[str | None] = mapped_column(Text())
    outcome_ids: Mapped[list[str]] = _ids()
    added_by_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    added_by_role: Mapped[str] = mapped_column(String(16))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PortfolioExport(MediaRow, Base):
    """A portable export of one learner's portfolio, fetched through a signed link."""

    __tablename__ = "portfolio_exports"
    __table_args__ = (
        _fk("portfolio_id", "portfolios"),
        _fk("requested_by_profile_id", "role_profiles"),
        _ref("portfolio_exports"),
        CheckConstraint("format IN ('pdf', 'zip')", name="format_valid"),
        CheckConstraint("status IN ('queued', 'ready', 'failed', 'expired')", name="status_valid"),
        CheckConstraint(
            f"({PRODUCED}) = (ready_at IS NOT NULL) AND ({PRODUCED}) = (expires_at IS NOT NULL)",
            name="produced_valid",
        ),
        CheckConstraint("ready_at IS NULL OR ready_at >= requested_at", name="ready_at_valid"),
        CheckConstraint(
            "expires_at IS NULL OR ready_at IS NULL OR "
            "(expires_at > ready_at AND expires_at - ready_at <= interval '7 days')",
            name="expires_at_valid",
        ),
        CheckConstraint("other_learners_excluded", name="other_learners_excluded_valid"),
        CheckConstraint("length(storage_key) <= 512", name="storage_key_valid"),
        Index("ix_portfolio_exports_portfolio", "portfolio_id"),
    )
    portfolio_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    format: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(16))
    requested_by_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    other_learners_excluded: Mapped[bool] = mapped_column(Boolean())
    storage_key: Mapped[str | None] = mapped_column(Text())
