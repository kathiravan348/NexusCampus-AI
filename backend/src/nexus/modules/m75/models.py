"""M75 integrations hub mappings (revision 0138). No column holds a readable secret (D284 rule 5, D290)."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

KINDS = (
    "lti",
    "oneroster",
    "google_workspace",
    "microsoft_365",
    "payment_gateway",
    "messaging_gateway",
    "government_portal",
    "other",
)
ENTITIES = ("person", "class", "enrolment", "grade", "calendar", "payment", "message")
TRANSFORMS = ("none", "lowercase", "trim", "date", "split_name")
_LAST4 = "{0} ~ '^[A-Za-z0-9]{{4}}$'"
_ERROR = "{0} ~ '^[a-z][a-z0-9_]{{2,63}}$'"
_FIELD = "nexus_field ~ '^[a-z][a-zA-Z0-9]*([.][a-z][a-zA-Z0-9]*){0,3}$'"


def _of(name: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["connection_id", "tenant_id"], [f"{name}.id", f"{name}.tenant_id"])


class ApiClient(Row, Base):
    """`grants` holds each right with the places its maker held it at, so a client can never do more than them."""

    __tablename__ = "api_clients"
    __table_args__ = (
        _ref("created_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_api_clients_ref_tenant"),
        sa.UniqueConstraint("client_id", name="uq_api_clients_client_id"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint("client_id ~ '^nxc_[a-z0-9]{16,40}$'", name="client_id"),
        sa.CheckConstraint("cardinality(scopes) BETWEEN 1 AND 50", name="scopes"),
        sa.CheckConstraint("jsonb_typeof(grants) = 'array'", name="grants"),
        sa.CheckConstraint("status IN ('active', 'suspended', 'revoked')", name="status"),
        sa.CheckConstraint("rate_limit_per_minute BETWEEN 10 AND 6000", name="rate_limit"),
        sa.CheckConstraint("secret_hash ~ '^[0-9a-f]{64}$'", name="secret_hash"),
        sa.CheckConstraint(_LAST4.format("secret_last4"), name="secret_last4"),
        sa.CheckConstraint("(status = 'revoked') = (revoked_at IS NOT NULL)", name="revoked"),
        sa.CheckConstraint("revoked_at >= created_at", name="revoked_order"),
        sa.Index("ix_api_clients_created", "tenant_id", "created_at"),
    )

    name: Mapped[str] = mapped_column(sa.Text())
    client_id: Mapped[str] = mapped_column(sa.String(48))
    scopes: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    grants: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(sa.String(16))
    rate_limit_per_minute: Mapped[int] = mapped_column(sa.Integer())
    secret_hash: Mapped[str] = mapped_column(sa.String(64))
    secret_last4: Mapped[str] = mapped_column(sa.String(4))
    secret_rotated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    created_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class Webhook(Row, Base):
    """`signing_secret` is sealed with the tenant's key in OpenBao (`core/fieldcrypto`)."""

    __tablename__ = "webhook_subscriptions"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_webhook_subscriptions_ref_tenant"),
        sa.CheckConstraint("url ~ '^https://' AND length(url) <= 2048", name="url"),
        sa.CheckConstraint("cardinality(event_types) BETWEEN 1 AND 50", name="event_types"),
        sa.CheckConstraint("status IN ('active', 'paused', 'disabled')", name="status"),
        sa.CheckConstraint("signing_secret ~ '^v1:'", name="signing_secret"),
        sa.CheckConstraint(_LAST4.format("signing_secret_last4"), name="signing_secret_last4"),
        sa.CheckConstraint("signing_algorithm = 'hmac-sha256'", name="signing_algorithm"),
        sa.CheckConstraint("max_attempts BETWEEN 1 AND 10", name="max_attempts"),
        sa.CheckConstraint("(status = 'disabled') = (disabled_reason IS NOT NULL)", name="disabled"),
        sa.CheckConstraint(_label("disabled_reason", 300), name="disabled_reason"),
        sa.Index("ix_webhook_subscriptions_created", "tenant_id", "created_at"),
    )

    url: Mapped[str] = mapped_column(sa.Text())
    event_types: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    status: Mapped[str] = mapped_column(sa.String(16))
    signing_secret: Mapped[str] = mapped_column(sa.Text())
    signing_secret_last4: Mapped[str] = mapped_column(sa.String(4))
    signing_algorithm: Mapped[str] = mapped_column(sa.String(16))
    max_attempts: Mapped[int] = mapped_column(sa.Integer())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    disabled_reason: Mapped[str | None] = mapped_column(sa.Text())


class Delivery(Row, Base):
    """State of one event for one address. Never the payload, a header or what the other side answered."""

    __tablename__ = "webhook_deliveries"
    __table_args__ = (
        _ref("subscription_id", "webhook_subscriptions"),
        sa.UniqueConstraint("tenant_id", "subscription_id", "event_id", name="uq_webhook_deliveries_once"),
        sa.CheckConstraint("event_type ~ '^[mp][0-9]{2}([.][a-z][a-zA-Z0-9]*){2,}$'", name="event_type"),
        sa.CheckConstraint("attempt >= 1", name="attempt"),
        sa.CheckConstraint("status IN ('pending', 'delivered', 'failed', 'abandoned')", name="status"),
        sa.CheckConstraint("response_status BETWEEN 100 AND 599", name="response_status"),
        sa.CheckConstraint("(status IN ('delivered', 'failed')) = (response_status IS NOT NULL)", name="response_when"),
        sa.CheckConstraint("(status IN ('pending', 'failed')) = (next_attempt_at IS NOT NULL)", name="next_attempt"),
        sa.CheckConstraint("(status = 'delivered') = (delivered_at IS NOT NULL)", name="delivered"),
        sa.CheckConstraint("delivered_at >= created_at", name="delivered_order"),
        sa.Index("ix_webhook_deliveries_created", "tenant_id", "subscription_id", "created_at"),
        sa.Index(
            "ix_webhook_deliveries_due",
            "next_attempt_at",
            postgresql_where=sa.text("next_attempt_at IS NOT NULL"),
        ),
    )

    subscription_id: Mapped[str] = mapped_column(sa.String(128))
    event_id: Mapped[str] = mapped_column(sa.String(128))
    event_type: Mapped[str] = mapped_column(sa.String(128))
    attempt: Mapped[int] = mapped_column(sa.Integer())
    status: Mapped[str] = mapped_column(sa.String(16))
    response_status: Mapped[int | None] = mapped_column(sa.Integer())
    next_attempt_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class Connection(Row, Base):
    __tablename__ = "integration_connections"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_integration_connections_ref_tenant"),
        sa.CheckConstraint(_one_of("kind", KINDS), name="kind"),
        sa.CheckConstraint("provider_key ~ '^[a-z][a-z0-9_-]{1,31}$'", name="provider_key"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint(_label("external_tenant_id", 200), name="external_tenant"),
        sa.CheckConstraint("status IN ('draft', 'connected', 'error', 'disconnected')", name="status"),
        sa.CheckConstraint(_ERROR.format("last_error_code"), name="last_error_code"),
        sa.CheckConstraint("(status = 'error') = (last_error_code IS NOT NULL)", name="error"),
        sa.CheckConstraint("(status IN ('connected', 'error')) = (connected_at IS NOT NULL)", name="connected"),
        sa.CheckConstraint("silence_minutes BETWEEN 1 AND 525600", name="silence"),
        sa.Index("ix_integration_connections_created", "tenant_id", "created_at"),
    )

    kind: Mapped[str] = mapped_column(sa.String(24))
    test_id: Mapped[str | None] = mapped_column(sa.String(128))
    tested_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    silence_minutes: Mapped[int | None]
    provider_key: Mapped[str] = mapped_column(sa.String(32))
    name: Mapped[str] = mapped_column(sa.Text())
    external_tenant_id: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.String(16))
    last_error_code: Mapped[str | None] = mapped_column(sa.String(64))
    connected_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class SyncJob(Row, Base):
    """Counts only: no row that was read or written, and no name."""

    __tablename__ = "integration_sync_jobs"
    __table_args__ = (
        _of("integration_connections"),
        sa.CheckConstraint("direction IN ('import', 'export')", name="direction"),
        sa.CheckConstraint(_one_of("entity", ENTITIES), name="entity"),
        sa.CheckConstraint("status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')", name="status"),
        sa.CheckConstraint("(status = 'queued') = (started_at IS NULL)", name="started"),
        sa.CheckConstraint(
            "(status IN ('succeeded', 'failed', 'cancelled')) = (finished_at IS NOT NULL)", name="finished"
        ),
        sa.CheckConstraint("finished_at >= started_at", name="finished_order"),
        sa.CheckConstraint("jsonb_typeof(counts) = 'object'", name="counts"),
        sa.CheckConstraint(_ERROR.format("error_code"), name="error_code"),
        sa.CheckConstraint("(status = 'failed') = (error_code IS NOT NULL)", name="failed"),
        sa.UniqueConstraint("tenant_id", "retry_of", name="uq_sync_retry"),
        sa.Index("ix_integration_sync_jobs_created", "tenant_id", "connection_id", "created_at"),
    )

    connection_id: Mapped[str] = mapped_column(sa.String(128))
    retry_of: Mapped[str | None] = mapped_column(sa.String(128))
    direction: Mapped[str] = mapped_column(sa.String(8))
    entity: Mapped[str] = mapped_column(sa.String(16))
    status: Mapped[str] = mapped_column(sa.String(16))
    started_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    counts: Mapped[dict[str, int]] = mapped_column(JSONB())
    error_code: Mapped[str | None] = mapped_column(sa.String(64))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Mapping(Row, Base):
    __tablename__ = "integration_field_mappings"
    __table_args__ = (
        _of("integration_connections"),
        sa.UniqueConstraint(
            "tenant_id", "connection_id", "entity", "external_field", name="uq_integration_field_mappings_external"
        ),
        sa.UniqueConstraint(
            "tenant_id", "connection_id", "entity", "nexus_field", name="uq_integration_field_mappings_nexus"
        ),
        sa.CheckConstraint("standard IN ('lti_1_3', 'oneroster_1_2')", name="standard"),
        sa.CheckConstraint(_one_of("entity", ENTITIES), name="entity"),
        sa.CheckConstraint(_label("external_field", 200), name="external_field"),
        sa.CheckConstraint(_FIELD, name="nexus_field"),
        sa.CheckConstraint(_one_of("transform", TRANSFORMS), name="transform"),
        sa.CheckConstraint("position BETWEEN 0 AND 199", name="position"),
    )

    connection_id: Mapped[str] = mapped_column(sa.String(128))
    standard: Mapped[str] = mapped_column(sa.String(16))
    entity: Mapped[str] = mapped_column(sa.String(16))
    external_field: Mapped[str] = mapped_column(sa.Text())
    nexus_field: Mapped[str] = mapped_column(sa.Text())
    transform: Mapped[str] = mapped_column(sa.String(16))
    required: Mapped[bool] = mapped_column(sa.Boolean())
    position: Mapped[int] = mapped_column(sa.Integer())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Suggestion(Row, Base):
    """An AI's match from field names only; accepting it changes no mapping (D271)."""

    __tablename__ = "integration_mapping_suggestions"
    __table_args__ = (
        _of("integration_connections"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(_one_of("entity", ENTITIES), name="entity"),
        sa.CheckConstraint(_label("external_field", 200), name="external_field"),
        sa.CheckConstraint(_FIELD, name="nexus_field"),
        sa.CheckConstraint(_one_of("transform", TRANSFORMS), name="transform"),
        sa.CheckConstraint("confidence BETWEEN 0 AND 1", name="confidence"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'dismissed')", name="decision"),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_at IS NULL) "
            "AND (decided_at IS NULL) = (decided_by_staff_profile_id IS NULL)",
            name="decided",
        ),
        sa.CheckConstraint("decided_at >= created_at", name="decided_order"),
        sa.Index("ix_integration_mapping_suggestions_created", "tenant_id", "connection_id", "created_at"),
    )

    connection_id: Mapped[str] = mapped_column(sa.String(128))
    entity: Mapped[str] = mapped_column(sa.String(16))
    external_field: Mapped[str] = mapped_column(sa.Text())
    nexus_field: Mapped[str] = mapped_column(sa.Text())
    transform: Mapped[str] = mapped_column(sa.String(16))
    confidence: Mapped[float] = mapped_column(sa.Double())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
