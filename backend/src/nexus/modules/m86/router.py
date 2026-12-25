"""Guarded M86 rollover endpoints (reads and the D84 write flow; order and errors as the NEX-208 mock)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import null, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.places import in_places
from nexus.modules.m13.models import Enrolment
from nexus.modules.m17.service import active_staff
from nexus.modules.m86 import decisions as by_class
from nexus.modules.m86.finish import confirm, rollback
from nexus.modules.m86.lists import printed_list, with_names
from nexus.modules.m86.models import PromotionDecision, RolloverRun
from nexus.modules.m86.rehearsal import rehearsal
from nexus.modules.m86.schemas import (
    DecisionsChangedOut,
    DecisionsChangeIn,
    PromotionDecisionIn,
    PromotionDecisionOut,
    PromotionDecisionReadOut,
    RehearsalOut,
    RolloverClassesOut,
    RolloverRunIn,
    RolloverRunOut,
    RunListIn,
    RunListOut,
)
from nexus.modules.m86.service import READ, create_run, override, parse, run_at, run_out

router = APIRouter(prefix="/api/v1", tags=["m86 rollover"])
Reader = Annotated[Authorized, Depends(require("m86.rollover.read", "M86"), scope="function")]
Manager = Annotated[Authorized, Depends(require("m86.rollover.manage", "M86"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def _body(
    schema: type[RolloverRunIn] | type[PromotionDecisionIn] | type[DecisionsChangeIn] | type[RunListIn],
) -> dict[str, object]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.get("/rollover-runs")
async def rollover_runs(auth: Reader, page: Paging) -> Page[RolloverRunOut]:
    db = auth.ctx.db
    rows = (
        await db.scalars(
            select(RolloverRun)
            .where(in_places(auth, READ, RolloverRun.institution_id, null()))
            .order_by(RolloverRun.list_order, RolloverRun.id)
        )
    ).all()
    window = rows[page.offset : page.offset + page.page_size]
    return Page.of([run_out(row) for row in window], len(rows), page)


@router.get("/rollover-runs/{run_id}/decisions")
async def decisions(
    run_id: str,
    auth: Reader,
    page: Paging,
    class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None,
) -> Page[PromotionDecisionReadOut]:
    run = await run_at(auth, run_id, READ)
    query = (
        select(PromotionDecision)
        .where(PromotionDecision.run_id == run.id)
        .order_by(PromotionDecision.list_order, PromotionDecision.id)
    )
    if class_group_id:
        members = select(Enrolment.id).where(Enrolment.class_group_id == class_group_id)
        query = query.where(PromotionDecision.previous_enrolment_id.in_(members))
    rows = (await auth.ctx.db.scalars(query)).all()
    window = rows[page.offset : page.offset + page.page_size]
    return Page.of(await with_names(auth, run, window), len(rows), page)


@router.post("/rollover-runs", status_code=201, openapi_extra=_body(RolloverRunIn))
async def post_run(auth: Manager, request: Request) -> RolloverRunOut:
    # Module → permission (guard) → active staff profile → body → references → one open run.
    staff = await active_staff(auth)
    return await create_run(auth, staff, await request.body())


@router.put("/rollover-runs/{run_id}/decisions/{decision_id}", openapi_extra=_body(PromotionDecisionIn))
async def put_decision(run_id: str, decision_id: str, auth: Manager, request: Request) -> PromotionDecisionOut:
    staff = await active_staff(auth)
    return await override(auth, staff, run_id, decision_id, await request.body())


@router.post("/rollover-runs/{run_id}/confirm")
async def post_confirm(run_id: str, auth: Manager) -> RolloverRunOut:
    await active_staff(auth)
    return await confirm(auth, run_id)


@router.post("/rollover-runs/{run_id}/rollback")
async def post_rollback(run_id: str, auth: Manager) -> RolloverRunOut:
    await active_staff(auth)
    return await rollback(auth, run_id)


@router.get("/rollover-runs/{run_id}/classes")
async def run_classes(run_id: str, auth: Reader) -> RolloverClassesOut:
    return await by_class.classes(auth, run_id)


@router.post("/rollover-runs/{run_id}/decisions/change", openapi_extra=_body(DecisionsChangeIn))
async def change_decisions(run_id: str, auth: Manager, request: Request) -> DecisionsChangedOut:
    staff = await active_staff(auth)
    data = parse(DecisionsChangeIn, await request.body(), "Invalid decision")
    return await by_class.change_many(auth, staff, run_id, data)


@router.post("/rollover-runs/{run_id}/refresh")
async def refresh_run(run_id: str, auth: Manager) -> RolloverRunOut:
    await active_staff(auth)
    return await by_class.refresh(auth, run_id)


@router.post("/rollover-runs/{run_id}/discard")
async def discard_run(run_id: str, auth: Manager) -> RolloverRunOut:
    await active_staff(auth)
    return await by_class.discard(auth, run_id)


@router.get("/rollover-runs/{run_id}/rehearsal")
async def run_rehearsal(run_id: str, auth: Reader) -> RehearsalOut:
    return await rehearsal(auth, run_id)


@router.post("/rollover-runs/{run_id}/prints", openapi_extra=_body(RunListIn))
async def print_list(run_id: str, auth: Reader, request: Request) -> RunListOut:
    return await printed_list(auth, run_id, parse(RunListIn, await request.body(), "Invalid list"))
