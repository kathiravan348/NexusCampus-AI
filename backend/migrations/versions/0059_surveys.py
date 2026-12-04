"""Store M44 surveys, aggregates' inputs, and separate answered markers."""

from alembic import op

revision = "0059_surveys"
down_revision = "0058_higher_ed"
branch_labels = depends_on = None

TABLES = (
    "surveys",
    "survey_questions",
    "survey_class_groups",
    "survey_course_spaces",
    "survey_result_viewers",
    "survey_responses",
    "survey_answers",
    "survey_answered_markers",
    "theme_summaries",
    "survey_themes",
)
REQUIRED_CHILDREN = (
    ("surveys", "survey_questions", "survey_id"),
    ("survey_responses", "survey_answers", "response_id"),
    ("theme_summaries", "survey_themes", "summary_id"),
)
ID = "varchar(128)"
TENANT = "tenant_id = current_setting('app.tenant_id', true)"
POSITION = ("position_valid", "position BETWEEN 1 AND 50")


def _table(
    name: str,
    columns: str,
    *,
    primary: str = "id",
    refs: tuple[tuple[str, str], ...] = (),
    survey_refs: tuple[tuple[str, str], ...] = (),
    unique: tuple[tuple[str, str], ...] = (),
    checks: tuple[tuple[str, str], ...] = (),
) -> None:
    fields = [columns, f"tenant_id {ID} NOT NULL REFERENCES tenants(id)", f"PRIMARY KEY ({primary})"]
    if primary == "id":
        fields.append(f"id {ID} NOT NULL")
    for column, target in refs:
        fields.append(f"FOREIGN KEY ({column}, tenant_id) REFERENCES {target}(id, tenant_id)")
    for column, target in survey_refs:
        fields.append(f"FOREIGN KEY ({column}, survey_id, tenant_id) REFERENCES {target}(id, survey_id, tenant_id)")
    fields.extend(f"CONSTRAINT uq_{name}_{label} UNIQUE ({keys})" for label, keys in unique)
    fields.extend(f"CONSTRAINT ck_{name}_{label} CHECK ({rule})" for label, rule in checks)
    op.execute(f"CREATE TABLE {name} ({', '.join(fields)})")
    if name != "survey_answered_markers":
        op.execute(f"CREATE INDEX ix_{name}_tenant_id ON {name} (tenant_id)")
    op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {name} FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY tenant_isolation ON {name} USING ({TENANT}) WITH CHECK ({TENANT})")
    op.execute(f"GRANT SELECT ON {name} TO nexus_app")


def _text(column: str, low: int, high: int) -> tuple[str, str]:
    return f"{column}_valid", f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _enum(column: str, values: str) -> tuple[str, str]:
    return f"{column}_valid", f"{column} IN ({', '.join(map(repr, values.split()))})"


def _survey_tables() -> None:
    _table(
        "surveys",
        f"""institution_id {ID} NOT NULL, title varchar(200) NOT NULL, kind varchar(16) NOT NULL,
        audience varchar(9) NOT NULL, subject_staff_profile_id {ID}, anonymity varchar(12) NOT NULL,
        min_responses_to_show integer NOT NULL, opens_at timestamptz NOT NULL, closes_at timestamptz NOT NULL,
        status varchar(8) NOT NULL, created_by_staff_profile_id {ID} NOT NULL,
        created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL""",
        refs=(
            ("institution_id", "institutions"),
            ("subject_staff_profile_id", "role_profiles"),
            ("created_by_staff_profile_id", "role_profiles"),
        ),
        unique=(("ref_tenant", "id, tenant_id"),),
        checks=(
            _text("title", 1, 200),
            _enum("kind", "course_feedback faculty_feedback parent staff general"),
            _enum("audience", "learners guardians staff"),
            _enum("anonymity", "anonymous confidential named"),
            _enum("status", "draft open closed archived"),
            ("subject_valid", "(kind = 'faculty_feedback') = (subject_staff_profile_id IS NOT NULL)"),
            (
                "minimum_valid",
                "min_responses_to_show BETWEEN 3 AND 50 AND (anonymity = 'named' OR min_responses_to_show >= 5)",
            ),
            ("window_valid", "closes_at > opens_at"),
            ("updated_valid", "updated_at >= created_at"),
        ),
    )
    _table(
        "survey_questions",
        f"""survey_id {ID} NOT NULL, position integer NOT NULL, type varchar(15) NOT NULL,
        prompt varchar(500) NOT NULL, required boolean NOT NULL, scale_max integer,
        options varchar(200)[], max_length integer""",
        refs=(("survey_id", "surveys"),),
        unique=(("ref_survey", "id, survey_id, tenant_id"), ("position", "survey_id, position")),
        checks=(
            POSITION,
            _text("prompt", 1, 500),
            (
                "shape_valid",
                "(type = 'rating' AND scale_max IS NOT NULL AND scale_max IN (3, 5, 7, 10) "
                "AND options IS NULL AND max_length IS NULL) OR "
                "(type IN ('single_choice', 'multiple_choice') AND scale_max IS NULL "
                "AND options IS NOT NULL AND m44_options_valid(options) AND max_length IS NULL) OR "
                "(type = 'text' AND scale_max IS NULL AND options IS NULL AND max_length IS NOT NULL "
                "AND max_length BETWEEN 1 AND 2000)",
            ),
        ),
    )
    for column, target in (("class_group_id", "class_groups"), ("course_space_id", "course_spaces")):
        _table(
            f"survey_{target}",
            f"survey_id {ID} NOT NULL, position integer NOT NULL, {column} {ID} NOT NULL",
            primary="survey_id, position",
            refs=(("survey_id", "surveys"), (column, target)),
            unique=(("member", f"survey_id, {column}"),),
            checks=(POSITION,),
        )
    _table(
        "survey_result_viewers",
        f"survey_id {ID} NOT NULL, staff_profile_id {ID} NOT NULL",
        primary="survey_id, staff_profile_id",
        refs=(("survey_id", "surveys"), ("staff_profile_id", "role_profiles")),
    )


def _responses() -> None:
    _table(
        "survey_responses",
        f"""survey_id {ID} NOT NULL, respondent_profile_id {ID}, anonymous boolean NOT NULL,
        submitted_at timestamptz NOT NULL, client_id uuid NOT NULL, device_id {ID},
        request_key varchar(64), request_user_id {ID}""",
        refs=(("survey_id", "surveys"), ("respondent_profile_id", "role_profiles"), ("request_user_id", "users")),
        unique=(
            ("ref_survey", "id, survey_id, tenant_id"),
            ("client", "survey_id, client_id"),
            ("key", "survey_id, request_key"),
        ),
        checks=(
            ("respondent_valid", "anonymous = (respondent_profile_id IS NULL)"),
            (
                "anonymous_valid",
                "NOT anonymous OR (device_id IS NULL AND request_user_id IS NULL "
                "AND m44_day_id_valid(id, submitted_at))",
            ),
        ),
    )
    _table(
        "survey_answers",
        f"""response_id {ID} NOT NULL, question_id {ID} NOT NULL, survey_id {ID} NOT NULL, position integer NOT NULL,
        rating integer, option_indexes integer[] NOT NULL, text varchar(2000)""",
        primary="response_id, question_id",
        survey_refs=(("response_id", "survey_responses"), ("question_id", "survey_questions")),
        unique=(("position", "response_id, position"),),
        checks=(
            POSITION,
            ("rating_valid", "rating >= 1"),
            _text("text", 0, 2000),
            ("indexes_valid", "m44_indexes_valid(option_indexes)"),
            (
                "value_valid",
                "(rating IS NOT NULL)::int + (cardinality(option_indexes) > 0)::int + (text IS NOT NULL)::int = 1",
            ),
        ),
    )
    _table(
        "survey_answered_markers",
        f"survey_id {ID} NOT NULL, person_id {ID} NOT NULL",
        primary="tenant_id, survey_id, person_id",
        refs=(("survey_id", "surveys"), ("person_id", "people")),
    )


def _themes() -> None:
    _table(
        "theme_summaries",
        f"""survey_id {ID} NOT NULL, question_id {ID}, ai_generated boolean NOT NULL, tier varchar(10) NOT NULL,
        summary varchar(3000) NOT NULL, based_on_responses integer NOT NULL, status varchar(9) NOT NULL,
        published_by_staff_profile_id {ID}, published_at timestamptz""",
        refs=(("survey_id", "surveys"), ("published_by_staff_profile_id", "role_profiles")),
        survey_refs=(("question_id", "survey_questions"),),
        unique=(("ref_tenant", "id, tenant_id"),),
        checks=(
            ("ai_valid", "ai_generated"),
            _enum("tier", "fast balanced reasoning embedding multimodal"),
            _text("summary", 1, 3000),
            ("based_on_valid", "based_on_responses >= 1"),
            _enum("status", "draft published"),
            (
                "published_valid",
                "(status = 'published') = (published_by_staff_profile_id IS NOT NULL) AND "
                "(status = 'published') = (published_at IS NOT NULL)",
            ),
        ),
    )
    _table(
        "survey_themes",
        f"""summary_id {ID} NOT NULL, position integer NOT NULL, label varchar(100) NOT NULL,
        mention_count integer NOT NULL, sentiment varchar(8) NOT NULL""",
        primary="summary_id, position",
        refs=(("summary_id", "theme_summaries"),),
        checks=(
            ("position_valid", "position BETWEEN 1 AND 20"),
            _text("label", 1, 100),
            ("mentions_valid", "mention_count >= 1"),
            _enum("sentiment", "positive neutral negative mixed"),
        ),
    )


def _array_and_day_checks() -> None:
    op.execute("""
        CREATE FUNCTION m44_options_valid(items varchar[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
            SELECT array_ndims(items) = 1 AND cardinality(items) BETWEEN 2 AND 10
                AND (SELECT count(DISTINCT item) = cardinality(items)
                    AND bool_and(item = btrim(item) AND length(item) BETWEEN 1 AND 200)
                    FROM unnest(items) AS item)
        $$""")
    op.execute("""
        CREATE FUNCTION m44_indexes_valid(items integer[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
            SELECT coalesce(array_ndims(items), 1) = 1 AND cardinality(items) <= 10
                AND (SELECT count(DISTINCT item) = cardinality(items) AND coalesce(min(item) >= 0, true)
                    FROM unnest(items) AS item)
        $$""")
    op.execute("""
        CREATE FUNCTION m44_day_id_valid(response_id varchar, submitted timestamptz) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
            SELECT isfinite(submitted)
                AND submitted AT TIME ZONE 'UTC' = date_trunc('day', submitted AT TIME ZONE 'UTC')
                AND response_id ~ '^srp_[0-7][0-9A-HJKMNP-TV-Z]{25}$'
                AND left(response_id, 14) = 'srp_' || (
                    SELECT string_agg(substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ',
                        ((extract(epoch FROM submitted) * 1000)::bigint >> (5 * digit) & 31)::int + 1, 1),
                        '' ORDER BY digit DESC)
                    FROM generate_series(0, 9) AS digit
                )
        $$""")


def _require_children(parent: str, child: str, parent_key: str) -> None:
    function = f"m44_check_{parent}"
    op.execute(f"""
        CREATE FUNCTION {function}() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
        DECLARE ids text[];
        BEGIN
            IF TG_TABLE_NAME = '{parent}' THEN
                ids := ARRAY[NEW.id];
            ELSE
                ids := ARRAY[OLD.{parent_key}, NEW.{parent_key}];
            END IF;
            IF EXISTS (SELECT 1 FROM {parent} p WHERE p.id = ANY(ids) AND p.tenant_id IN (OLD.tenant_id, NEW.tenant_id)
                AND NOT EXISTS (SELECT 1 FROM {child} c WHERE c.{parent_key} = p.id AND c.tenant_id = p.tenant_id)) THEN
                RAISE EXCEPTION USING ERRCODE = 'check_violation', MESSAGE = 'Missing M44 child records',
                    CONSTRAINT = '{function}';
            END IF;
            RETURN NULL;
        END
        $$""")
    for table, events in ((parent, "INSERT"), (child, "UPDATE OR DELETE")):
        op.execute(
            f"CREATE CONSTRAINT TRIGGER {function} AFTER {events} ON {table} "
            f"DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION {function}()"
        )


def upgrade() -> None:
    _array_and_day_checks()
    _survey_tables()
    _responses()
    _themes()
    for parent, child, key in REQUIRED_CHILDREN:
        _require_children(parent, child, key)
    op.execute("GRANT INSERT ON survey_responses, survey_answers, survey_answered_markers TO nexus_app")
    op.execute(f"""
        CREATE FUNCTION m44_lock_survey(survey varchar) RETURNS boolean
        LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
            SELECT coalesce((SELECT true FROM public.surveys WHERE id = survey AND {TENANT} FOR NO KEY UPDATE), false)
        $$""")
    op.execute("REVOKE ALL ON FUNCTION m44_lock_survey(varchar) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION m44_lock_survey(varchar) TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION m44_lock_survey(varchar)")
    for table in reversed(TABLES):
        op.drop_table(table)
    for parent, _, _ in REQUIRED_CHILDREN:
        op.execute(f"DROP FUNCTION m44_check_{parent}()")
    op.execute("DROP FUNCTION m44_day_id_valid(varchar, timestamptz)")
    op.execute("DROP FUNCTION m44_indexes_valid(integer[])")
    op.execute("DROP FUNCTION m44_options_valid(varchar[])")
