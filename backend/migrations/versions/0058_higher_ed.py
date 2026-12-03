"""Store M42 higher-ed academics and staff decisions."""

from alembic import op

revision = "0058_higher_ed"
down_revision = "0057_store"
branch_labels = None
depends_on = None

TABLES = (
    "program_requirements",
    "program_requirement_subjects",
    "registration_windows",
    "elective_registrations",
    "elective_registration_choices",
    "degree_audits",
    "degree_audit_requirements",
    "theses",
    "thesis_supervisors",
    "thesis_milestones",
    "path_advice",
    "path_advice_suggestions",
)
TENANT = "tenant_id = current_setting('app.tenant_id', true)"
ID = "varchar(128)"


def _table(
    name: str,
    columns: str,
    *,
    primary: str = "id",
    refs: tuple[tuple[str, str], ...] = (),
    checks: tuple[tuple[str, str], ...] = (),
    member: str = "",
) -> None:
    fields = [columns, f"tenant_id {ID} NOT NULL REFERENCES tenants(id)", f"PRIMARY KEY ({primary})"]
    if primary == "id":
        fields.extend((f"id {ID} NOT NULL", f"CONSTRAINT uq_{name}_ref_tenant UNIQUE (id, tenant_id)"))
    for column, target in refs:
        fields.append(f"FOREIGN KEY ({column}, tenant_id) REFERENCES {target}(id, tenant_id)")
    if member:
        fields.append(f"CONSTRAINT uq_{name}_member UNIQUE ({member})")
    fields.extend(f"CONSTRAINT ck_{name}_{label} CHECK ({rule})" for label, rule in checks)
    op.execute(f"CREATE TABLE {name} ({', '.join(fields)})")
    op.execute(f"CREATE INDEX ix_{name}_tenant_id ON {name} (tenant_id)")
    op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON {name} USING ({TENANT}) WITH CHECK ({TENANT})")
    op.execute(f"GRANT SELECT ON {name} TO nexus_app")


def _text(column: str, maximum: int) -> tuple[str, str]:
    return f"{column}_valid", f"{column} = btrim({column}) AND length({column}) BETWEEN 1 AND {maximum}"


def _credits(first: str, second: str) -> tuple[str, str]:
    return "credits_valid", f"m42_credits_valid({first}) AND m42_credits_valid({second})"


def _registration() -> None:
    _table(
        "program_requirements",
        f"""program_id {ID} NOT NULL, name varchar(200) NOT NULL, category varchar(20) NOT NULL,
        credit_system varchar(14) NOT NULL, min_credits numeric NOT NULL, max_credits numeric,
        effective_from_year_id {ID} NOT NULL""",
        refs=(("program_id", "programs"),),
        checks=(
            _text("name", 200),
            ("category_valid", "category IN ('core', 'elective', 'open_elective', 'ability_enhancement', "
             "'skill', 'project', 'other')"),
            ("credit_system_valid", "credit_system IN ('cbcs', 'ects', 'semester_hours', 'custom')"),
            _credits("min_credits", "max_credits"),
            ("credit_range_valid", "max_credits >= min_credits"),
        ),
    )
    _table(
        "program_requirement_subjects",
        f"requirement_id {ID} NOT NULL, position integer NOT NULL, subject_id {ID} NOT NULL",
        primary="requirement_id, position",
        refs=(("requirement_id", "program_requirements"), ("subject_id", "subjects")),
        member="requirement_id, subject_id",
        checks=(("position_valid", "position BETWEEN 1 AND 200"),),
    )
    _table(
        "registration_windows",
        f"""program_id {ID} NOT NULL, year_level_id {ID}, academic_year_id {ID} NOT NULL, period_id {ID},
        opens_at timestamptz NOT NULL, closes_at timestamptz NOT NULL,
        min_credits numeric NOT NULL, max_credits numeric NOT NULL, status varchar(6) NOT NULL""",
        refs=(("program_id", "programs"), ("year_level_id", "year_levels")),
        checks=(
            _credits("min_credits", "max_credits"),
            ("credit_range_valid", "max_credits >= min_credits"),
            ("closes_valid", "closes_at > opens_at"),
            ("status_valid", "status IN ('draft', 'open', 'closed')"),
        ),
    )
    _table(
        "elective_registrations",
        f"""window_id {ID} NOT NULL, learner_id {ID} NOT NULL, status varchar(10) NOT NULL,
        decided_by_staff_profile_id {ID}, decided_at timestamptz, client_id uuid NOT NULL,
        submitted_at timestamptz NOT NULL, decision_keys varchar(64)[] NOT NULL DEFAULT '{{}}'""",
        refs=(("window_id", "registration_windows"), ("learner_id", "learners"),
              ("decided_by_staff_profile_id", "role_profiles")),
        checks=(
            ("status_valid", "status IN ('submitted', 'confirmed', 'waitlisted', 'rejected', 'withdrawn')"),
            ("decision_valid", "(status IN ('confirmed', 'rejected')) = (decided_by_staff_profile_id IS NOT NULL) "
             "AND (status IN ('confirmed', 'rejected')) = (decided_at IS NOT NULL)"),
        ),
    )
    _table(
        "elective_registration_choices",
        f"registration_id {ID} NOT NULL, priority integer NOT NULL, subject_offering_id {ID} NOT NULL",
        primary="registration_id, priority",
        refs=(("registration_id", "elective_registrations"), ("subject_offering_id", "subject_offerings")),
        member="registration_id, subject_offering_id",
        checks=(("priority_valid", "priority BETWEEN 1 AND 20"),),
    )


def _audits() -> None:
    _table(
        "degree_audits",
        f"""learner_id {ID} NOT NULL, program_id {ID} NOT NULL, computed_at timestamptz NOT NULL,
        credits_earned numeric NOT NULL, credits_required numeric NOT NULL, gpa numeric,
        gpa_scale integer NOT NULL, eligible_to_graduate boolean NOT NULL""",
        refs=(("learner_id", "learners"), ("program_id", "programs")),
        checks=(
            _credits("credits_earned", "credits_required"),
            ("gpa_valid", "gpa_scale IN (4, 5, 10) AND gpa BETWEEN 0 AND gpa_scale"),
        ),
    )
    _table(
        "degree_audit_requirements",
        f"""audit_id {ID} NOT NULL, position integer NOT NULL, requirement_id {ID} NOT NULL,
        credits_earned numeric NOT NULL, credits_required numeric NOT NULL, satisfied boolean NOT NULL""",
        primary="audit_id, position",
        refs=(("audit_id", "degree_audits"), ("requirement_id", "program_requirements")),
        member="audit_id, requirement_id",
        checks=(
            ("position_valid", "position BETWEEN 1 AND 50"),
            _credits("credits_earned", "credits_required"),
            ("satisfied_valid", "satisfied = (credits_earned >= credits_required)"),
        ),
    )


def _theses_and_advice() -> None:
    _table(
        "theses",
        f"""learner_id {ID} NOT NULL, title varchar(300) NOT NULL, stage varchar(17) NOT NULL,
        external_examiner_name varchar(200), originality_signal_id {ID},
        created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL""",
        refs=(("learner_id", "learners"),),
        checks=(
            _text("title", 300),
            _text("external_examiner_name", 200),
            ("stage_valid", "stage IN ('proposal', 'in_progress', 'submitted', 'under_examination', "
             "'revisions', 'accepted', 'withdrawn')"),
            ("updated_valid", "updated_at >= created_at"),
        ),
    )
    _table(
        "thesis_supervisors",
        f"thesis_id {ID} NOT NULL, position integer NOT NULL, staff_profile_id {ID} NOT NULL",
        primary="thesis_id, position",
        refs=(("thesis_id", "theses"), ("staff_profile_id", "role_profiles")),
        member="thesis_id, staff_profile_id",
        checks=(("position_valid", "position BETWEEN 1 AND 3"),),
    )
    _table(
        "thesis_milestones",
        f"thesis_id {ID} NOT NULL, position integer NOT NULL, name varchar(200) NOT NULL, "
        "due_on date NOT NULL, completed_on date",
        primary="thesis_id, position",
        refs=(("thesis_id", "theses"),),
        checks=(("position_valid", "position BETWEEN 1 AND 20"), _text("name", 200)),
    )
    _table(
        "path_advice",
        f"""learner_id {ID} NOT NULL, ai_generated boolean NOT NULL, tier varchar(16) NOT NULL,
        warnings varchar(300)[] NOT NULL, status varchar(8) NOT NULL, reviewed_by_staff_profile_id {ID},
        reviewed_at timestamptz, created_at timestamptz NOT NULL, review_key varchar(64)""",
        refs=(("learner_id", "learners"), ("reviewed_by_staff_profile_id", "role_profiles")),
        checks=(
            ("ai_valid", "ai_generated"),
            ("tier_valid", "tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"),
            ("status_valid", "status IN ('draft', 'reviewed')"),
            ("review_valid", "(status = 'reviewed') = (reviewed_by_staff_profile_id IS NOT NULL) "
             "AND (status = 'reviewed') = (reviewed_at IS NOT NULL)"),
            ("warnings_valid", "m42_warnings_valid(warnings)"),
        ),
    )
    _table(
        "path_advice_suggestions",
        f"advice_id {ID} NOT NULL, position integer NOT NULL, subject_id {ID} NOT NULL, reason varchar(300) NOT NULL",
        primary="advice_id, position",
        refs=(("advice_id", "path_advice"), ("subject_id", "subjects")),
        checks=(("position_valid", "position BETWEEN 1 AND 10"), _text("reason", 300)),
    )


def _children_check(parent: str, child: str, parent_key: str, *, degree_audit: bool = False) -> None:
    # Check the final transaction state, after the parent and ordered children have been written.
    function = f"m42_check_{parent}"
    consistency = f"""OR EXISTS (
        SELECT 1 FROM {parent} p WHERE p.id = parent_id AND p.tenant_id = tenant
        AND p.eligible_to_graduate <> (p.credits_earned >= p.credits_required AND NOT EXISTS (
            SELECT 1 FROM {child} c WHERE c.{parent_key} = parent_id AND c.tenant_id = tenant AND NOT c.satisfied
        ))
    )""" if degree_audit else ""
    op.execute(f"""
        CREATE FUNCTION {function}() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        DECLARE
            parent_id text;
            tenant text;
            parent_ids text[] := ARRAY[]::text[];
            tenants text[] := ARRAY[]::text[];
            i integer;
        BEGIN
            IF TG_TABLE_NAME = '{parent}' THEN
                parent_ids := ARRAY[NEW.id];
                tenants := ARRAY[NEW.tenant_id];
            ELSE
                IF TG_OP <> 'INSERT' THEN
                    parent_ids := array_append(parent_ids, OLD.{parent_key}::text);
                    tenants := array_append(tenants, OLD.tenant_id::text);
                END IF;
                IF TG_OP <> 'DELETE' THEN
                    parent_ids := array_append(parent_ids, NEW.{parent_key}::text);
                    tenants := array_append(tenants, NEW.tenant_id::text);
                END IF;
            END IF;
            FOR i IN 1..cardinality(parent_ids) LOOP
                parent_id := parent_ids[i];
                tenant := tenants[i];
                PERFORM 1 FROM {parent} WHERE id = parent_id AND tenant_id = tenant FOR NO KEY UPDATE;
                IF FOUND AND (NOT EXISTS (
                    SELECT 1 FROM {child} WHERE {parent_key} = parent_id AND tenant_id = tenant
                ) {consistency}) THEN
                    RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'Invalid M42 child records',
                        CONSTRAINT = '{function}';
                END IF;
            END LOOP;
            RETURN NULL;
        END
        $$""")
    parent_events = (
        "INSERT OR UPDATE OF credits_earned, credits_required, eligible_to_graduate" if degree_audit else "INSERT"
    )
    for table, events in ((parent, parent_events), (child, "INSERT OR UPDATE OR DELETE")):
        op.execute(f"CREATE CONSTRAINT TRIGGER {function} AFTER {events} ON {table} "
                   f"DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {function}()")


def upgrade() -> None:
    op.create_unique_constraint("uq_year_levels_ref_tenant", "year_levels", ["id", "tenant_id"])
    op.execute("""
        CREATE FUNCTION m42_credits_valid(value numeric) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
        AS $$ SELECT value BETWEEN 0 AND 600 AND mod(value, 0.5) = 0 $$
        """)
    op.execute("""
        CREATE FUNCTION m42_warnings_valid(warnings varchar[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
            SELECT cardinality(warnings) <= 5 AND coalesce(array_ndims(warnings), 1) = 1
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(warnings) AS item
                    WHERE item IS NULL OR item <> btrim(item) OR length(item) NOT BETWEEN 1 AND 300
                )
        $$
        """)
    _registration()
    _audits()
    _theses_and_advice()
    _children_check("elective_registrations", "elective_registration_choices", "registration_id")
    _children_check("degree_audits", "degree_audit_requirements", "audit_id", degree_audit=True)
    _children_check("theses", "thesis_supervisors", "thesis_id")
    _children_check("path_advice", "path_advice_suggestions", "advice_id")
    for table in ("elective_registrations", "degree_audits", "theses", "path_advice"):
        op.execute(f"CREATE INDEX ix_{table}_learner ON {table} (learner_id)")
    op.execute("CREATE INDEX ix_elective_registrations_window ON elective_registrations (window_id)")
    op.execute("GRANT UPDATE (status, decided_by_staff_profile_id, decided_at, decision_keys) "
               "ON elective_registrations TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, reviewed_by_staff_profile_id, reviewed_at, review_key) ON path_advice TO nexus_app"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.drop_constraint("uq_year_levels_ref_tenant", "year_levels", type_="unique")
    for table in ("elective_registrations", "degree_audits", "theses", "path_advice"):
        op.execute(f"DROP FUNCTION m42_check_{table}()")
    op.execute("DROP FUNCTION m42_warnings_valid(varchar[])")
    op.execute("DROP FUNCTION m42_credits_valid(numeric)")
