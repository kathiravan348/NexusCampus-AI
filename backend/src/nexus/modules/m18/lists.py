"""Fee invoices and payments as pages, the newest first (NEX-915; filters and order as `m18.ts`)."""

from typing import Any

from pydantic import BaseModel
from sqlalchemy import Select, func, select

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.school_day import day_at
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m18.models import FeeInvoice, FeePayment, FeeRefund
from nexus.modules.m18.places import payments_within
from nexus.modules.m18.schemas import FeeInvoiceOut, FeePaymentOut
from nexus.modules.m18.service import READ, family_learner_ids, not_found, stored


async def _page[Out: BaseModel](
    auth: Authorized, query: Any, order: Any, page: PageQuery, schema: type[Out]
) -> Page[Out]:
    db = auth.ctx.db
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    rows = await db.scalars(query.order_by(*order).limit(page.page_size).offset(page.offset))
    return Page.of([stored(schema, row) for row in rows], total or 0, page)


async def learners_seen(auth: Authorized) -> Select[str]:
    """Learners whose fees the reader may see: at the places of the right, or the own family."""
    family = await family_learner_ids(auth)
    return learners_at(auth, READ) if family is None else select(Learner.id).where(Learner.id.in_(family))


async def invoice_page(
    auth: Authorized, page: PageQuery, learner_id: str | None, status: str | None, due: str | None = None
) -> Page[FeeInvoiceOut]:
    """The newest first. `due`: `open` for all that wait for money, `overdue` for those past their day."""
    here = await learners_seen(auth)
    if learner_id is not None and await auth.ctx.db.scalar(here.where(Learner.id == learner_id)) is None:
        raise not_found()
    query = select(FeeInvoice).where(FeeInvoice.learner_id.in_(here))
    if learner_id is not None:
        query = query.where(FeeInvoice.learner_id == learner_id)
    if status is not None:
        query = query.where(FeeInvoice.status == status)
    if due is not None:
        query = query.where(FeeInvoice.status.in_(("issued", "part_paid")), FeeInvoice.total > FeeInvoice.paid)
    if due == "overdue":
        place = select(Learner.institution_id).where(Learner.id == FeeInvoice.learner_id)
        query = query.where(FeeInvoice.due_on < day_at(place.correlate(FeeInvoice).scalar_subquery()))
    newest = (FeeInvoice.issued_on.desc(), FeeInvoice.list_order.desc(), FeeInvoice.id)
    return await _page(auth, query, newest, page, FeeInvoiceOut)


async def payment_page(
    auth: Authorized, page: PageQuery, invoice_id: str | None, *, refunds: bool = False
) -> Page[FeePaymentOut]:
    """The newest first; with `refunds` only those that someone wants back."""
    visible = select(FeeInvoice.id).where(FeeInvoice.learner_id.in_(await learners_seen(auth)))
    if invoice_id is not None and await auth.ctx.db.scalar(visible.where(FeeInvoice.id == invoice_id)) is None:
        raise not_found()
    query = select(FeePayment).where(FeePayment.id.in_(payments_within(visible)))
    if invoice_id is not None:
        query = query.where(FeePayment.invoice_ids.any_() == invoice_id)
    if refunds:
        query = query.where(FeePayment.id.in_(select(FeeRefund.payment_id)))
    newest = (FeePayment.received_at.desc(), FeePayment.list_order.desc(), FeePayment.id)
    return await _page(auth, query, newest, page, FeePaymentOut)
