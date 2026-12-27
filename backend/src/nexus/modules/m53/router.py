"""M53 reads."""

from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m52.service import active_filter, date_filter
from nexus.modules.m53 import service
from nexus.modules.m53.models import (
    AllocationSuggestion,
    BedAllocation,
    HostelBlock,
    HostelRoom,
    MessSubscription,
    OutPass,
    RollCall,
    RollCallMark,
)
from nexus.modules.m53.schemas import (
    AllocationSuggestionOut,
    BedAllocationOut,
    HostelBlockOut,
    HostelRoomOut,
    MessSubscriptionOut,
    OutPassOut,
    RollCallMarkOut,
    RollCallOut,
)
from nexus.modules.m53.service import filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m61.service import audit

router = APIRouter(prefix="/api/v1", tags=["m53"])
Read = Annotated[Authorized, Depends(require(service.READ, "M53"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M53"), scope="function")]
Scoped = Annotated[Authorized, Depends(require(None, "M53"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
BlockId = Annotated[str | None, Query(alias="blockId")]
LearnerId = Annotated[str | None, Query(alias="learnerId")]


def permit(auth: Authorized, *permissions: str) -> None:
    if not any(auth.grants.has(p) for p in permissions):
        raise forbidden()


@router.get("/hostel-blocks")
async def blocks(
    auth: Read,
    page: Paging,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
    active: str | None = None,
) -> Page[HostelBlockOut]:
    campus_id = filter_value(campus_id, "campusId")
    enabled = active_filter(active)
    stmt = select(HostelBlock).order_by(HostelBlock.name, HostelBlock.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(HostelBlock.active.is_(True))
    if campus_id is not None:
        stmt = stmt.where(HostelBlock.campus_id == campus_id)
    if enabled is not None:
        stmt = stmt.where(HostelBlock.active == enabled)
    return await mapped_page(auth, stmt, page, service.block_out)


@router.get("/hostel-rooms")
async def rooms(auth: Read, page: Paging, block_id: BlockId = None, active: str | None = None) -> Page[HostelRoomOut]:
    block_id = filter_value(block_id, "blockId")
    enabled = active_filter(active)
    stmt = select(HostelRoom).order_by(HostelRoom.number, HostelRoom.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(HostelRoom.active.is_(True))
    if block_id is not None:
        stmt = stmt.where(HostelRoom.block_id == block_id)
    if enabled is not None:
        stmt = stmt.where(HostelRoom.active == enabled)
    return await read_page(auth, stmt, HostelRoomOut, page)


@router.get("/bed-allocations")
async def allocations(
    auth: Read,
    page: Paging,
    request: Request,
    room_id: Annotated[str | None, Query(alias="roomId")] = None,
    learner_id: LearnerId = None,
    status: str | None = None,
) -> Page[BedAllocationOut]:
    room_id = filter_value(room_id, "roomId")
    learner_id = filter_value(learner_id, "learnerId")
    status = filter_value(status, "status", ("active", "ended"))
    stmt = select(BedAllocation).order_by(BedAllocation.from_date.desc(), BedAllocation.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(
            or_(
                BedAllocation.room_id.in_(service.rooms(await service.warden_blocks(auth))),
                BedAllocation.learner_id.in_(service.own_learners(auth)),
            )
        )
    if room_id is not None:
        stmt = stmt.where(BedAllocation.room_id == room_id)
    if learner_id is not None:
        stmt = stmt.where(BedAllocation.learner_id == learner_id)
    if status is not None:
        stmt = stmt.where(BedAllocation.status == status)

    async def mapper(_: Authorized, row: BedAllocation) -> BedAllocationOut:
        return await service.reveal_allocation(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/roll-calls")
async def calls(
    auth: Scoped, page: Paging, block_id: BlockId = None, kind: str | None = None, date: str | None = None
) -> Page[RollCallOut]:
    permit(auth, service.MANAGE, service.RECORD)
    block_id = filter_value(block_id, "blockId")
    kind = filter_value(kind, "kind", ("night", "morning", "other"))
    day = date_filter(date)
    stmt = select(RollCall).order_by(RollCall.taken_at.desc(), RollCall.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(RollCall.block_id.in_(await service.warden_blocks(auth)))
    if block_id is not None:
        stmt = stmt.where(RollCall.block_id == block_id)
    if kind is not None:
        stmt = stmt.where(RollCall.kind == kind)
    if day is not None:
        zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
        if zone is None:
            raise forbidden()
        stmt = stmt.where(func.date(func.timezone(str(ZoneInfo(zone)), RollCall.taken_at)) == day)
    return await read_page(auth, stmt, RollCallOut, page)


@router.get("/out-passes")
async def passes(
    auth: Scoped, page: Paging, request: Request, learner_id: LearnerId = None, status: str | None = None
) -> Page[OutPassOut]:
    permit(auth, service.READ, service.REQUEST, service.APPROVE)
    learner_id = filter_value(learner_id, "learnerId")
    status = filter_value(status, "status", ("requested", "approved", "rejected", "out", "returned", "overdue"))
    stmt = select(OutPass).order_by(OutPass.leave_at.desc(), OutPass.id)
    if not (auth.grants.has(service.MANAGE) or auth.grants.has(service.APPROVE)):
        blocks = await service.warden_blocks(auth)
        stmt = stmt.where(OutPass.learner_id.in_(service.boarders(blocks) if blocks else service.own_learners(auth)))
    if learner_id is not None:
        stmt = stmt.where(OutPass.learner_id == learner_id)
    if status is not None:
        stmt = stmt.where(OutPass.status == status)

    async def mapper(_: Authorized, row: OutPass) -> OutPassOut:
        return await service.reveal(row, request.app.state.field_cipher)

    result = await mapped_page(auth, stmt, page, mapper)
    permission = next(p for p in (service.READ, service.REQUEST, service.APPROVE) if auth.grants.has(p))
    await audit(auth, permission, "outPass", None)
    return result


@router.get("/mess-subscriptions")
async def mess(
    auth: Scoped, page: Paging, block_id: BlockId = None, learner_id: LearnerId = None
) -> Page[MessSubscriptionOut]:
    permit(auth, service.READ, service.REQUEST, service.APPROVE)
    block_id = filter_value(block_id, "blockId")
    learner_id = filter_value(learner_id, "learnerId")
    stmt = select(MessSubscription).order_by(MessSubscription.from_date.desc(), MessSubscription.id)
    if not auth.grants.has(service.MANAGE):
        blocks = await service.warden_blocks(auth)
        stmt = stmt.where(
            MessSubscription.block_id.in_(blocks)
            if blocks
            else MessSubscription.learner_id.in_(service.own_learners(auth))
        )
    if block_id is not None:
        stmt = stmt.where(MessSubscription.block_id == block_id)
    if learner_id is not None:
        stmt = stmt.where(MessSubscription.learner_id == learner_id)
    return await read_page(auth, stmt, MessSubscriptionOut, page)


@router.get("/allocation-suggestions")
async def suggestions(
    auth: Manage, page: Paging, block_id: BlockId = None, decision: str | None = None
) -> Page[AllocationSuggestionOut]:
    block_id = filter_value(block_id, "blockId")
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    stmt = select(AllocationSuggestion).order_by(AllocationSuggestion.created_at.desc(), AllocationSuggestion.id)
    if block_id is not None:
        stmt = stmt.where(AllocationSuggestion.block_id == block_id)
    if decision is not None:
        stmt = stmt.where(AllocationSuggestion.decision == decision)
    return await read_page(auth, stmt, AllocationSuggestionOut, page)


@router.get("/roll-calls/{row_id}/marks")
async def marks(auth: Scoped, page: Paging, row_id: str) -> Page[RollCallMarkOut]:
    permit(auth, service.MANAGE, service.RECORD)
    await service.scoped_call(auth, row_id)
    stmt = select(RollCallMark).where(RollCallMark.roll_call_id == row_id).order_by(RollCallMark.at, RollCallMark.id)
    return await read_page(auth, stmt, RollCallMarkOut, page)
