"""Payments that belong only to invoices in reach (NEX-880)."""

from sqlalchemy import Select, func, select

from nexus.modules.m18.models import FeePayment


def payments_within(invoices: Select[str]) -> Select[str]:
    """A combined payment shows its total and every invoice id, so all of them must be among `invoices`."""
    paid = select(FeePayment.id, func.unnest(FeePayment.invoice_ids).label("invoice_id")).subquery()
    hidden = select(paid.c.id).where(paid.c.invoice_id.not_in(invoices))
    return select(FeePayment.id).where(FeePayment.id.not_in(hidden))
