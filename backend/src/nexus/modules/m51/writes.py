"""M51 write rules. Each mutation locks its request before locking or adding a child row."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from pydantic import ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import or_, select
from sqlalchemy.exc import DBAPIError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m51.models import COUNTED_STATUSES, CoverAssignment, CoverProposal, CoverRequest, CoverRow
from nexus.modules.m51.schemas import CoverAssignmentOut, CoverProposalOut
from nexus.modules.m51.service import MANAGE

type RecordId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
type AssignmentAction = Literal["notify", "cancel", "done"]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class OverrideIn(WriteInput):
    chosen_staff_profile_id: RecordId


class ManualAssignIn(WriteInput):
    cover_request_id: RecordId
    timetable_slot_id: RecordId
    cover_staff_profile_id: RecordId


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message="Invalid cover field") for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _parse[Input: WriteInput](schema: type[Input], body: bytes) -> Input:
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] == "extra_forbidden":
                loc = loc[:-1]
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise _invalid(*dict.fromkeys(paths)) from None


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def row[Row: CoverRow](self, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
        if "\x00" in row_id:
            raise not_found()
        row = await self.auth.ctx.db.get(model, row_id, with_for_update=lock, populate_existing=lock)
        if row is None:
            raise not_found()
        return row

    def check_assignment_owner(self, row: CoverAssignment) -> None:
        if row.cover_staff_profile_id != self.staff_id:
            if self.auth.grants.has(MANAGE):
                raise forbidden()
            raise not_found()


async def _open_request(writer: Writer, request_id: str) -> CoverRequest:
    row = await writer.row(CoverRequest, request_id, lock=True)
    if row.status == "cancelled":
        raise conflict()
    return row


async def _can_cover(writer: Writer, request: CoverRequest, staff_id: str) -> bool:
    if staff_id == request.absent_staff_profile_id:
        return False
    db = writer.auth.ctx.db
    zone = await db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        return False
    today = datetime.now(UTC).astimezone(ZoneInfo(zone)).date()
    return (
        await db.scalar(
            select(RoleProfile.id).where(
                RoleProfile.id == staff_id,
                RoleProfile.kind == "staff",
                RoleProfile.status == "active",
                RoleProfile.effective_from <= today,
                or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
            )
        )
    ) is not None


async def _covered_slots(writer: Writer, request: CoverRequest) -> set[str]:
    rows = await writer.auth.ctx.db.scalars(
        select(CoverAssignment.timetable_slot_id).where(
            CoverAssignment.cover_request_id == request.id,
            CoverAssignment.status.in_(COUNTED_STATUSES),
        )
    )
    return set(rows)


async def _flush(writer: Writer) -> None:
    try:
        await writer.auth.ctx.db.flush()
    except DBAPIError as exc:
        if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) == "uq_cover_assignments_active_slot":
            raise conflict() from None
        raise ApiError(500, "internal", "Could not save the cover record.") from None


async def _recompute(writer: Writer, request: CoverRequest, at: datetime) -> None:
    await _flush(writer)
    slots = await _covered_slots(writer, request)
    count = sum(period["timetableSlotId"] in slots for period in request.periods)
    if count == 0:
        status = "open"
    elif count == len(request.periods):
        status = "covered"
    else:
        status = "partly_covered"
    if status != request.status:
        request.status = status
        request.updated_at = timestamp(request.updated_at, at)


async def _audit(writer: Writer, target: str, action: str, row_id: str, *fields: str) -> None:
    await _flush(writer)
    ctx = writer.auth.ctx
    await record_audit(
        ctx.db,
        ctx.tenant,
        AuditInput(
            action=f"m51.{target}.{action}",
            actor_kind="user",
            actor_id=ctx.user_id,
            target_type=target,
            target_id=row_id,
            changes=changes(*fields),
        ),
    )


async def _assign(
    writer: Writer, request: CoverRequest, slot: str, staff_id: str, at: datetime, *, proposal_id: str | None = None
) -> CoverAssignment:
    if slot in await _covered_slots(writer, request):
        raise conflict()
    row = CoverAssignment(
        id=f"cover-asg-{uuid4()}",
        tenant_id=request.tenant_id,
        cover_request_id=request.id,
        timetable_slot_id=slot,
        cover_staff_profile_id=staff_id,
        assigned_by_staff_profile_id=writer.staff_id,
        source="manual" if proposal_id is None else "proposal",
        cover_proposal_id=proposal_id,
        status="assigned",
        notified_at=None,
        created_at=at,
        updated_at=at,
    )
    writer.auth.ctx.db.add(row)
    await _recompute(writer, request, at)
    return row


async def decide_proposal(writer: Writer, proposal: CoverProposal, *, override_body: bytes | None) -> CoverProposalOut:
    chosen = None if override_body is None else _parse(OverrideIn, override_body).chosen_staff_profile_id
    request = await _open_request(writer, proposal.cover_request_id)
    proposal = await writer.row(CoverProposal, proposal.id, lock=True)
    if proposal.decision != "pending":
        raise conflict()
    staff_id = chosen if chosen is not None else proposal.proposed_staff_profile_id
    if not await _can_cover(writer, request, staff_id):
        if chosen is not None:
            raise _invalid("chosenStaffProfileId")
        raise conflict()
    if not any(period["timetableSlotId"] == proposal.timetable_slot_id for period in request.periods):
        raise conflict()

    decision = "accepted" if chosen is None else "overridden"
    at = timestamp(proposal.updated_at, request.updated_at)
    await _assign(
        writer, request, proposal.timetable_slot_id, staff_id, at, proposal_id=proposal.id if chosen is None else None
    )
    proposal.decision = decision
    proposal.chosen_staff_profile_id = chosen
    proposal.decided_by_staff_profile_id = writer.staff_id
    proposal.decided_at = proposal.updated_at = at
    await _audit(
        writer,
        "coverProposal",
        decision,
        proposal.id,
        "decision",
        "chosenStaffProfileId",
        "decidedByStaffProfileId",
        "decidedAt",
        "coverAssignment",
    )
    return CoverProposalOut.model_validate(proposal, from_attributes=True)


async def manual_assign(writer: Writer, body: bytes) -> CoverAssignmentOut:
    data = _parse(ManualAssignIn, body)
    request = await _open_request(writer, data.cover_request_id)
    if not any(period["timetableSlotId"] == data.timetable_slot_id for period in request.periods):
        raise _invalid("timetableSlotId")
    if not await _can_cover(writer, request, data.cover_staff_profile_id):
        raise _invalid("coverStaffProfileId")
    row = await _assign(
        writer, request, data.timetable_slot_id, data.cover_staff_profile_id, timestamp(request.updated_at)
    )
    await _audit(
        writer,
        "coverAssignment",
        "created",
        row.id,
        "coverRequestId",
        "timetableSlotId",
        "coverStaffProfileId",
        "assignedByStaffProfileId",
        "source",
        "status",
    )
    return CoverAssignmentOut.model_validate(row, from_attributes=True)


async def update_assignment(writer: Writer, row: CoverAssignment, action: AssignmentAction) -> CoverAssignmentOut:
    request = await _open_request(writer, row.cover_request_id)
    row = await writer.row(CoverAssignment, row.id, lock=True)
    if action == "done":
        writer.check_assignment_owner(row)
        if row.status == "done":
            return CoverAssignmentOut.model_validate(row, from_attributes=True)
    if row.status != "assigned" or (action == "notify" and row.notified_at is not None):
        raise conflict()

    at = timestamp(row.updated_at, max(request.updated_at, row.notified_at or row.updated_at))
    row.updated_at = at
    if action == "notify":
        row.notified_at = at
        await _audit(writer, "coverAssignment", "notified", row.id, "notifiedAt")
    else:
        row.status = "cancelled" if action == "cancel" else "done"
        await _recompute(writer, request, at)
        await _audit(writer, "coverAssignment", row.status, row.id, "status")
    return CoverAssignmentOut.model_validate(row, from_attributes=True)
