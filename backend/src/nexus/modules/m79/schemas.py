"""M79 response and input contracts (`frontend/packages/contracts/src/edge.ts`). Only `CodeOut` carries a code, once."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BeforeValidator, Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import WriteInput, _trimmed

NodeStatus = Literal["enrolling", "active", "degraded", "offline", "retired"]
EnrolmentStatus = Literal["pending", "approved", "rejected", "expired"]
SyncState = Literal["in_sync", "behind", "paused", "failing"]
ConflictStatus = Literal["open", "resolved"]
MergeRule = Literal["lww-audited", "append-only", "manual-review-only"]


class ServedModule(Contract):
    module_id: Annotated[str, Field(pattern=r"^[MP](0[1-9]|[1-9][0-9])$")]
    offline_level: Literal["L3"] = "L3"
    reference_data_synced_at: datetime | None
    reference_data_items: Annotated[int, Field(ge=0)]


class NodeOut(Contract):
    id: str
    tenant_id: str
    name: str
    site_label: str
    status: NodeStatus
    software_version: str
    served_modules: list[ServedModule]
    encryption_at_rest: Literal[True] = True
    last_seen_at: datetime | None
    enrolled_at: datetime | None
    retired_at: datetime | None
    created_at: datetime


class EnrolmentOut(Contract):
    id: str
    tenant_id: str
    node_id: str
    requested_by_staff_profile_id: str
    status: EnrolmentStatus
    code_hint: str
    expires_at: datetime
    approved_by_staff_profile_id: str | None
    decided_at: datetime | None
    rejection_reason: str | None
    created_at: datetime


class HealthOut(Contract):
    node_id: str
    reported_at: datetime
    cpu_percent: float
    disk_free_percent: float
    outbox_pending: int
    oldest_pending_at: datetime | None
    last_sync_at: datetime | None
    sync_state: SyncState
    issue_keys: list[str]


class ConflictOut(Contract):
    id: str
    tenant_id: str
    device_id: str
    node_id: str
    module_id: str
    operation: str
    merge_rule: MergeRule
    summary_key: str
    client_version: int
    server_version: int
    status: ConflictStatus
    resolution: Literal["keep_server", "keep_client", "merged"] | None
    created_at: datetime
    resolved_at: datetime | None
    safety_record: bool


class CodeOut(Contract):
    node_id: str
    code: str
    expires_at: datetime


Label = Annotated[str, BeforeValidator(_trimmed(100))]


class NodeIn(WriteInput):
    name: Label
    site_label: Label


class RetireIn(WriteInput):
    lose_waiting: Annotated[bool, Field(strict=True)]


class ApproveIn(WriteInput):
    decision: Literal["approve"]


class RejectIn(WriteInput):
    decision: Literal["reject"]
    reason: Annotated[str, BeforeValidator(_trimmed(300))]


class DecisionIn(WriteInput):
    """Which of the two shapes the body must have."""

    decision: Literal["approve", "reject"]
    reason: str | None = None


class ResolveIn(WriteInput):
    resolution: Literal["keep_server", "keep_client"]
