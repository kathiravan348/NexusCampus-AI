"""M39 HTTP routes. Shared borrower visibility applies to lists, filters and circulation."""

from datetime import date
from typing import Annotated, Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import ColumnElement, Select, case, func, or_, select, text

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ordering import ranked
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.core.search import WantedIds
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m30.service import not_found
from nexus.modules.m39 import service
from nexus.modules.m39.models import CatalogueRecord, Hold, LibraryCopy, LibraryFine, Loan, ReadingRecommendation
from nexus.modules.m39.schemas import (
    CatalogueRecordOut,
    HoldOut,
    HoldPlaceIn,
    LibraryCopyOut,
    LibraryFineOut,
    LoanIssueIn,
    LoanOut,
    ReadingRecommendationOut,
)

router = APIRouter(prefix="/api/v1", tags=["m39 library"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M39"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Borrower = Annotated[str | None, Query(alias="borrowerProfileId")]


async def scope(auth: Authorized, today: date | None = None) -> service.Scope:
    manage = auth.grants.has(service.MANAGE)
    stmt = select(
        RoleProfile.id,
        RoleProfile.person_id,
        RoleProfile.kind,
        RoleProfile.status,
        RoleProfile.effective_from,
        RoleProfile.effective_to,
    ).where(RoleProfile.kind.in_(("learner", "staff")))
    if not manage:
        stmt = stmt.where(RoleProfile.person_id == auth.ctx.person_id)
    rows = (await auth.ctx.db.execute(stmt.order_by(RoleProfile.id))).all()
    own = {r.id for r in rows if r.person_id == auth.ctx.person_id}
    active = [
        r
        for r in rows
        if r.id in own
        and today is not None
        and r.status == "active"
        and r.effective_from <= today
        and (r.effective_to is None or today <= r.effective_to)
    ]
    staff = next((r.id for r in active if r.kind == "staff"), None) if manage else None
    history = {r.id for r in rows} if manage else own
    children: set[str] = set()
    if today is None and not manage:
        children.update(
            await auth.ctx.db.scalars(
                text("""
                    SELECT p.id FROM role_profiles p
                    JOIN people child ON (child.id, child.tenant_id) = (p.person_id, p.tenant_id)
                    JOIN current_guardians g
                      ON (g.learner_person_id, g.tenant_id) = (child.id, child.tenant_id)
                    WHERE p.kind = 'learner' AND child.is_minor AND g.guardian_person_id = :person
                """),
                {"person": auth.ctx.person_id},
            )
        )
    return service.Scope(history, children, history if staff else {r.id for r in active}, staff)


async def writer(auth: Authorized, desk: bool = False) -> service.Writer:
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise service.forbidden()
    now, local = service._now(), ZoneInfo(zone)
    view = await scope(auth, now.astimezone(local).date())
    if desk and view.staff is None:
        raise service.forbidden()
    return service.Writer(auth, view, now, local)


async def _page[R, O: Contract](auth: Authorized, stmt: Select[R], page: PageQuery, out: type[O]) -> Page[O]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    return Page.of([out.model_validate(r, from_attributes=True) for r in rows], total, page)


@router.get("/catalogue-records")
async def catalogue(auth: Reader, page: Paging) -> Page[CatalogueRecordOut]:
    return await _page(auth, select(CatalogueRecord).order_by(CatalogueRecord.id), page, CatalogueRecordOut)


@router.get("/catalogue-records/{record_id}")
async def record(auth: Reader, record_id: str) -> CatalogueRecordOut:
    row = await auth.ctx.db.get(CatalogueRecord, record_id)
    if row is None:
        raise not_found()
    return CatalogueRecordOut.model_validate(row, from_attributes=True)


@router.get("/library-copies")
async def copies(
    auth: Reader, page: Paging, ids: WantedIds, record_id: Annotated[str | None, Query(alias="recordId")] = None
) -> Page[LibraryCopyOut]:
    stmt = select(LibraryCopy).order_by(LibraryCopy.id)
    if ids is not None:
        stmt = stmt.where(LibraryCopy.id.in_(ids))
    if record_id is not None:
        if await auth.ctx.db.get(CatalogueRecord, record_id) is None:
            raise not_found()
        stmt = stmt.where(LibraryCopy.record_id == record_id)
    return await _page(auth, stmt, page, LibraryCopyOut)


CURRENT = ("active", "overdue")
Open = Annotated[str | None, Query(alias="open")]


def _order(model: type[Loan | Hold | LibraryFine | ReadingRecommendation]) -> tuple[ColumnElement[Any], ...]:
    """What is still out or still to pay comes first, what is due soonest on top; then the newest."""
    if model is Loan:
        current = Loan.status.in_(CURRENT)
        return ranked(Loan.status, ("overdue",), ("active",)), case((current, Loan.due_on)), Loan.issued_at.desc()
    if model is LibraryFine:
        return (ranked(LibraryFine.status, ("open",)),)
    return ()


async def _private[R: (Loan, Hold, LibraryFine, ReadingRecommendation), O: Contract](
    auth: Authorized, page: PageQuery, borrower: str | None, model: type[R], out: type[O], to_do: str | None = None
) -> Page[O]:
    if to_do not in (None, "true", "false"):
        detail = ApiErrorDetail(path="open", message="Must be true or false")
        raise ApiError(422, "invalid_request", "The request is not valid.", [detail])
    view = await scope(auth)
    allowed = view.history | view.children if model in (Loan, LibraryFine) else view.history
    if borrower is not None and borrower not in allowed:
        raise not_found()
    stmt = select(model).where(model.borrower_profile_id.in_(allowed)).order_by(*_order(model), model.id)
    if to_do == "true":
        stmt = stmt.where(Loan.status.in_(CURRENT) if model is Loan else LibraryFine.status == "open")
    if model is Loan:
        stmt = stmt.where(or_(Loan.borrower_profile_id.in_(view.history), Loan.status.in_(CURRENT)))
    if borrower is not None:
        stmt = stmt.where(model.borrower_profile_id == borrower)
    return await _page(auth, stmt, page, out)


@router.get("/loans")
async def loans(auth: Reader, page: Paging, borrower: Borrower = None, to_do: Open = None) -> Page[LoanOut]:
    return await _private(auth, page, borrower, Loan, LoanOut, to_do)


@router.get("/holds")
async def holds(auth: Reader, page: Paging, borrower: Borrower = None) -> Page[HoldOut]:
    return await _private(auth, page, borrower, Hold, HoldOut)


@router.get("/library-fines")
async def fines(auth: Reader, page: Paging, borrower: Borrower = None, to_do: Open = None) -> Page[LibraryFineOut]:
    return await _private(auth, page, borrower, LibraryFine, LibraryFineOut, to_do)


@router.get("/reading-recommendations")
async def suggestions(auth: Reader, page: Paging, borrower: Borrower = None) -> Page[ReadingRecommendationOut]:
    return await _private(auth, page, borrower, ReadingRecommendation, ReadingRecommendationOut)


def _body(schema: type[Contract]) -> dict[str, Any]:
    return {
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": schema.model_json_schema(by_alias=True)}},
        }
    }


@router.post("/loans", status_code=201, openapi_extra=_body(LoanIssueIn))
async def issue(auth: Reader, request: Request, response: Response) -> LoanOut:
    w = await writer(auth, desk=True)
    row, created = await service.issue(w, request.headers.get("Idempotency-Key"), await request.body())
    response.status_code = 201 if created else 200
    return LoanOut.model_validate(row, from_attributes=True)


@router.post("/loans/{loan_id}/return")
async def return_loan(auth: Reader, loan_id: str, request: Request) -> LoanOut:
    row = await service.loan_action(
        await writer(auth, desk=True), loan_id, request.headers.get("Idempotency-Key"), renew=False
    )
    return LoanOut.model_validate(row, from_attributes=True)


@router.post("/loans/{loan_id}/renew")
async def renew_loan(auth: Reader, loan_id: str, request: Request) -> LoanOut:
    row = await service.loan_action(await writer(auth), loan_id, request.headers.get("Idempotency-Key"), renew=True)
    return LoanOut.model_validate(row, from_attributes=True)


@router.post("/holds", status_code=201, openapi_extra=_body(HoldPlaceIn))
async def place(auth: Reader, request: Request, response: Response) -> HoldOut:
    w = await writer(auth)
    row, created = await service.place(w, request.headers.get("Idempotency-Key"), await request.body())
    response.status_code = 201 if created else 200
    return HoldOut.model_validate(row, from_attributes=True)


@router.post("/holds/{hold_id}/cancel")
async def cancel(auth: Reader, hold_id: str, request: Request) -> HoldOut:
    row = await service.cancel(await writer(auth), hold_id, request.headers.get("Idempotency-Key"))
    return HoldOut.model_validate(row, from_attributes=True)
