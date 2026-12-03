"""Tenant-scoped library records. Replay metadata stays on the circulation rows."""

from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


class LibraryRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class CatalogueRecord(LibraryRow, Base):
    __tablename__ = "catalogue_records"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        _fk("confirmed_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_catalogue_records_ref_tenant"),
        CheckConstraint(
            "kind IN ('book', 'ebook', 'journal', 'audio', 'video', 'digital_resource')",
            name="kind_valid",
        ),
        CheckConstraint("source IN ('manual', 'isbn_lookup', 'ai_photo')", name="source_valid"),
        CheckConstraint("title = btrim(title) AND length(title) BETWEEN 1 AND 500", name="title_valid"),
        CheckConstraint("m39_text_list_valid(authors, 200)", name="authors_valid"),
        CheckConstraint("m39_text_list_valid(subjects, 100)", name="subjects_valid"),
        CheckConstraint("m39_isbn_valid(isbn)", name="isbn_valid"),
        CheckConstraint("year BETWEEN 1000 AND 2100", name="year_valid"),
        CheckConstraint("publisher = btrim(publisher) AND length(publisher) BETWEEN 1 AND 200", name="publisher_valid"),
        CheckConstraint(
            "classification = btrim(classification) AND length(classification) BETWEEN 1 AND 50",
            name="classification_valid",
        ),
        CheckConstraint("summary = btrim(summary) AND length(summary) BETWEEN 0 AND 4000", name="summary_valid"),
        CheckConstraint("(kind IN ('ebook','digital_resource')) = (digital_access IS NOT NULL)", name="digital_kind"),
        CheckConstraint(
            "jsonb_typeof(digital_access) = 'object' AND digital_access ?& "
            "ARRAY['provider','externalId'] AND (digital_access - 'provider' - 'externalId') = "
            "'{}'::jsonb AND jsonb_typeof(digital_access->'provider') = 'string' AND "
            "digital_access->>'provider' ~ '^[a-z][a-z0-9_-]{1,31}$' AND "
            "jsonb_typeof(digital_access->'externalId') = 'string' AND "
            "length(btrim(digital_access->>'externalId')) BETWEEN 1 AND 200",
            name="digital_valid",
        ),
        CheckConstraint(
            "(source <> 'manual') = (confirmed_by_staff_profile_id IS NOT NULL)",
            name="confirmation_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="updated_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(String(500))
    authors: Mapped[list[str]] = mapped_column(ARRAY(Text()))
    isbn: Mapped[str | None] = mapped_column(String(13))
    publisher: Mapped[str | None] = mapped_column(String(200))
    year: Mapped[int | None] = mapped_column(Integer())
    language: Mapped[str] = mapped_column(String(64))
    subjects: Mapped[list[str]] = mapped_column(ARRAY(Text()))
    classification: Mapped[str | None] = mapped_column(String(50))
    summary: Mapped[str] = mapped_column(Text())
    digital_access: Mapped[dict[str, str] | None] = mapped_column(JSONB(none_as_null=True))
    source: Mapped[str] = mapped_column(String(16))
    confirmed_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LibraryCopy(LibraryRow, Base):
    __tablename__ = "library_copies"
    __table_args__ = (
        _fk("record_id", "catalogue_records"),
        _fk("campus_id", "campuses"),
        UniqueConstraint("id", "tenant_id", name="uq_library_copies_ref_tenant"),
        UniqueConstraint("tenant_id", "barcode", name="uq_library_copies_barcode"),
        CheckConstraint("barcode ~ '^[A-Z0-9-]{4,32}$'", name="barcode_valid"),
        CheckConstraint("shelf = btrim(shelf) AND length(shelf) BETWEEN 1 AND 50", name="shelf_valid"),
        CheckConstraint(
            "status IN ('available', 'on_loan', 'on_hold', 'in_repair', 'lost', 'withdrawn')",
            name="status_valid",
        ),
        CheckConstraint(
            "(price IS NULL) = (currency IS NULL) AND price >= 0 AND currency ~ '^[A-Z]{3}$'",
            name="price_valid",
        ),
    )
    record_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    barcode: Mapped[str] = mapped_column(String(32))
    campus_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    shelf: Mapped[str | None] = mapped_column(String(50))
    status: Mapped[str] = mapped_column(String(16))
    acquired_on: Mapped[date | None] = mapped_column(Date())
    price: Mapped[int | None] = mapped_column(BigInteger())
    currency: Mapped[str | None] = mapped_column(String(3))


class Loan(LibraryRow, Base):
    __tablename__ = "loans"
    __table_args__ = (
        _fk("copy_id", "library_copies"),
        _fk("borrower_profile_id", "role_profiles"),
        _fk("issued_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_loans_ref_tenant"),
        UniqueConstraint("tenant_id", "client_id", name="uq_loans_client"),
        UniqueConstraint("tenant_id", "request_user_id", "request_key", name="uq_loans_request"),
        UniqueConstraint("id", "borrower_profile_id", "tenant_id", name="uq_loans_borrower_ref"),
        CheckConstraint("borrower_kind IN ('learner', 'staff')", name="kind_valid"),
        CheckConstraint("due_on >= (issued_at AT TIME ZONE 'UTC')::date", name="due_valid"),
        CheckConstraint("renewals BETWEEN 0 AND 3", name="renewals_valid"),
        CheckConstraint("status IN ('active', 'overdue', 'returned', 'lost')", name="status_valid"),
        CheckConstraint(
            "(status = 'returned') = (returned_at IS NOT NULL) AND returned_at >= issued_at",
            name="return_valid",
        ),
        CheckConstraint(
            "(request_key IS NULL) = (request_user_id IS NULL) AND length(request_key) BETWEEN 1 AND 255",
            name="request_key_valid",
        ),
    )
    copy_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    borrower_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    borrower_kind: Mapped[str] = mapped_column(String(12))
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    due_on: Mapped[date] = mapped_column(Date())
    renewals: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(12))
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    issued_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    client_id: Mapped[str] = mapped_column(Uuid(as_uuid=False))
    device_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))
    action_keys: Mapped[list[str]] = mapped_column(ARRAY(Text()), server_default=text("'{}'::text[]"))


class Hold(LibraryRow, Base):
    __tablename__ = "holds"
    __table_args__ = (
        _fk("record_id", "catalogue_records"),
        _fk("borrower_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_holds_ref_tenant"),
        UniqueConstraint("tenant_id", "request_user_id", "request_key", name="uq_holds_request"),
        CheckConstraint("position >= 1", name="position_valid"),
        CheckConstraint("status IN ('waiting', 'ready', 'fulfilled', 'cancelled', 'expired')", name="status_valid"),
        CheckConstraint(
            "(status = 'ready') = (ready_until IS NOT NULL) AND ready_until > placed_at",
            name="ready_valid",
        ),
        CheckConstraint(
            "(request_key IS NULL) = (request_user_id IS NULL) AND length(request_key) BETWEEN 1 AND 255",
            name="request_key_valid",
        ),
    )
    record_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    borrower_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    placed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    position: Mapped[int] = mapped_column(Integer())
    status: Mapped[str] = mapped_column(String(16))
    ready_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    request_user_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    request_key: Mapped[str | None] = mapped_column(String(255))
    action_keys: Mapped[list[str]] = mapped_column(ARRAY(Text()), server_default=text("'{}'::text[]"))


class LibraryFine(LibraryRow, Base):
    __tablename__ = "library_fines"
    __table_args__ = (
        _fk("borrower_profile_id", "role_profiles"),
        _fk("waived_by_staff_profile_id", "role_profiles"),
        ForeignKeyConstraint(
            ["loan_id", "borrower_profile_id", "tenant_id"],
            ["loans.id", "loans.borrower_profile_id", "loans.tenant_id"],
        ),
        UniqueConstraint("id", "tenant_id", name="uq_library_fines_ref_tenant"),
        CheckConstraint("reason IN ('overdue', 'lost', 'damage')", name="reason_valid"),
        CheckConstraint("amount >= 1 AND currency ~ '^[A-Z]{3}$'", name="amount_valid"),
        CheckConstraint("status IN ('open', 'invoiced', 'paid', 'waived')", name="status_valid"),
        CheckConstraint("desk_receipt_number ~ '^[A-Z0-9-]{3,32}$'", name="receipt_valid"),
        CheckConstraint(
            "CASE status WHEN 'invoiced' THEN fee_invoice_id IS NOT NULL AND desk_receipt_number IS "
            "NULL WHEN 'paid' THEN (fee_invoice_id IS NULL) <> (desk_receipt_number IS NULL) ELSE "
            "fee_invoice_id IS NULL AND desk_receipt_number IS NULL END",
            name="payment_valid",
        ),
        CheckConstraint(
            "(status = 'waived') = (waived_by_staff_profile_id IS NOT NULL) AND (status = 'waived') "
            "= (waive_reason IS NOT NULL)",
            name="waiver_valid",
        ),
        CheckConstraint(
            "waive_reason = btrim(waive_reason) AND length(waive_reason) BETWEEN 1 AND 300",
            name="waive_reason_valid",
        ),
    )
    loan_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    borrower_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    reason: Mapped[str] = mapped_column(String(16))
    amount: Mapped[int] = mapped_column(BigInteger())
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(16))
    fee_invoice_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    desk_receipt_number: Mapped[str | None] = mapped_column(String(32))
    waived_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    waive_reason: Mapped[str | None] = mapped_column(String(300))


class ReadingRecommendation(LibraryRow, Base):
    __tablename__ = "reading_recommendations"
    __table_args__ = (
        _fk("borrower_profile_id", "role_profiles"),
        _fk("record_id", "catalogue_records"),
        UniqueConstraint("id", "tenant_id", name="uq_reading_recommendations_ref_tenant"),
        CheckConstraint("reason = btrim(reason) AND length(reason) BETWEEN 1 AND 300", name="reason_valid"),
        CheckConstraint("ai_generated", name="ai_valid"),
        CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
    )
    borrower_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    record_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    reason: Mapped[str] = mapped_column(String(300))
    ai_generated: Mapped[bool] = mapped_column(Boolean())
    tier: Mapped[str] = mapped_column(String(16))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
