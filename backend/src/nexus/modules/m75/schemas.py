"""M75 response and input contracts (`frontend/packages/contracts/src/integrations.ts`)."""

import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import AfterValidator, BeforeValidator, Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import WriteInput, _trimmed

Name = Annotated[str, BeforeValidator(_trimmed(200))]
ClientStatus = Literal["active", "suspended", "revoked"]
WebhookStatus = Literal["active", "paused", "disabled"]
DeliveryStatus = Literal["pending", "delivered", "failed", "abandoned"]
ConnectionStatus = Literal["draft", "connected", "error", "disconnected"]
JobStatus = Literal["queued", "running", "succeeded", "failed", "cancelled"]
Decision = Literal["pending", "accepted", "dismissed"]
Entity = Literal["person", "class", "enrolment", "grade", "calendar", "payment", "message"]
Transform = Literal["none", "lowercase", "trim", "date", "split_name"]
Kind = Literal[
    "lti",
    "oneroster",
    "google_workspace",
    "microsoft_365",
    "payment_gateway",
    "messaging_gateway",
    "government_portal",
    "other",
]
#: The events a webhook can ask for. They carry ids, never names or contact details.
EventType = Literal["m02.user.invited", "m17.roll.marked"]
_HOST = re.compile(r"([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]")
_INTERNAL = re.compile(r"(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$")


def _unique(values: list[str]) -> list[str]:
    if len(set(values)) != len(values):
        raise ValueError("Values must be unique")
    return values


def public_https(value: str) -> str:
    """A public host by name on the usual port: a webhook is no way into an internal network (D270)."""
    if not re.fullmatch(r"https://[\x21-\x7e]{1,2040}", value, re.IGNORECASE) or re.search(r"[\\#<>\"`{}|^]", value):
        raise ValueError("HTTPS required")
    parts = urlsplit(value)
    host = (parts.hostname or "").lower()
    if parts.username is not None or parts.password is not None or parts.port not in (None, 443):
        raise ValueError("No credentials and no port")
    if len(host) > 253 or not _HOST.fullmatch(host) or _INTERNAL.search(host):
        raise ValueError("A public host is required")
    return "https" + value[5:]


class ApiClientOut(Contract):
    id: str
    tenant_id: str
    name: str
    client_id: str
    scopes: list[str]
    status: ClientStatus
    rate_limit_per_minute: int
    secret_last4: str
    secret_rotated_at: datetime
    created_by_staff_profile_id: str
    created_at: datetime
    revoked_at: datetime | None


class ApiClientSecretOut(Contract):
    """The only answer that holds the secret."""

    client_id: str
    secret: str
    issued_at: datetime


class WebhookOut(Contract):
    id: str
    tenant_id: str
    url: str
    event_types: list[str]
    status: WebhookStatus
    signing_secret_last4: str
    signing_algorithm: Literal["hmac-sha256"]
    max_attempts: int
    created_at: datetime
    disabled_reason: str | None


class WebhookSecretOut(Contract):
    """The only answer that holds the secret."""

    id: str
    secret: str
    issued_at: datetime


class DeliveryOut(Contract):
    id: str
    subscription_id: str
    event_id: str
    event_type: str
    attempt: int
    status: DeliveryStatus
    response_status: int | None
    next_attempt_at: datetime | None
    created_at: datetime
    delivered_at: datetime | None


class ConnectionOut(Contract):
    id: str
    tenant_id: str
    kind: Kind
    provider_key: str
    name: str
    external_tenant_id: str | None
    status: ConnectionStatus
    last_error_code: str | None
    connected_at: datetime | None
    created_at: datetime


class CountsOut(Contract):
    read: int
    created: int
    updated: int
    skipped: int
    failed: int


class SyncJobOut(Contract):
    id: str
    connection_id: str
    direction: Literal["import", "export"]
    entity: Entity
    status: JobStatus
    started_at: datetime | None
    finished_at: datetime | None
    counts: CountsOut
    error_code: str | None


class MappingOut(Contract):
    id: str
    connection_id: str
    standard: Literal["lti_1_3", "oneroster_1_2"]
    entity: Entity
    external_field: str
    nexus_field: str
    transform: Transform
    required: bool
    updated_at: datetime


class MappingSetOut(Contract):
    connection_id: str
    mappings: list[MappingOut]


class SuggestionOut(Contract):
    id: str
    tenant_id: str
    connection_id: str
    entity: Entity
    external_field: str
    nexus_field: str
    transform: Transform
    confidence: float
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class ApiClientIn(WriteInput):
    name: Name
    scopes: Annotated[list[str], Field(min_length=1, max_length=50), AfterValidator(_unique)]
    rate_limit_per_minute: Annotated[int, Field(ge=10, le=6000)]


class ApiClientStatusIn(WriteInput):
    status: ClientStatus


class WebhookIn(WriteInput):
    url: Annotated[str, AfterValidator(public_https)]
    event_types: Annotated[list[EventType], Field(min_length=1), AfterValidator(_unique)]


class WebhookStatusIn(WriteInput):
    status: Literal["active", "paused"]


class ConnectionIn(WriteInput):
    kind: Kind
    name: Name


class MappingDecisionIn(WriteInput):
    decision: Literal["accepted", "dismissed"]
