"""Read-only M60 routes: visitor passes, gate log (append-only, L3) and gate restrictions (NEX-607)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.search import WantedIds
from nexus.modules.m47.service import forbidden, not_found
from nexus.modules.m60 import pickup, places, service, write_router, writes
from nexus.modules.m60.models import GateLogEntry, GateRestriction, VisitorPass
from nexus.modules.m60.schemas import GateLogEntryOut, GateRestrictionOut, VisitorPassOut
from nexus.modules.m61.places import require_learner_at

router = APIRouter(prefix="/api/v1", tags=["m60"])

Entitled = Annotated[Authorized, Depends(require(None, "M60"), scope="function")]
VisitorRead = Annotated[Authorized, Depends(require(service.VISITOR_READ, "M60"), scope="function")]
GateRead = Annotated[Authorized, Depends(require(service.GATE_RECORD, "M60"), scope="function")]


def _restriction_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.GATE_RECORD) or auth.grants.has(service.PICKUP_VERIFY)):
        raise forbidden()
    return auth


RESTRICTION_RIGHTS = (service.GATE_RECORD, service.PICKUP_VERIFY)
RestrictionRead = Annotated[Authorized, Depends(_restriction_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]


def _cipher(request: Request) -> FieldCipher:
    cipher: FieldCipher = request.app.state.field_cipher
    return cipher


Cipher = Annotated[FieldCipher, Depends(_cipher)]


@router.get("/visitor-passes")
async def list_visitor_passes(
    auth: VisitorRead,
    page: Paging,
    cipher: Cipher,
    ids: WantedIds,
    status: str | None = None,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
    from_at: Annotated[str | None, Query(alias="from")] = None,
    to_at: Annotated[str | None, Query(alias="to")] = None,
) -> Page[VisitorPassOut]:
    parsed_status = service.parse_status(status)
    matched_campus = await service.require_campus(auth, campus_id)
    await places.require_campus_at(auth, campus_id, service.VISITOR_READ)
    start, end = service.parse_window(from_at, to_at)

    statement = select(VisitorPass).where(places.reaches(auth, VisitorPass, service.VISITOR_READ))
    statement = statement.order_by(VisitorPass.expected_from.desc(), VisitorPass.id)
    if ids is not None:
        statement = statement.where(VisitorPass.id.in_(ids))
    if parsed_status is not None:
        statement = statement.where(VisitorPass.status == parsed_status)
    if matched_campus is not None:
        statement = statement.where(VisitorPass.campus_id == matched_campus)
    if start is not None:
        statement = statement.where(VisitorPass.expected_from >= start)
    if end is not None:
        statement = statement.where(VisitorPass.expected_from <= end)

    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    items = [await service.pass_out(row, cipher) for row in rows]
    return Page.of(items, total, page)


@router.get("/visitor-passes/{pass_id}")
async def get_visitor_pass(auth: VisitorRead, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    return await service.pass_out(await places.visitor_pass(auth, pass_id, service.VISITOR_READ), cipher)


@router.get("/gate-log")
async def list_gate_log(
    auth: GateRead,
    page: Paging,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
    gate_id: Annotated[str | None, Query(alias="gateId")] = None,
    subject_kind: Annotated[str | None, Query(alias="subjectKind")] = None,
    from_at: Annotated[str | None, Query(alias="from")] = None,
    to_at: Annotated[str | None, Query(alias="to")] = None,
) -> Page[GateLogEntryOut]:
    matched_campus = await service.require_campus(auth, campus_id)
    await places.require_campus_at(auth, campus_id, service.GATE_RECORD)
    matched_gate = await service.require_gate(auth, gate_id)
    parsed_kind = service.parse_subject_kind(subject_kind)
    start, end = service.parse_window(from_at, to_at)

    statement = select(GateLogEntry).where(places.reaches(auth, GateLogEntry, service.GATE_RECORD))
    statement = statement.order_by(GateLogEntry.at.desc(), GateLogEntry.id)
    if matched_campus is not None:
        statement = statement.where(GateLogEntry.campus_id == matched_campus)
    if matched_gate is not None:
        statement = statement.where(GateLogEntry.gate_id == matched_gate)
    if parsed_kind is not None:
        statement = statement.where(GateLogEntry.subject_kind == parsed_kind)
    if start is not None:
        statement = statement.where(GateLogEntry.at >= start)
    if end is not None:
        statement = statement.where(GateLogEntry.at <= end)

    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([service.gate_entry_out(row) for row in rows], total, page)


@router.get("/gate-log/{entry_id}")
async def get_gate_log_entry(auth: GateRead, entry_id: str) -> GateLogEntryOut:
    if "\x00" in entry_id:
        raise not_found()
    row = await auth.ctx.db.scalar(
        select(GateLogEntry).where(GateLogEntry.id == entry_id, places.reaches(auth, GateLogEntry, service.GATE_RECORD))
    )
    if row is None:
        raise not_found()
    return service.gate_entry_out(row)


@router.get("/gate-restrictions")
async def list_gate_restrictions(
    auth: RestrictionRead,
    page: Paging,
    cipher: Cipher,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
    active: str | None = None,
) -> Page[GateRestrictionOut]:
    matched_learner = await service.require_learner(auth, learner_id)
    await require_learner_at(auth, learner_id, *RESTRICTION_RIGHTS)
    active_only = service.parse_active(active)

    statement = select(GateRestriction).where(places.reaches(auth, GateRestriction, *RESTRICTION_RIGHTS))
    statement = statement.order_by(GateRestriction.active_from.desc(), GateRestriction.id)
    if matched_learner is not None:
        statement = statement.where(GateRestriction.learner_id == matched_learner)
    if active_only:
        today = await service.tenant_today(auth)
        statement = statement.where((GateRestriction.active_to.is_(None)) | (GateRestriction.active_to >= today))

    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    items = [await service.restriction_out(row, cipher) for row in rows]
    return Page.of(items, total, page)


@router.get("/gate-restrictions/{restriction_id}")
async def get_gate_restriction(auth: RestrictionRead, cipher: Cipher, restriction_id: str) -> GateRestrictionOut:
    if "\x00" in restriction_id:
        raise not_found()
    row = await auth.ctx.db.scalar(
        select(GateRestriction).where(
            GateRestriction.id == restriction_id, places.reaches(auth, GateRestriction, *RESTRICTION_RIGHTS)
        )
    )
    if row is None:
        raise not_found()
    return await service.restriction_out(row, cipher)


Verify = Annotated[Authorized, Depends(require(service.PICKUP_VERIFY, "M60"), scope="function")]
Verifier = Annotated[
    writes.Writer, Depends(write_router._guard(service.PICKUP_VERIFY, require_idempotency=True), scope="function")
]


@router.get("/gate-pickups")
async def gate_pickups(auth: Verify, page: Paging) -> Page[pickup.DeskRow]:
    return await pickup.listing(auth, page)


@router.post("/gate-pickups/attempt")
async def attempt_pickup(writer: Verifier, request: Request) -> pickup.Receipt:
    return await pickup.record(writer, write_router._parse(pickup.Attempt, await request.body()))


@router.post("/gate-pickups/release")
async def release_pickup(writer: Verifier, request: Request) -> pickup.Receipt:
    return await pickup.record(writer, write_router._parse(pickup.Release, await request.body()))
