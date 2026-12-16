"""M63 service desk catalogue, requests, events and AI suggestions (NEX-450)."""

import sqlalchemy as sa
from alembic import op

revision = "0087_service_desk"
down_revision = "0086_practical_signoff"
branch_labels = None
depends_on = None

TABLES = ("service_catalogue_items", "service_requests", "service_request_events", "service_desk_ai_suggestions")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def _tenant_ref(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants"))


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m63_distinct_ids(ids text[], maximum integer) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT cardinality(ids) = 0 OR (
                array_ndims(ids) = 1 AND array_lower(ids, 1) = 1 AND cardinality(ids) <= maximum
                AND (SELECT count(DISTINCT id) = cardinality(ids) FROM unnest(ids) AS id)
                AND NOT EXISTS (SELECT 1 FROM unnest(ids) AS id WHERE length(id) NOT BETWEEN 1 AND 128)
            )
        $$
        """)
    op.execute(f"""
        CREATE FUNCTION m63_reasons_valid(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(reasons) = 1 AND array_lower(reasons, 1) = 1
                AND cardinality(reasons) BETWEEN 1 AND 5
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(reasons) AS reason
                    WHERE reason IS NULL OR {_UTF16_LENGTH.format(column="reason")} NOT BETWEEN 1 AND 300
                        OR reason <> btrim(reason, {_WHITESPACE})
                )
        $$
        """)
    op.execute("""
        CREATE FUNCTION m63_staff_profile_allowed(tenant text, profile text, named varchar[] DEFAULT '{}')
        RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
        AS $$
            SELECT NOT (profile = ANY(named)) AND EXISTS (
                SELECT 1 FROM public.role_profiles r
                WHERE r.id = profile AND r.tenant_id = tenant AND r.kind = 'staff'
                    AND NOT (r.person_id = ANY(named))
            )
        $$
        """)
    table = "service_catalogue_items"
    name_length = _UTF16_LENGTH.format(column="name")
    op.create_table(
        table,
        sa.Column("institution_id", sa.String(length=128), nullable=True),
        sa.Column("code", sa.String(length=30), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("category", sa.String(length=10), nullable=False),
        sa.Column("audience", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("owner_role_code", sa.String(length=100), nullable=False),
        sa.Column("sla_first_response_hours", sa.Integer(), nullable=False),
        sa.Column("sla_resolve_hours", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(
            table,
            "audience_valid",
            "cardinality(audience) >= 1 AND m63_distinct_ids(audience, 4) "
            "AND audience <@ ARRAY['learner', 'guardian', 'staff', 'public']",
        ),
        _check(
            table, "category_valid", "category IN ('academic', 'finance', 'it', 'facilities', 'hr', 'welfare', 'other')"
        ),
        _check(table, "code_valid", "code ~ '^[A-Z0-9-]{2,30}$'"),
        _check(table, "name_valid", f"{name_length} BETWEEN 1 AND 200 AND name = btrim(name, {_WHITESPACE})"),
        _check(
            table,
            "owner_role_code_valid",
            f"{_UTF16_LENGTH.format(column='owner_role_code')} BETWEEN 1 AND 100 "
            f"AND owner_role_code = btrim(owner_role_code, {_WHITESPACE})",
        ),
        _check(table, "first_response_valid", "sla_first_response_hours BETWEEN 1 AND 720"),
        _check(table, "resolve_valid", "sla_resolve_hours BETWEEN sla_first_response_hours AND 2160"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _ref(table, "institution_id", "institutions"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_service_catalogue_items_ref_tenant"),
    )
    table = "service_requests"
    op.create_table(
        table,
        sa.Column("reference", sa.String(length=13), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=9), nullable=False),
        sa.Column("catalogue_item_id", sa.String(length=128), nullable=True),
        sa.Column("raised_by_person_id", sa.String(length=128), nullable=True),
        sa.Column("anonymous", sa.Boolean(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("named_person_ids", sa.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("assigned_to_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("priority", sa.String(length=6), nullable=False),
        sa.Column("status", sa.String(length=11), nullable=False),
        sa.Column("first_responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_by", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sla_breached", sa.Boolean(), nullable=False),
        sa.Column("attachment_file_ids", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "catalogue_item_id_present", "(catalogue_item_id IS NOT NULL) = (kind = 'request')"),
        _check(table, "resolved_at_present", "(resolved_at IS NOT NULL) = (status IN ('resolved', 'closed'))"),
        _check(table, "anonymous_kind_valid", "NOT anonymous OR kind = 'grievance'"),
        _check(table, "body_sealed", "body ~ '^v1:'"),
        _check(table, "named_kind_valid", "kind = 'grievance' OR cardinality(named_person_ids) = 0"),
        _check(table, "kind_valid", "kind IN ('request', 'complaint', 'grievance')"),
        _check(table, "priority_valid", "priority IN ('low', 'normal', 'high', 'urgent')"),
        _check(table, "reference_valid", "reference ~ '^SR-[0-9]{4,10}$'"),
        _check(
            table, "status_valid", "status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed', 'withdrawn')"
        ),
        _check(table, "subject_sealed", "subject ~ '^v1:'"),
        _check(table, "anonymous_raiser_valid", "anonymous = (raised_by_person_id IS NULL)"),
        _check(
            table,
            "assignee_not_named",
            "assigned_to_staff_profile_id IS NULL OR "
            "m63_staff_profile_allowed(tenant_id, assigned_to_staff_profile_id, named_person_ids)",
        ),
        _check(table, "first_responded_at_valid", "first_responded_at >= created_at"),
        _check(table, "attachment_files_valid", "m63_distinct_ids(attachment_file_ids, 5)"),
        _check(table, "named_people_valid", "m63_distinct_ids(named_person_ids, 10)"),
        _check(table, "resolved_at_valid", "resolved_at >= created_at"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _ref(table, "assigned_to_staff_profile_id", "role_profiles"),
        _ref(table, "catalogue_item_id", "service_catalogue_items"),
        _ref(table, "raised_by_person_id", "people"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_service_requests_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_service_requests_tenant_client"),
        sa.UniqueConstraint("tenant_id", "reference", name="uq_service_requests_tenant_reference"),
    )
    op.create_index("ix_service_requests_raiser", table, ["tenant_id", "raised_by_person_id", "id"])
    table = "service_request_events"
    op.create_table(
        table,
        sa.Column("service_request_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=13), nullable=False),
        sa.Column("visibility", sa.String(length=9), nullable=False),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("from_status", sa.String(length=11), nullable=True),
        sa.Column("to_status", sa.String(length=11), nullable=True),
        sa.Column("actor_person_id", sa.String(length=128), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "from_status_present", "(from_status IS NOT NULL) = (kind = 'status_change')"),
        _check(table, "to_status_present", "(to_status IS NOT NULL) = (kind = 'status_change')"),
        _check(
            table,
            "from_status_valid",
            "from_status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed', 'withdrawn')",
        ),
        _check(table, "kind_valid", "kind IN ('comment', 'status_change', 'assignment', 'escalation')"),
        _check(table, "text_sealed", "text ~ '^v1:'"),
        _check(
            table,
            "to_status_valid",
            "to_status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed', 'withdrawn')",
        ),
        _check(table, "visibility_valid", "visibility IN ('requester', 'internal')"),
        _ref(table, "actor_person_id", "people"),
        _ref(table, "service_request_id", "service_requests"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_service_request_events")),
    )
    op.create_index("ix_service_request_events_request", table, ["tenant_id", "service_request_id", "id"])
    op.execute("""
        CREATE FUNCTION m63_suggestion_allowed(tenant text, request_id text) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
        AS $m63$
            SELECT EXISTS (
                SELECT 1 FROM public.service_requests r
                WHERE r.id = request_id AND r.tenant_id = tenant AND r.kind <> 'grievance'
            )
        $m63$
        """)
    # A request cannot change kind after creation, including after a suggestion has been attached.
    op.execute("""
        CREATE FUNCTION m63_request_kind_fixed() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog
        AS $m63$
        BEGIN
            RAISE EXCEPTION 'Service request kind is immutable' USING ERRCODE = 'check_violation';
        END;
        $m63$
        """)
    op.execute("""
        CREATE TRIGGER service_request_kind_fixed BEFORE UPDATE ON service_requests
        FOR EACH ROW WHEN (OLD.kind IS DISTINCT FROM NEW.kind) EXECUTE FUNCTION m63_request_kind_fixed()
        """)
    table = "service_desk_ai_suggestions"
    op.create_table(
        table,
        sa.Column("service_request_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=12), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("suggested_catalogue_item_id", sa.String(length=128), nullable=True),
        sa.Column("suggested_priority", sa.String(length=6), nullable=True),
        sa.Column("draft_text", sa.Text(), nullable=True),
        sa.Column("reasons", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=8), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (decision <> 'pending')"),
        _check(
            table,
            "decided_by_staff_profile_id_present",
            "(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')",
        ),
        _check(table, "draft_text_present", "(draft_text IS NOT NULL) = (kind = 'answer_draft')"),
        _check(table, "decision_valid", "decision IN ('pending', 'accepted', 'edited', 'rejected')"),
        _check(table, "draft_text_sealed", "draft_text ~ '^v1:'"),
        _check(
            table,
            "triage_fields_valid",
            "kind = 'triage' OR (suggested_catalogue_item_id IS NULL AND suggested_priority IS NULL)",
        ),
        _check(table, "kind_valid", "kind IN ('triage', 'answer_draft')"),
        _check(table, "suggested_priority_valid", "suggested_priority IN ('low', 'normal', 'high', 'urgent')"),
        _check(table, "ai_generated_true", "ai_generated"),
        _check(table, "decided_at_valid", "decided_at >= created_at"),
        _check(
            table,
            "decider_staff_profile_valid",
            "decided_by_staff_profile_id IS NULL OR m63_staff_profile_allowed(tenant_id, decided_by_staff_profile_id)",
        ),
        _check(table, "reasons_valid", "m63_reasons_valid(reasons)"),
        _check(table, "request_kind_valid", "m63_suggestion_allowed(tenant_id, service_request_id)"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _ref(table, "service_request_id", "service_requests"),
        _ref(table, "suggested_catalogue_item_id", "service_catalogue_items"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_service_desk_ai_suggestions")),
    )
    op.create_index("ix_service_desk_ai_suggestions_request", table, ["tenant_id", "service_request_id", "id"])
    for table in TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON service_requests TO nexus_app")
    op.execute("GRANT INSERT ON service_request_events TO nexus_app")
    op.execute("GRANT UPDATE ON service_desk_ai_suggestions TO nexus_app")


def downgrade() -> None:
    op.drop_table("service_desk_ai_suggestions")
    op.execute("DROP FUNCTION m63_suggestion_allowed(text, text)")
    for table in reversed(TABLES[:-1]):
        op.drop_table(table)
    op.execute("DROP FUNCTION m63_request_kind_fixed()")
    op.execute("DROP FUNCTION m63_staff_profile_allowed(text, text, varchar[])")
    op.execute("DROP FUNCTION m63_reasons_valid(text[])")
    op.execute("DROP FUNCTION m63_distinct_ids(text[], integer)")
