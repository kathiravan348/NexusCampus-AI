"""Guarded M19 accounting endpoints (order and errors as `m19.ts`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Request
from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import insert, select
from sqlalchemy.exc import StatementError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.bodies import parse_body
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.places import allowed_at
from nexus.modules.m15.service import read_page
from nexus.modules.m15.writes import conflict
from nexus.modules.m19 import accounts, closing, years
from nexus.modules.m19.models import Budget, JournalEntry, LedgerAccount
from nexus.modules.m19.schemas import (
    BudgetOut,
    CloseYearIn,
    FinancialYearClosingOut,
    FinancialYearIn,
    FinancialYearOut,
    JournalEntryIn,
    JournalEntryOut,
    LedgerAccountIn,
    LedgerAccountOut,
    OpeningBalancesIn,
    balanced,
    opening_problems,
    year_problems,
)

router = APIRouter(prefix="/api/v1", tags=["m19 accounting"])
Reader = Annotated[Authorized, Depends(require("m19.accounts.read", "M19"), scope="function")]
Manager = Annotated[Authorized, Depends(require("m19.accounts.manage", "M19"), scope="function")]
YearManager = Annotated[Authorized, Depends(require("m19.accounts.manage", "M19", people_only=True), scope="function")]
Input = Annotated[Any, Body()]
Paging = Annotated[PageQuery, Depends(page_query)]
ENTRY_KEYS = [to_camel(name) for name in JournalEntryIn.model_fields]


def _bad(path: str, message: str) -> ApiError:
    return ApiError(400, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message=message)])


@router.get("/ledger-accounts")
async def ledger_accounts(auth: Reader, page: Paging) -> Page[LedgerAccountOut]:
    query = select(LedgerAccount).order_by(LedgerAccount.list_order, LedgerAccount.id)
    return await read_page(auth.ctx.db, query, LedgerAccountOut, page)


@router.get("/journal-entries")
async def journal_entries(auth: Reader, page: Paging) -> Page[JournalEntryOut]:
    """The latest booking day first, and within a day the entry that was written last."""
    query = select(JournalEntry).order_by(
        JournalEntry.posted_on.desc(), JournalEntry.list_order.desc(), JournalEntry.id
    )
    return await read_page(auth.ctx.db, query, JournalEntryOut, page)


@router.get("/budgets")
async def budgets(auth: Reader, page: Paging) -> Page[BudgetOut]:
    """The latest budget first."""
    query = select(Budget).order_by(Budget.list_order.desc(), Budget.id)
    return await read_page(auth.ctx.db, query, BudgetOut, page)


def parse_entry(body: bytes) -> JournalEntryIn:
    """`400` with input keys in contract order; the balance rule runs only when every field parsed (as Zod)."""
    try:
        data = JournalEntryIn.model_validate_json(body)
    except ValidationError as exc:
        paths = {str(issue["loc"][0]) for issue in exc.errors(include_input=False) if issue["loc"]}
        failed = [key for key in ENTRY_KEYS if key in paths]
    else:
        if balanced(data.lines):
            return data
        failed = ["lines"]
    details = [ApiErrorDetail(path=key, message="Invalid journal entry field") for key in failed]
    raise ApiError(400, "invalid_request", "The request is not valid.", details or None)


@router.post(
    "/journal-entries",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": JournalEntryIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def post_journal_entry(auth: Manager, request: Request) -> JournalEntryOut:
    # Module and permission (guard) before the body.
    data = parse_entry(await request.body())
    db = auth.ctx.db
    if not await allowed_at(auth, "m19.accounts.manage", data.institution_id, None):
        raise _bad("institutionId", "Invalid institution")
    wanted = {line.account_id for line in data.lines}
    active = set(
        await db.scalars(
            select(LedgerAccount.id).where(
                LedgerAccount.id.in_(wanted),
                LedgerAccount.active.is_(True),
                LedgerAccount.institution_id == data.institution_id,
            )
        )
    )
    if active != wanted:
        raise _bad("lines", "Choose active accounts for the selected institution")
    if not await years.may_book(db, data.institution_id, data.posted_on):
        raise conflict("postedOn", "The date is not in an open financial year")
    statement = (
        insert(JournalEntry)
        .values(
            institution_id=data.institution_id,
            posted_on=data.posted_on,
            reference=data.reference,
            currency=data.currency,
            lines=[line.model_dump(by_alias=True) for line in data.lines],
            id=new_id("je").replace("_", "-", 1),
            tenant_id=auth.ctx.tenant.tenant_id,
            source="manual",
        )
        .returning(JournalEntry)
    )
    try:
        entry = JournalEntryOut.model_validate((await db.execute(statement)).scalar_one(), from_attributes=True)
    except (StatementError, ValidationError):
        raise ApiError(500, "internal", "Could not post the journal entry.") from None
    await record_audit(
        db,
        auth.ctx.tenant,
        AuditInput(
            action="m19.journalEntry.created",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="journalEntry",
            target_id=entry.id,
            changes=changes(*ENTRY_KEYS),
        ),
    )
    return entry


@router.post("/ledger-accounts", status_code=201)
async def post_ledger_account(auth: YearManager, body: Input) -> LedgerAccountOut:
    return await accounts.save_account(auth, parse_body(LedgerAccountIn, body))


@router.put("/ledger-accounts/{account_id}")
async def put_ledger_account(auth: YearManager, account_id: str, body: Input) -> LedgerAccountOut:
    return await accounts.save_account(auth, parse_body(LedgerAccountIn, body), account_id)


@router.get("/financial-years")
async def financial_years(auth: Reader, page: Paging) -> Page[FinancialYearOut]:
    return await years.year_page(auth, page)


@router.post("/financial-years", status_code=201)
async def post_financial_year(auth: YearManager, body: Input) -> FinancialYearOut:
    return await years.save_year(auth, parse_body(FinancialYearIn, body, year_problems))


@router.put("/financial-years/{year_id}")
async def put_financial_year(auth: YearManager, year_id: str, body: Input) -> FinancialYearOut:
    return await years.save_year(auth, parse_body(FinancialYearIn, body, year_problems), year_id)


@router.post("/financial-years/{year_id}/opening-balances", status_code=201)
async def post_opening_balances(auth: YearManager, year_id: str, body: Input) -> JournalEntryOut:
    return await years.open_balances(auth, year_id, parse_body(OpeningBalancesIn, body, opening_problems))


@router.get("/financial-years/{year_id}/closing")
async def financial_year_closing(auth: YearManager, year_id: str) -> FinancialYearClosingOut:
    return await closing.preview(auth, year_id)


@router.post("/financial-years/{year_id}/close")
async def close_financial_year(auth: YearManager, year_id: str, body: Input) -> FinancialYearOut:
    return await closing.close(auth, year_id, parse_body(CloseYearIn, body))
