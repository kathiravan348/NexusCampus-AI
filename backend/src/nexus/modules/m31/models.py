"""SQLAlchemy mappings for migration 0043_content (M31, NEX-282)."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _ids(column: str, limit: int) -> CheckConstraint:
    return CheckConstraint(f"m29_ids_valid({column}, {limit})", name=f"{column}_valid")


class ContentRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class ContentAsset(ContentRow, Base):
    __tablename__ = "content_assets"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_content_assets_ref_tenant"),
        CheckConstraint("kind IN ('image', 'video', 'audio', 'document', 'package', 'captions')", name="kind_valid"),
        CheckConstraint(
            "btrim(file_name) NOT IN ('', '.', '..') AND file_name !~ '[/:[:cntrl:]]' AND "
            "strpos(file_name, chr(92)) = 0",
            name="file_name_valid",
        ),
        CheckConstraint("length(btrim(content_type)) BETWEEN 1 AND 100", name="content_type_valid"),
        CheckConstraint("size_bytes BETWEEN 1 AND 2000000000", name="size_bytes_valid"),
        CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_valid"),
        CheckConstraint(
            "storage_key IS NULL OR length(btrim(storage_key)) BETWEEN 1 AND 512", name="storage_key_valid"
        ),
        CheckConstraint("upload_state IN ('pending', 'stored')", name="upload_state_valid"),
        CheckConstraint("upload_state <> 'pending' OR storage_key IS NOT NULL", name="pending_has_key"),
    )
    kind: Mapped[str] = mapped_column(String(16))
    file_name: Mapped[str] = mapped_column(String(200))
    content_type: Mapped[str] = mapped_column(String(100))
    size_bytes: Mapped[int] = mapped_column(BigInteger())
    sha256: Mapped[str] = mapped_column(String(64))
    #: Private key used to construct signed upload and fetch links.
    storage_key: Mapped[str | None] = mapped_column(String(512))
    upload_state: Mapped[str] = mapped_column(String(7), server_default="stored")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class ContentItem(ContentRow, Base):
    __tablename__ = "content_items"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        ForeignKeyConstraint(["asset_id", "tenant_id"], ["content_assets.id", "content_assets.tenant_id"]),
        ForeignKeyConstraint(["created_by_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_content_items_ref_tenant"),
        CheckConstraint(
            "kind IN ('lesson', 'video', 'audio', 'document', 'scorm12', 'scorm2004', 'xapi', 'cmi5')",
            name="kind_valid",
        ),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(btrim(language)) BETWEEN 2 AND 35", name="language_valid"),
        _ids("outcome_ids", 20),
        CheckConstraint("status IN ('draft', 'in_review', 'published', 'archived')", name="status_valid"),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("(kind = 'lesson') = (blocks IS NOT NULL)", name="blocks_kind_valid"),
        CheckConstraint(
            "blocks IS NULL OR (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) BETWEEN 1 AND 200)",
            name="blocks_array",
        ),
        CheckConstraint("(kind IN ('video', 'audio', 'document')) = (asset_id IS NOT NULL)", name="asset_kind_valid"),
        _ids("text_track_asset_ids", 10),
        CheckConstraint(
            "kind IN ('video', 'audio') OR cardinality(text_track_asset_ids) = 0", name="text_tracks_kind_valid"
        ),
        CheckConstraint(
            "(kind IN ('scorm12', 'scorm2004', 'xapi', 'cmi5')) = (package IS NOT NULL)",
            name="package_kind_valid",
        ),
        CheckConstraint("package IS NULL OR jsonb_typeof(package) = 'object'", name="package_object"),
        CheckConstraint("duration_seconds IS NULL OR duration_seconds >= 0", name="duration_valid"),
        CheckConstraint("accessibility IS NULL OR jsonb_typeof(accessibility) = 'object'", name="accessibility_object"),
        CheckConstraint(
            "status <> 'published' OR (accessibility IS NOT NULL AND jsonb_typeof(accessibility->'issues') = 'array' "
            "AND NOT (accessibility->'issues' @> '[{\"severity\": \"error\"}]'::jsonb))",
            name="published_accessible",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(200))
    language: Mapped[str] = mapped_column(String(35))
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    status: Mapped[str] = mapped_column(String(16))
    version: Mapped[int] = mapped_column(Integer())
    blocks: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    asset_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    text_track_asset_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    package: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    duration_seconds: Mapped[int | None] = mapped_column(Integer())
    ai_assisted: Mapped[bool] = mapped_column(Boolean())
    accessibility: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    created_by_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class ContentAttempt(ContentRow, Base):
    __tablename__ = "content_attempts"
    __table_args__ = (
        ForeignKeyConstraint(["content_item_id", "tenant_id"], ["content_items.id", "content_items.tenant_id"]),
        ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        CheckConstraint(
            "registration ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'",
            name="registration_valid",
        ),
        CheckConstraint("status IN ('incomplete', 'completed', 'passed', 'failed')", name="status_valid"),
        CheckConstraint("score_bps IS NULL OR score_bps BETWEEN 0 AND 10000", name="score_bps_valid"),
        CheckConstraint("time_spent_seconds >= 0", name="time_spent_valid"),
        CheckConstraint("(status = 'incomplete') = (finished_at IS NULL)", name="finished_at_status_valid"),
        CheckConstraint("finished_at IS NULL OR finished_at >= started_at", name="finished_at_order_valid"),
        Index("ix_content_attempts_item", "content_item_id"),
        Index("ix_content_attempts_learner", "learner_id"),
    )
    content_item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    registration: Mapped[str] = mapped_column(String(36))
    status: Mapped[str] = mapped_column(String(16))
    score_bps: Mapped[int | None] = mapped_column(Integer())
    time_spent_seconds: Mapped[int] = mapped_column(Integer())
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
