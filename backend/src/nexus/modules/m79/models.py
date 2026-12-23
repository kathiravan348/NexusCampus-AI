"""M79 mappings (revision 0148, D245, D276, D300). Of a joining code and a server's secret it keeps the hash."""

from datetime import datetime
from decimal import Decimal
from typing import Any, ClassVar

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref
from nexus.modules.m77.models import SEMVER

NODE_STATES = ("enrolling", "active", "degraded", "offline", "retired")
ENROLMENT_STATES = ("pending", "approved", "rejected", "expired")
SYNC_STATES = ("in_sync", "behind", "paused", "failing")
MERGE_RULES = ("lww-audited", "append-only", "manual-review-only")
RESOLUTIONS = ("keep_server", "keep_client", "merged")
_at = sa.DateTime(timezone=True)


class EdgeNode(Row, Base):
    """One campus server. `served_modules`: which modules work from it, and how fresh its copies are."""

    __tablename__ = "edge_nodes"
    #: Not a column: nobody may set up a server without it (`deploy/edge/README.md`).
    encryption_at_rest: ClassVar[bool] = True
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_edge_nodes_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint(_label("site_label", 200), name="site_label"),
        sa.CheckConstraint(_one_of("status", NODE_STATES), name="status"),
        sa.CheckConstraint(f"software_version ~ '{SEMVER}'", name="software_version"),
        sa.CheckConstraint(
            "jsonb_typeof(served_modules) = 'array' AND jsonb_array_length(served_modules) <= 40", name="served_modules"
        ),
        sa.CheckConstraint("(enrolled_at IS NULL) = (status = 'enrolling')", name="enrolled_at"),
        sa.CheckConstraint("(retired_at IS NULL) = (status <> 'retired')", name="retired_at"),
        sa.CheckConstraint("retired_at >= enrolled_at", name="retired_after_enrolled"),
        sa.Index("ix_edge_nodes_tenant", "tenant_id", "created_at"),
    )

    name: Mapped[str] = mapped_column(sa.Text())
    site_label: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.String(16))
    software_version: Mapped[str] = mapped_column(sa.String(64))
    served_modules: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default=sa.text("'[]'::jsonb"))
    last_seen_at: Mapped[datetime | None] = mapped_column(_at)
    enrolled_at: Mapped[datetime | None] = mapped_column(_at)
    retired_at: Mapped[datetime | None] = mapped_column(_at)
    created_at: Mapped[datetime] = mapped_column(_at)


class EdgeEnrolment(Row, Base):
    """One request to join. The server that shows the code brings its own secret; it works only once approved."""

    __tablename__ = "edge_enrolments"
    __table_args__ = (
        sa.ForeignKeyConstraint(
            ["node_id", "tenant_id"], ["edge_nodes.id", "edge_nodes.tenant_id"], ondelete="CASCADE"
        ),
        _ref("requested_by_staff_profile_id", "role_profiles"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("code_hash", name="uq_edge_enrolments_code"),
        sa.UniqueConstraint("token_hash", name="uq_edge_enrolments_token"),
        sa.CheckConstraint(_one_of("status", ENROLMENT_STATES), name="status"),
        sa.CheckConstraint("code_hint ~ '^[A-Z0-9]{4}$' AND code_hash ~ '^[0-9a-f]{64}$'", name="code"),
        sa.CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token"),
        sa.CheckConstraint("(token_hash IS NULL) = (claimed_at IS NULL)", name="claimed_at"),
        sa.CheckConstraint(
            "expires_at > created_at AND expires_at <= created_at + interval '1 day'", name="expires_at"
        ),
        sa.CheckConstraint(
            "(approved_by_staff_profile_id IS NOT NULL) = (status IN ('approved', 'rejected')) "
            "AND (decided_at IS NOT NULL) = (status IN ('approved', 'rejected'))",
            name="decision",
        ),
        sa.CheckConstraint("(rejection_reason IS NOT NULL) = (status = 'rejected')", name="rejection_when"),
        sa.CheckConstraint(_label("rejection_reason", 300), name="rejection_reason"),
        sa.CheckConstraint("approved_by_staff_profile_id <> requested_by_staff_profile_id", name="two_people"),
        sa.Index("ix_edge_enrolments_node", "node_id", "created_at"),
        sa.Index("uq_edge_enrolments_pending", "node_id", unique=True, postgresql_where=sa.text("status = 'pending'")),
    )

    node_id: Mapped[str] = mapped_column(sa.String(128))
    requested_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    code_hint: Mapped[str] = mapped_column(sa.String(4))
    code_hash: Mapped[str] = mapped_column(sa.String(64))
    token_hash: Mapped[str | None] = mapped_column(sa.String(64))
    claimed_at: Mapped[datetime | None] = mapped_column(_at)
    expires_at: Mapped[datetime] = mapped_column(_at)
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(_at)
    rejection_reason: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(_at)


class EdgeHealth(Base):
    """The newest report of each server. Figures only, never anything about a person."""

    __tablename__ = "edge_health"
    __table_args__ = (
        _ref("node_id", "edge_nodes"),
        sa.CheckConstraint("cpu_percent BETWEEN 0 AND 100 AND disk_free_percent BETWEEN 0 AND 100", name="percent"),
        sa.CheckConstraint("outbox_pending >= 0", name="outbox_pending"),
        sa.CheckConstraint("(oldest_pending_at IS NOT NULL) = (outbox_pending > 0)", name="oldest_pending_at"),
        sa.CheckConstraint(_one_of("sync_state", SYNC_STATES), name="sync_state"),
        sa.CheckConstraint("cardinality(issue_keys) <= 10", name="issue_keys"),
        sa.Index("ix_edge_health_tenant", "tenant_id"),
    )

    node_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    reported_at: Mapped[datetime] = mapped_column(_at)
    cpu_percent: Mapped[Decimal] = mapped_column(sa.Numeric(5, 2))
    disk_free_percent: Mapped[Decimal] = mapped_column(sa.Numeric(5, 2))
    outbox_pending: Mapped[int] = mapped_column(sa.Integer())
    oldest_pending_at: Mapped[datetime | None] = mapped_column(_at)
    last_sync_at: Mapped[datetime | None] = mapped_column(_at)
    sync_state: Mapped[str] = mapped_column(sa.String(16))
    issue_keys: Mapped[list[str]] = mapped_column(ARRAY(sa.String(200)), server_default="{}")


class EdgeConflict(Row, Base):
    """A change from a campus server that the central record refused. What it would have changed is never listed."""

    __tablename__ = "edge_sync_conflicts"
    __table_args__ = (
        _ref("node_id", "edge_nodes"),
        sa.CheckConstraint("module_id ~ '^[MP](0[1-9]|[1-9][0-9])$'", name="module_id"),
        sa.CheckConstraint(r"operation ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$'", name="operation"),
        sa.CheckConstraint(_one_of("merge_rule", MERGE_RULES), name="merge_rule"),
        sa.CheckConstraint("client_version >= 0 AND server_version >= 0", name="versions"),
        sa.CheckConstraint("status IN ('open', 'resolved')", name="status"),
        sa.CheckConstraint(_one_of("resolution", RESOLUTIONS), name="resolution"),
        sa.CheckConstraint(
            "(resolution IS NOT NULL) = (status = 'resolved') AND (resolved_at IS NOT NULL) = (status = 'resolved')",
            name="resolved",
        ),
        sa.CheckConstraint("resolved_at >= created_at", name="resolved_after_created"),
        # A server on the campus can never replace a safety or append-only record (D216 rule 8).
        sa.CheckConstraint(
            "resolution IS DISTINCT FROM 'keep_client' OR (NOT safety_record AND merge_rule <> 'append-only')",
            name="protected",
        ),
        sa.CheckConstraint("held_write IS NULL OR m87_valid_ciphertext(held_write)", name="held_write_sealed"),
        sa.Index("ix_edge_sync_conflicts_node", "node_id", "created_at"),
    )

    node_id: Mapped[str] = mapped_column(sa.String(128))
    device_id: Mapped[str] = mapped_column(sa.String(128))
    module_id: Mapped[str] = mapped_column(sa.String(3))
    operation: Mapped[str] = mapped_column(sa.String(120))
    merge_rule: Mapped[str] = mapped_column(sa.String(32))
    summary_key: Mapped[str] = mapped_column(sa.String(200))
    client_version: Mapped[int] = mapped_column(sa.Integer())
    server_version: Mapped[int] = mapped_column(sa.Integer())
    safety_record: Mapped[bool] = mapped_column(sa.Boolean())
    status: Mapped[str] = mapped_column(sa.String(16))
    resolution: Mapped[str | None] = mapped_column(sa.String(16))
    created_at: Mapped[datetime] = mapped_column(_at)
    resolved_at: Mapped[datetime | None] = mapped_column(_at)
    #: When it was made on the campus, and the change itself, sealed with the tenant key. Neither is listed.
    captured_at: Mapped[datetime | None] = mapped_column(_at)
    held_write: Mapped[str | None] = mapped_column(sa.Text())
