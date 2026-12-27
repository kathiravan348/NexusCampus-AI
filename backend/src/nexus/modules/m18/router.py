"""Guarded M18 fee endpoints (order, errors and family scope as `m18.ts`; payments replay via `Idempotency-Key`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query, Request, Response
from sqlalchemy import select

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.service import read_page
from nexus.modules.m18 import billing, refunds, setup
from nexus.modules.m18.lists import invoice_page, payment_page
from nexus.modules.m18.models import Concession, FeeHead, FeePlan, FeeRefund
from nexus.modules.m18.schemas import (
    ConcessionEndIn,
    ConcessionIn,
    ConcessionOut,
    FeeHeadIn,
    FeeHeadOut,
    FeeInvoiceOut,
    FeePaymentIn,
    FeePaymentOut,
    FeePlanIn,
    FeePlanOut,
    FeeRefundOut,
    InvoicePostIn,
    InvoicePostOut,
    InvoiceRunIn,
    InvoiceRunOut,
    ReceiptOut,
    RefundDecisionIn,
    RefundIn,
    concession_problems,
    plan_problems,
    run_problems,
)
from nexus.modules.m18.service import (
    MANAGE,
    READ,
    active_staff,
    parse_payment,
    reason_page,
    record_payment,
)
from nexus.modules.m56.service import filter_value
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m18 fees"])
Reader = Annotated[Authorized, Depends(require(READ, "M18"), scope="function")]
Member = Annotated[Authorized, Depends(require(None, "M18"), scope="function")]
Manager = Annotated[Authorized, Depends(require(MANAGE, "M18"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


def _param(value: str | None) -> str | None:
    return (value or "").strip() or None


@router.get("/fee-heads")
async def fee_heads(auth: Reader, page: Paging) -> Page[FeeHeadOut]:
    return await read_page(auth.ctx.db, select(FeeHead).order_by(FeeHead.list_order, FeeHead.id), FeeHeadOut, page)


@router.get("/fee-plans")
async def fee_plans(auth: Reader, page: Paging) -> Page[FeePlanOut]:
    return await read_page(auth.ctx.db, select(FeePlan).order_by(FeePlan.list_order, FeePlan.id), FeePlanOut, page)


@router.get("/concessions")
async def concessions(auth: Reader, page: Paging, cipher: Cipher) -> Page[ConcessionOut]:
    return await reason_page(auth, page, Concession, ConcessionOut, cipher)


@router.get("/fee-refunds")
async def fee_refunds(auth: Reader, page: Paging, cipher: Cipher) -> Page[FeeRefundOut]:
    return await reason_page(auth, page, FeeRefund, FeeRefundOut, cipher)


@router.get("/fee-invoices")
async def fee_invoices(
    auth: Member,
    page: Paging,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
    status: str | None = None,
    due: str | None = None,
) -> Page[FeeInvoiceOut]:
    wanted = filter_value(due, "due", ("open", "overdue"))
    return await invoice_page(auth, page, _param(learner_id), _param(status), wanted)


@router.get("/fee-payments")
async def fee_payments(
    auth: Member,
    page: Paging,
    invoice_id: Annotated[str | None, Query(alias="invoiceId")] = None,
    refunds: str | None = None,
) -> Page[FeePaymentOut]:
    wanted = filter_value(refunds, "refunds", ("true",))
    return await payment_page(auth, page, _param(invoice_id), refunds=wanted is not None)


@router.post(
    "/fee-payments",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": FeePaymentIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def post_fee_payment(auth: Manager, request: Request) -> FeePaymentOut:
    # The mock's order: module → permission (guard) → active staff profile → body → invoices → amount.
    await active_staff(auth)
    return await record_payment(auth, parse_payment(await request.body()))


SetupManager = Annotated[Authorized, Depends(require(MANAGE, "M18", people_only=True), scope="function")]
Input = Annotated[Any, Body()]


@router.post("/fee-heads", status_code=201)
async def post_fee_head(auth: SetupManager, body: Input) -> FeeHeadOut:
    return await setup.save_head(auth, parse_body(FeeHeadIn, body))


@router.put("/fee-heads/{head_id}")
async def put_fee_head(auth: SetupManager, head_id: str, body: Input) -> FeeHeadOut:
    return await setup.save_head(auth, parse_body(FeeHeadIn, body), head_id)


@router.post("/fee-plans", status_code=201)
async def post_fee_plan(auth: SetupManager, body: Input) -> FeePlanOut:
    return await setup.save_plan(auth, parse_body(FeePlanIn, body, plan_problems))


@router.put("/fee-plans/{plan_id}")
async def put_fee_plan(auth: SetupManager, plan_id: str, body: Input) -> FeePlanOut:
    return await setup.save_plan(auth, parse_body(FeePlanIn, body, plan_problems), plan_id)


@router.post("/concessions", status_code=201)
async def post_concession(auth: SetupManager, body: Input, cipher: Cipher) -> ConcessionOut:
    return await setup.add_concession(auth, parse_body(ConcessionIn, body, concession_problems), cipher)


@router.post("/concessions/{concession_id}/end")
async def post_concession_end(auth: SetupManager, concession_id: str, body: Input, cipher: Cipher) -> ConcessionOut:
    return await setup.end_concession(auth, concession_id, parse_body(ConcessionEndIn, body), cipher)


@router.post("/fee-invoices/preview")
async def preview_fee_invoices(auth: SetupManager, body: Input) -> InvoiceRunOut:
    return await billing.preview(auth, parse_body(InvoiceRunIn, body, run_problems))


@router.post("/fee-invoices", status_code=201)
async def post_fee_invoices(auth: SetupManager, body: Input) -> InvoicePostOut:
    return await billing.post(auth, parse_body(InvoicePostIn, body, run_problems))


@router.post("/fee-invoices/{invoice_id}/void")
async def void_fee_invoice(auth: SetupManager, invoice_id: str) -> FeeInvoiceOut:
    return await billing.void(auth, invoice_id)


@router.post("/fee-refunds", status_code=201)
async def post_fee_refund(auth: SetupManager, body: Input, cipher: Cipher) -> FeeRefundOut:
    return await refunds.request_refund(auth, parse_body(RefundIn, body), cipher)


@router.post("/fee-refunds/{refund_id}/decide")
async def decide_fee_refund(auth: SetupManager, refund_id: str, body: Input, cipher: Cipher) -> FeeRefundOut:
    return await refunds.decide(auth, refund_id, parse_body(RefundDecisionIn, body), cipher)


@router.get("/fee-payments/{payment_id}/receipt")
async def get_fee_receipt(auth: Member, payment_id: str, response: Response) -> ReceiptOut:
    response.headers["Cache-Control"] = "private, no-store"
    return await refunds.receipt(auth, payment_id)
