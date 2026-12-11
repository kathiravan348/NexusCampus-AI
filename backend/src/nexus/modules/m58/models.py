"""Tenant-owned M58 procurement records."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy import CheckConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

SAFE_INT = 9_007_199_254_740_991
EMAIL_PATTERN = r"^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$"
_EMAIL_SQL = EMAIL_PATTERN.replace("'", "''")
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_CURRENCY = "currency COLLATE \"C\" ~ '^[A-Z]{3}$'"
_LINES = "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END"
_DECIDED = "status IN ('approved', 'rejected')"
_ORDER_STATUS = "status IN ('draft', 'issued', 'partially_received', 'received', 'closed', 'cancelled')"
_INVOICE_STATUS = "status IN ('received', 'matched', 'mismatch', 'approved', 'paid', 'rejected')"


class ProcurementRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


def _ref(table: str, column: str, *matching: str) -> sa.ForeignKeyConstraint:
    targets = [f"{table}.{key}" for key in ("id", "tenant_id", *matching)]
    return sa.ForeignKeyConstraint([column, "tenant_id", *matching], targets)


def _trimmed(column: str) -> str:
    return f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})"


def _required_note(status: str, column: str) -> CheckConstraint:
    rule = f"(status = '{status}') = ({column} IS NOT NULL) AND ({_trimmed(column)})"
    return CheckConstraint(rule, name=f"{column}_valid")


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


class Vendor(ProcurementRow, Base):
    __tablename__ = "vendors"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_vendors_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_vendors_tenant_code"),
        CheckConstraint(_trimmed("name"), name="name_valid"),
        CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9-]{2,20}$'", name="code_valid"),
        CheckConstraint(_trimmed("contact_name"), name="contact_name_valid"),
        CheckConstraint(f"contact_email COLLATE \"C\" ~ '{_EMAIL_SQL}'", name="contact_email_valid"),
        CheckConstraint(f"phone = btrim(phone, {_WHITESPACE})", name="phone_valid"),
        CheckConstraint("tax_id_last4 COLLATE \"C\" ~ '^[A-Z0-9]{4}$'", name="tax_id_last4_valid"),
        CheckConstraint("bank_account_last4 COLLATE \"C\" ~ '^[0-9]{4}$'", name="bank_account_last4_valid"),
        CheckConstraint(
            "einvoice_provider_key COLLATE \"C\" ~ '^[a-z0-9_]{2,40}$'", name="einvoice_provider_key_valid"
        ),
        CheckConstraint(_trimmed("external_ref"), name="external_ref_valid"),
        CheckConstraint("status IN ('active', 'blocked')", name="status_valid"),
        _updated(),
    )
    name: Mapped[str] = mapped_column(sa.String(200))
    code: Mapped[str] = mapped_column(sa.String(20))
    contact_name: Mapped[str | None] = mapped_column(sa.String(200))
    contact_email: Mapped[str | None] = mapped_column(sa.String(254))
    phone: Mapped[str | None] = mapped_column(sa.String(30))
    tax_id_last4: Mapped[str | None] = mapped_column(sa.String(4))
    bank_account_last4: Mapped[str | None] = mapped_column(sa.String(4))
    einvoice_provider_key: Mapped[str | None] = mapped_column(sa.String(40))
    external_ref: Mapped[str | None] = mapped_column(sa.String(100))
    status: Mapped[str] = mapped_column(sa.String(7))


class PurchaseRequisition(ProcurementRow, Base):
    __tablename__ = "purchase_requisitions"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_purchase_requisitions_ref_tenant"),
        sa.UniqueConstraint("id", "tenant_id", "currency", name="uq_purchase_requisitions_ref_currency"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_purchase_requisitions_tenant_number"),
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "requested_by_staff_profile_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("number COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name="number_valid"),
        CheckConstraint(_trimmed("purpose"), name="purpose_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint("status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')", name="status_valid"),
        CheckConstraint(_LINES, name="lines_valid"),
        CheckConstraint("(status = 'draft') = (submitted_at IS NULL)", name="submitted_valid"),
        CheckConstraint(f"({_DECIDED}) = (decided_by_staff_profile_id IS NOT NULL)", name="decider_valid"),
        CheckConstraint(
            f"({_DECIDED}) = (decided_at IS NOT NULL) AND decided_at >= submitted_at", name="decided_valid"
        ),
        CheckConstraint("decided_by_staff_profile_id <> requested_by_staff_profile_id", name="separate_decider"),
        CheckConstraint(
            f"(status <> 'rejected' OR decision_note IS NOT NULL) AND ({_trimmed('decision_note')})",
            name="decision_note_valid",
        ),
        _updated(),
        sa.Index("ix_purchase_requisitions_requester", "tenant_id", "requested_by_staff_profile_id", "id"),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    number: Mapped[str] = mapped_column(sa.String(30))
    requested_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    purpose: Mapped[str] = mapped_column(sa.String(500))
    currency: Mapped[str] = mapped_column(sa.String(3))
    status: Mapped[str] = mapped_column(sa.String(9))
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB)
    submitted_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    decision_note: Mapped[str | None] = mapped_column(sa.String(500))


class VendorQuote(ProcurementRow, Base):
    __tablename__ = "vendor_quotes"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_vendor_quotes_ref_tenant"),
        sa.UniqueConstraint("id", "tenant_id", "requisition_id", name="uq_vendor_quotes_ref_requisition"),
        sa.UniqueConstraint("id", "tenant_id", "requisition_id", "vendor_id", name="uq_vendor_quotes_ref_vendor"),
        _ref("purchase_requisitions", "requisition_id", "currency"),
        _ref("vendors", "vendor_id"),
        CheckConstraint(_trimmed("quote_ref"), name="quote_ref_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint(_LINES, name="lines_valid"),
        CheckConstraint(f"total_amount BETWEEN 0 AND {SAFE_INT}", name="total_valid"),
        CheckConstraint("file_id <> ''", name="file_id_valid"),
        _updated(),
        sa.Index("ix_vendor_quotes_requisition", "tenant_id", "requisition_id", "id"),
    )
    requisition_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    vendor_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    quote_ref: Mapped[str] = mapped_column(sa.String(60))
    currency: Mapped[str] = mapped_column(sa.String(3))
    valid_until: Mapped[date] = mapped_column(sa.Date)
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB)
    total_amount: Mapped[int] = mapped_column(sa.BigInteger)
    file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    received_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class ProcurementQuoteComparison(StaffRow, Base):
    __tablename__ = "procurement_quote_comparisons"
    __table_args__ = (
        _ref("purchase_requisitions", "requisition_id"),
        _ref("vendor_quotes", "recommended_quote_id", "requisition_id"),
        _ref("vendor_quotes", "chosen_quote_id", "requisition_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("ai_generated", name="ai_generated_valid"),
        CheckConstraint("m58_ranked_quotes_ok(ranked_quote_ids)", name="ranked_quotes_valid"),
        CheckConstraint("recommended_quote_id = ranked_quote_ids[1]", name="recommendation_valid"),
        CheckConstraint("m58_reasons_ok(reasons)", name="reasons_valid"),
        CheckConstraint("decision IN ('pending', 'accepted', 'overridden', 'rejected')", name="decision_valid"),
        CheckConstraint("(decision = 'overridden') = (chosen_quote_id IS NOT NULL)", name="chosen_present"),
        CheckConstraint(
            "chosen_quote_id <> recommended_quote_id AND chosen_quote_id = ANY(ranked_quote_ids)", name="chosen_valid"
        ),
        CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="decider_valid"),
        CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL) AND decided_at >= created_at", name="decided_valid"
        ),
        sa.Index("ix_procurement_quote_comparisons_requisition", "tenant_id", "requisition_id", "id"),
    )
    requisition_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    ai_generated: Mapped[bool] = mapped_column(sa.Boolean)
    ranked_quote_ids: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    recommended_quote_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    reasons: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    decision: Mapped[str] = mapped_column(sa.String(10))
    chosen_quote_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class PurchaseOrder(ProcurementRow, Base):
    __tablename__ = "purchase_orders"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_purchase_orders_ref_tenant"),
        sa.UniqueConstraint("id", "tenant_id", "vendor_id", "currency", name="uq_purchase_orders_ref_vendor"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_purchase_orders_tenant_number"),
        _ref("institutions", "institution_id"),
        _ref("purchase_requisitions", "requisition_id", "currency"),
        _ref("vendors", "vendor_id"),
        _ref("vendor_quotes", "vendor_quote_id", "requisition_id", "vendor_id"),
        _ref("role_profiles", "issued_by_staff_profile_id"),
        CheckConstraint("number COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name="number_valid"),
        CheckConstraint(_ORDER_STATUS, name="status_valid"),
        CheckConstraint(_LINES, name="lines_valid"),
        CheckConstraint(
            f"total_amount BETWEEN 0 AND {SAFE_INT} AND m58_order_total_ok(lines, total_amount)", name="total_valid"
        ),
        CheckConstraint("(issued_by_staff_profile_id IS NULL) = (issued_at IS NULL)", name="issuer_valid"),
        CheckConstraint("status = 'cancelled' OR (status = 'draft') = (issued_at IS NULL)", name="issued_valid"),
        _required_note("cancelled", "cancel_reason"),
        _updated(),
    )
    institution_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    number: Mapped[str] = mapped_column(sa.String(30))
    requisition_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    vendor_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    vendor_quote_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(sa.String(3))
    status: Mapped[str] = mapped_column(sa.String(18))
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB)
    total_amount: Mapped[int] = mapped_column(sa.BigInteger)
    issued_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    issued_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(sa.String(300))


class GoodsReceipt(StaffRow, Base):
    __tablename__ = "goods_receipts"
    __table_args__ = (
        _ref("purchase_orders", "purchase_order_id"),
        _ref("inventory_stores", "store_id"),
        _ref("role_profiles", "received_by_staff_profile_id"),
        CheckConstraint(_LINES, name="lines_valid"),
        CheckConstraint("created_at >= received_at", name="received_valid"),
        CheckConstraint("delivery_note_file_id <> ''", name="file_id_valid"),
        sa.Index("ix_goods_receipts_order", "tenant_id", "purchase_order_id", "id"),
    )
    purchase_order_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    store_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    received_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    received_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB)
    delivery_note_file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))


class VendorInvoice(ProcurementRow, Base):
    __tablename__ = "vendor_invoices"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", "purchase_order_id", name="uq_vendor_invoices_ref_order"),
        _ref("purchase_orders", "purchase_order_id", "vendor_id", "currency"),
        _ref("role_profiles", "approved_by_staff_profile_id"),
        CheckConstraint(_trimmed("invoice_number"), name="invoice_number_valid"),
        CheckConstraint("due_date >= invoice_date", name="due_date_valid"),
        CheckConstraint(
            f"subtotal_amount >= 0 AND tax_amount >= 0 AND total_amount BETWEEN 0 AND {SAFE_INT} "
            "AND total_amount = subtotal_amount::numeric + tax_amount",
            name="amounts_valid",
        ),
        CheckConstraint("file_id <> ''", name="file_id_valid"),
        CheckConstraint(_INVOICE_STATUS, name="status_valid"),
        CheckConstraint(
            "(status IN ('approved','paid')) = (approved_by_staff_profile_id IS NOT NULL) AND "
            "(status IN ('approved','paid')) = (approved_at IS NOT NULL)",
            name="approval_valid",
        ),
        _required_note("rejected", "rejection_note"),
        _updated(),
        sa.Index("ix_vendor_invoices_order", "tenant_id", "purchase_order_id", "id"),
    )
    vendor_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    purchase_order_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    invoice_number: Mapped[str] = mapped_column(sa.String(60))
    invoice_date: Mapped[date] = mapped_column(sa.Date)
    due_date: Mapped[date] = mapped_column(sa.Date)
    currency: Mapped[str] = mapped_column(sa.String(3))
    subtotal_amount: Mapped[int] = mapped_column(sa.BigInteger)
    tax_amount: Mapped[int] = mapped_column(sa.BigInteger)
    total_amount: Mapped[int] = mapped_column(sa.BigInteger)
    file_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    status: Mapped[str] = mapped_column(sa.String(8))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    rejection_note: Mapped[str | None] = mapped_column(sa.String(300))


class PurchaseThreeWayMatch(Base):
    __tablename__ = "purchase_three_way_matches"
    __table_args__ = (
        sa.PrimaryKeyConstraint("tenant_id", "vendor_invoice_id"),
        _ref("vendor_invoices", "vendor_invoice_id", "purchase_order_id"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint(
            f"ordered_amount BETWEEN 0 AND {SAFE_INT} AND received_amount BETWEEN 0 AND {SAFE_INT} "
            f"AND invoiced_amount BETWEEN 0 AND {SAFE_INT}",
            name="amounts_valid",
        ),
        CheckConstraint(_LINES, name="lines_valid"),
        CheckConstraint("result IN ('match','quantity_mismatch','price_mismatch')", name="result_valid"),
        CheckConstraint("result <> 'match' OR invoiced_amount = ordered_amount", name="match_valid"),
        sa.Index("ix_purchase_three_way_matches_order", "tenant_id", "purchase_order_id", "vendor_invoice_id"),
    )
    tenant_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"))
    vendor_invoice_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    purchase_order_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    currency: Mapped[str] = mapped_column(sa.String(3))
    ordered_amount: Mapped[int] = mapped_column(sa.BigInteger)
    received_amount: Mapped[int] = mapped_column(sa.BigInteger)
    invoiced_amount: Mapped[int] = mapped_column(sa.BigInteger)
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB)
    result: Mapped[str] = mapped_column(sa.String(17))
    computed_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
