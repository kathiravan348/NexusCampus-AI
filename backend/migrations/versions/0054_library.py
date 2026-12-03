"""Add the tenant library catalogue and circulation records."""

from alembic import op
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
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

revision = "0054_library"
down_revision = "0053_media_portfolios"
branch_labels = None
depends_on = None

ID_LENGTH = 128
TABLES = ["catalogue_records", "library_copies", "loans", "holds", "library_fines", "reading_recommendations"]


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def upgrade() -> None:
    op.execute("""CREATE FUNCTION m39_text_list_valid(items text[], max_chars integer)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT cardinality(items) <= 20 AND NOT EXISTS (
        SELECT FROM unnest(items) AS i(value)
        WHERE value IS NULL OR value <> btrim(value) OR length(value) NOT BETWEEN 1 AND max_chars
    )
$$""")
    op.execute("""CREATE FUNCTION m39_isbn_valid(isbn text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT CASE
        WHEN isbn ~ '^[0-9]{9}[0-9X]$' THEN
            (SELECT sum((11-i) * CASE substr(isbn,i,1) WHEN 'X' THEN 10 ELSE substr(isbn,i,1)::int END)
             FROM generate_series(1,10) i) % 11 = 0
        WHEN isbn ~ '^[0-9]{13}$' THEN
            (SELECT sum(substr(isbn,i,1)::int * CASE WHEN i % 2 = 1 THEN 1 ELSE 3 END)
             FROM generate_series(1,13) i) % 10 = 0
        ELSE false END
$$""")
    op.create_table(
        "catalogue_records",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("institution_id", String(ID_LENGTH), nullable=False),
        Column("kind", String(24), nullable=False),
        Column("title", String(500), nullable=False),
        Column("authors", ARRAY(Text()), nullable=False),
        Column("isbn", String(13), nullable=True),
        Column("publisher", String(200), nullable=True),
        Column("year", Integer(), nullable=True),
        Column("language", String(64), nullable=False),
        Column("subjects", ARRAY(Text()), nullable=False),
        Column("classification", String(50), nullable=True),
        Column("summary", Text(), nullable=False),
        Column("digital_access", JSONB(none_as_null=True), nullable=True),
        Column("source", String(16), nullable=False),
        Column("confirmed_by_staff_profile_id", String(ID_LENGTH), nullable=True),
        Column("created_at", DateTime(timezone=True), nullable=False),
        Column("updated_at", DateTime(timezone=True), nullable=False),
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
    op.create_table(
        "library_copies",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("record_id", String(ID_LENGTH), nullable=False),
        Column("barcode", String(32), nullable=False),
        Column("campus_id", String(ID_LENGTH), nullable=True),
        Column("shelf", String(50), nullable=True),
        Column("status", String(16), nullable=False),
        Column("acquired_on", Date(), nullable=True),
        Column("price", BigInteger(), nullable=True),
        Column("currency", String(3), nullable=True),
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
    op.create_table(
        "loans",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("copy_id", String(ID_LENGTH), nullable=False),
        Column("borrower_profile_id", String(ID_LENGTH), nullable=False),
        Column("borrower_kind", String(12), nullable=False),
        Column("issued_at", DateTime(timezone=True), nullable=False),
        Column("due_on", Date(), nullable=False),
        Column("renewals", Integer(), nullable=False),
        Column("status", String(12), nullable=False),
        Column("returned_at", DateTime(timezone=True), nullable=True),
        Column("issued_by_staff_profile_id", String(ID_LENGTH), nullable=False),
        Column("client_id", Uuid(as_uuid=False), nullable=False),
        Column("device_id", String(ID_LENGTH), nullable=True),
        Column("request_user_id", String(ID_LENGTH), nullable=True),
        Column("request_key", String(255), nullable=True),
        Column("action_keys", ARRAY(Text()), server_default=text("'{}'::text[]"), nullable=False),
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
    op.create_table(
        "holds",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("record_id", String(ID_LENGTH), nullable=False),
        Column("borrower_profile_id", String(ID_LENGTH), nullable=False),
        Column("placed_at", DateTime(timezone=True), nullable=False),
        Column("position", Integer(), nullable=False),
        Column("status", String(16), nullable=False),
        Column("ready_until", DateTime(timezone=True), nullable=True),
        Column("request_user_id", String(ID_LENGTH), nullable=True),
        Column("request_key", String(255), nullable=True),
        Column("action_keys", ARRAY(Text()), server_default=text("'{}'::text[]"), nullable=False),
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
    op.create_table(
        "library_fines",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("loan_id", String(ID_LENGTH), nullable=False),
        Column("borrower_profile_id", String(ID_LENGTH), nullable=False),
        Column("reason", String(16), nullable=False),
        Column("amount", BigInteger(), nullable=False),
        Column("currency", String(3), nullable=False),
        Column("status", String(16), nullable=False),
        Column("fee_invoice_id", String(ID_LENGTH), nullable=True),
        Column("desk_receipt_number", String(32), nullable=True),
        Column("waived_by_staff_profile_id", String(ID_LENGTH), nullable=True),
        Column("waive_reason", String(300), nullable=True),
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
    op.create_table(
        "reading_recommendations",
        Column("id", String(ID_LENGTH), primary_key=True),
        Column("tenant_id", String(ID_LENGTH), ForeignKey("tenants.id"), nullable=False),
        Column("borrower_profile_id", String(ID_LENGTH), nullable=False),
        Column("record_id", String(ID_LENGTH), nullable=False),
        Column("reason", String(300), nullable=False),
        Column("ai_generated", Boolean(), nullable=False),
        Column("tier", String(16), nullable=False),
        Column("created_at", DateTime(timezone=True), nullable=False),
        _fk("borrower_profile_id", "role_profiles"),
        _fk("record_id", "catalogue_records"),
        UniqueConstraint("id", "tenant_id", name="uq_reading_recommendations_ref_tenant"),
        CheckConstraint("reason = btrim(reason) AND length(reason) BETWEEN 1 AND 300", name="reason_valid"),
        CheckConstraint("ai_generated", name="ai_valid"),
        CheckConstraint("tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')", name="tier_valid"),
    )
    for table in TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        predicate = "tenant_id = current_setting('app.tenant_id', true)"
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({predicate}) WITH CHECK ({predicate})")
        op.execute(f"REVOKE ALL ON {table} FROM nexus_app")
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON loans, holds, library_copies TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m39_isbn_valid(text)")
    op.execute("DROP FUNCTION m39_text_list_valid(text[], integer)")
