"""What a campus server and the main server tell each other (D301). None of it is in the public API."""

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, UtcInstant, WriteInput
from nexus.modules.m79.schemas import SyncState

Secret = Annotated[str, Field(min_length=32, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")]
Version = Annotated[str, Field(max_length=64, pattern=r"^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$")]
State = Literal["pending", "joined", "refused", "retired"]


class JoinIn(WriteInput):
    code: Annotated[str, Field(pattern=r"^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$")]
    secret: Secret


class StateOut(Contract):
    state: State
    name: str


class ServedIn(WriteInput):
    module_id: Literal["M10", "M52", "M54", "M56", "M60", "M85"]
    reference_data_synced_at: UtcInstant | None
    reference_data_items: Annotated[int, Field(ge=0, le=10_000_000, strict=True)]


class ReportIn(WriteInput):
    software_version: Version
    cpu_percent: Annotated[float, Field(ge=0, le=100)]
    disk_free_percent: Annotated[float, Field(ge=0, le=100)]
    outbox_pending: Annotated[int, Field(ge=0, le=10_000_000, strict=True)]
    oldest_pending_at: UtcInstant | None
    last_sync_at: UtcInstant | None
    sync_state: SyncState
    issue_keys: Annotated[
        list[Literal["m79.health.issue.diskLow", "m79.health.issue.syncFailing"]], Field(max_length=2)
    ]
    served_modules: Annotated[list[ServedIn], Field(max_length=6)]


class ReaderOut(Contract):
    """A door reader that works through this server: enough to check its signature, nothing to sign with."""

    fingerprint: str
    certificate: str


class PassOut(Contract):
    secret: str
    expires_at: datetime
    tenant_id: str
    user_id: str
    staff_profile_id: str | None


class ItemIn(WriteInput):
    method: Literal["GET", "POST"]
    #: Without `/api/v1`, with the query of a read.
    path: Annotated[str, Field(min_length=2, max_length=2000, pattern=r"^/[^\s#]+$")]
    key: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    device_id: RecordId | None = None
    captured_at: UtcInstant | None = None
    body: Any = None


class ForwardIn(WriteInput):
    secret: Secret
    items: Annotated[list[ItemIn], Field(min_length=1, max_length=20)]


class ItemOut(Contract):
    #: `done`: applied or read. `refused`: the central record said no; it is now a conflict. `later`: try again.
    outcome: Literal["done", "refused", "later"]
    status: int
    body: Any = None


class ForwardOut(Contract):
    #: False: this pass is over; the server must delete what it kept for the person.
    alive: bool
    items: list[ItemOut]
