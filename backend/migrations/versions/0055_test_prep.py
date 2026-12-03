"""M40 test prep (NEX-319)."""

from alembic import op

revision = "0055_test_prep"
down_revision = "0054_library"
branch_labels = None
depends_on = None

TABLES = (
    "test_series",
    "test_series_class_groups",
    "test_series_tests",
    "test_ranks",
    "doubts",
    "doubt_answers",
    "weak_topic_plans",
    "weak_topic_plan_topics",
    "parent_reports",
)
TIER = "tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
REQUIRED_MEMBERS = (
    ("test_series", "test_series_class_groups", "series_id"),
    ("test_series", "test_series_tests", "series_id"),
    ("weak_topic_plans", "weak_topic_plan_topics", "plan_id"),
)


def _install_checks() -> None:
    op.execute("""
        CREATE FUNCTION m40_score_valid(score numeric, maximum numeric) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT AS $$
            SELECT maximum >= 0.01 AND maximum < 'Infinity'::numeric AND score BETWEEN -maximum AND maximum
                AND score = trunc(score, 2) AND maximum = trunc(maximum, 2)
        $$
    """)
    op.execute("""
        CREATE FUNCTION m40_sections_valid(scores jsonb) RETURNS boolean
        LANGUAGE plpgsql IMMUTABLE STRICT AS $$
        DECLARE section jsonb; section_id text; seen text[] := '{}';
        BEGIN
            IF jsonb_typeof(scores) <> 'array' THEN RETURN false; END IF;
            IF jsonb_array_length(scores) > 20 THEN RETURN false; END IF;
            FOR section IN SELECT value FROM jsonb_array_elements(scores) LOOP
                IF jsonb_typeof(section) <> 'object'
                    OR NOT (section ?& ARRAY['sectionId', 'scorePoints', 'maxPoints'])
                    OR section - ARRAY['sectionId', 'scorePoints', 'maxPoints'] <> '{}'::jsonb
                    OR jsonb_typeof(section->'sectionId') <> 'string'
                    OR jsonb_typeof(section->'scorePoints') <> 'number'
                    OR jsonb_typeof(section->'maxPoints') <> 'number' THEN
                    RETURN false;
                END IF;
                section_id := section->>'sectionId';
                IF length(section_id) NOT BETWEEN 1 AND 128 OR section_id = ANY(seen)
                    OR NOT m40_score_valid((section->>'scorePoints')::numeric, (section->>'maxPoints')::numeric) THEN
                    RETURN false;
                END IF;
                seen := array_append(seen, section_id);
            END LOOP;
            RETURN true;
        END;
        $$
    """)
    op.execute("""
        CREATE FUNCTION m40_sources_valid(sources jsonb) RETURNS boolean
        LANGUAGE plpgsql IMMUTABLE STRICT AS $$
        DECLARE source jsonb; keys text[] := ARRAY['moduleId', 'recordType', 'recordId', 'label'];
        BEGIN
            IF jsonb_typeof(sources) <> 'array' THEN RETURN false; END IF;
            IF jsonb_array_length(sources) > 10 THEN RETURN false; END IF;
            FOR source IN SELECT value FROM jsonb_array_elements(sources) LOOP
                IF jsonb_typeof(source) <> 'object' THEN RETURN false; END IF;
                IF NOT (source ?& keys) OR source - keys <> '{}'::jsonb
                    OR EXISTS (SELECT 1 FROM jsonb_each(source) WHERE jsonb_typeof(value) <> 'string') THEN
                    RETURN false;
                END IF;
            END LOOP;
            RETURN true;
        END;
        $$
    """)
    # Enforce minimum cardinality at commit, so the parent and its ordered rows can be inserted together.
    op.execute("""
        CREATE FUNCTION m40_require_members() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE parent_id text; tenant text; found_parent boolean; found_member boolean;
        BEGIN
            IF TG_OP = 'INSERT' THEN
                parent_id := NEW.id;
                tenant := NEW.tenant_id;
            ELSE
                parent_id := to_jsonb(OLD)->>TG_ARGV[2];
                tenant := OLD.tenant_id;
            END IF;
            EXECUTE format('SELECT true FROM public.%I WHERE id = $1 AND tenant_id = $2 FOR NO KEY UPDATE', TG_ARGV[0])
                INTO found_parent USING parent_id, tenant;
            IF found_parent THEN
                EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %I = $1 AND tenant_id = $2)',
                               TG_ARGV[1], TG_ARGV[2]) INTO found_member USING parent_id, tenant;
                IF NOT found_member THEN
                    RAISE check_violation USING MESSAGE = 'A test prep collection must have at least one member';
                END IF;
            END IF;
            RETURN NULL;
        END;
        $$
    """)


def _series() -> None:
    op.execute("""
        CREATE TABLE test_series (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            institution_id varchar(128) NOT NULL,
            code varchar(32) NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
            name varchar(200) NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
            target_exam varchar(100) NOT NULL
                CHECK (target_exam = btrim(target_exam) AND length(target_exam) BETWEEN 1 AND 100),
            status varchar(12) NOT NULL CHECK (status IN ('draft', 'active', 'completed')),
            created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
            CONSTRAINT uq_test_series_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (institution_id, tenant_id) REFERENCES institutions(id, tenant_id)
        )
    """)
    for table, column, target, limit in (
        ("test_series_class_groups", "class_group_id", "class_groups", 50),
        ("test_series_tests", "test_id", "online_tests", 100),
    ):
        op.execute(f"""
            CREATE TABLE {table} (
                series_id varchar(128) NOT NULL, position integer NOT NULL CHECK (position BETWEEN 1 AND {limit}),
                tenant_id varchar(128) NOT NULL REFERENCES tenants(id), {column} varchar(128) NOT NULL,
                PRIMARY KEY (series_id, position),
                CONSTRAINT uq_{table}_member UNIQUE (series_id, {column}),
                FOREIGN KEY (series_id, tenant_id) REFERENCES test_series(id, tenant_id),
                FOREIGN KEY ({column}, tenant_id) REFERENCES {target}(id, tenant_id)
            )
        """)
    op.execute("""
        CREATE TABLE test_ranks (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            series_id varchar(128) NOT NULL, test_id varchar(128) NOT NULL, learner_id varchar(128) NOT NULL,
            score_points numeric NOT NULL, max_points numeric NOT NULL,
            participants integer NOT NULL, rank integer NOT NULL CHECK (rank BETWEEN 1 AND participants),
            percentile_bps integer NOT NULL CHECK (percentile_bps BETWEEN 0 AND 10000),
            section_scores jsonb NOT NULL CHECK (m40_sections_valid(section_scores)),
            published_at timestamptz NOT NULL,
            CHECK (m40_score_valid(score_points, max_points)),
            FOREIGN KEY (series_id, tenant_id) REFERENCES test_series(id, tenant_id),
            FOREIGN KEY (test_id, tenant_id) REFERENCES online_tests(id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners(id, tenant_id)
        )
    """)
    op.create_index("ix_test_ranks_series", "test_ranks", ["series_id"])


def _doubts() -> None:
    op.execute("""
        CREATE TABLE doubts (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            learner_id varchar(128) NOT NULL, course_space_id varchar(128),
            question_item_id varchar(128), subject_id varchar(128),
            text text NOT NULL CHECK (text = btrim(text) AND length(text) BETWEEN 1 AND 4000),
            attachment_count integer NOT NULL CHECK (attachment_count BETWEEN 0 AND 5),
            status varchar(12) NOT NULL CHECK (status IN ('open', 'ai_answered', 'answered', 'closed')),
            client_id uuid NOT NULL, device_id varchar(128), created_at timestamptz NOT NULL, close_key varchar(64),
            CONSTRAINT uq_doubts_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners(id, tenant_id),
            FOREIGN KEY (course_space_id, tenant_id) REFERENCES course_spaces(id, tenant_id),
            FOREIGN KEY (question_item_id, tenant_id) REFERENCES question_items(id, tenant_id),
            FOREIGN KEY (subject_id, tenant_id) REFERENCES subjects(id, tenant_id)
        )
    """)
    op.execute(f"""
        CREATE TABLE doubt_answers (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            doubt_id varchar(128) NOT NULL, kind varchar(5) NOT NULL CHECK (kind IN ('ai', 'staff')),
            text text NOT NULL CHECK (text = btrim(text) AND length(text) BETWEEN 1 AND 8000),
            ai_generated boolean NOT NULL, tier varchar(16) CHECK ({TIER}),
            sources jsonb NOT NULL CHECK (m40_sources_valid(sources)),
            answered_by_staff_profile_id varchar(128), verified_by_staff_profile_id varchar(128),
            created_at timestamptz NOT NULL, request_user_id varchar(128), request_key varchar(255),
            verify_key varchar(64),
            CONSTRAINT uq_doubt_answers_request UNIQUE (tenant_id, request_user_id, request_key),
            CHECK ((kind = 'ai') = ai_generated AND (kind = 'ai') = (tier IS NOT NULL)
                AND (kind = 'ai') = (jsonb_array_length(sources) > 0)
                AND (kind = 'staff') = (answered_by_staff_profile_id IS NOT NULL)
                AND (kind = 'ai' OR verified_by_staff_profile_id IS NULL)),
            CHECK ((request_key IS NULL) = (request_user_id IS NULL) AND length(request_key) BETWEEN 1 AND 255),
            FOREIGN KEY (doubt_id, tenant_id) REFERENCES doubts(id, tenant_id),
            FOREIGN KEY (answered_by_staff_profile_id, tenant_id) REFERENCES role_profiles(id, tenant_id),
            FOREIGN KEY (verified_by_staff_profile_id, tenant_id) REFERENCES role_profiles(id, tenant_id)
        )
    """)
    op.create_index("ix_doubts_learner", "doubts", ["learner_id"])
    op.create_index("ix_doubt_answers_doubt", "doubt_answers", ["doubt_id"])


def _plans_and_reports() -> None:
    op.execute(f"""
        CREATE TABLE weak_topic_plans (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            learner_id varchar(128) NOT NULL, series_id varchar(128) NOT NULL,
            ai_generated boolean NOT NULL CHECK (ai_generated), tier varchar(16) NOT NULL CHECK ({TIER}),
            status varchar(6) NOT NULL CHECK (status IN ('draft', 'shared')),
            shared_by_staff_profile_id varchar(128), shared_at timestamptz, created_at timestamptz NOT NULL,
            share_key varchar(64),
            CONSTRAINT uq_weak_topic_plans_ref_tenant UNIQUE (id, tenant_id),
            CHECK ((status = 'shared') = (shared_by_staff_profile_id IS NOT NULL)
                AND (status = 'shared') = (shared_at IS NOT NULL)),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners(id, tenant_id),
            FOREIGN KEY (series_id, tenant_id) REFERENCES test_series(id, tenant_id),
            FOREIGN KEY (shared_by_staff_profile_id, tenant_id) REFERENCES role_profiles(id, tenant_id)
        )
    """)
    op.execute("""
        CREATE TABLE weak_topic_plan_topics (
            plan_id varchar(128) NOT NULL, position integer NOT NULL CHECK (position BETWEEN 1 AND 10),
            tenant_id varchar(128) NOT NULL REFERENCES tenants(id), outcome_id varchar(128) NOT NULL,
            reason varchar(300) NOT NULL CHECK (reason = btrim(reason) AND length(reason) BETWEEN 1 AND 300),
            suggested_item_count integer NOT NULL CHECK (suggested_item_count BETWEEN 1 AND 50),
            PRIMARY KEY (plan_id, position),
            CONSTRAINT uq_weak_topic_plan_topics_outcome UNIQUE (plan_id, outcome_id),
            FOREIGN KEY (plan_id, tenant_id) REFERENCES weak_topic_plans(id, tenant_id),
            FOREIGN KEY (outcome_id, tenant_id) REFERENCES outcomes(id, tenant_id)
        )
    """)
    op.execute("""
        CREATE TABLE parent_reports (
            id varchar(128) PRIMARY KEY, tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
            learner_id varchar(128) NOT NULL, series_id varchar(128) NOT NULL,
            period_start date NOT NULL, period_end date NOT NULL CHECK (period_end >= period_start),
            tests_taken integer NOT NULL CHECK (tests_taken >= 0),
            average_percentile_bps integer CHECK (average_percentile_bps BETWEEN 0 AND 10000),
            attendance_bps integer CHECK (attendance_bps BETWEEN 0 AND 10000),
            teacher_comment text CHECK (teacher_comment = btrim(teacher_comment)
                AND length(teacher_comment) BETWEEN 0 AND 2000),
            status varchar(5) NOT NULL CHECK (status IN ('draft', 'sent')),
            sent_by_staff_profile_id varchar(128), sent_at timestamptz,
            CHECK ((status = 'sent') = (sent_by_staff_profile_id IS NOT NULL)
                AND (status = 'sent') = (sent_at IS NOT NULL)),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners(id, tenant_id),
            FOREIGN KEY (series_id, tenant_id) REFERENCES test_series(id, tenant_id),
            FOREIGN KEY (sent_by_staff_profile_id, tenant_id) REFERENCES role_profiles(id, tenant_id)
        )
    """)
    op.create_index("ix_weak_topic_plans_learner", "weak_topic_plans", ["learner_id"])
    op.create_index("ix_parent_reports_learner", "parent_reports", ["learner_id"])


def upgrade() -> None:
    _install_checks()
    _series()
    _doubts()
    _plans_and_reports()
    for table in TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"""
            CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true))
            WITH CHECK (tenant_id = current_setting('app.tenant_id', true))
        """)
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT ON doubt_answers TO nexus_app")
    op.execute("GRANT UPDATE (status, close_key) ON doubts TO nexus_app")
    op.execute("GRANT UPDATE (verified_by_staff_profile_id, verify_key) ON doubt_answers TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, shared_by_staff_profile_id, shared_at, share_key) ON weak_topic_plans TO nexus_app"
    )
    for parent, members, fk in REQUIRED_MEMBERS:
        for table, events in ((parent, "INSERT"), (members, f"DELETE OR UPDATE OF {fk}, tenant_id")):
            op.execute(f"""
                CREATE CONSTRAINT TRIGGER m40_{members}_required AFTER {events} ON {table}
                DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
                EXECUTE FUNCTION m40_require_members('{parent}', '{members}', '{fk}')
            """)


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m40_require_members()")
    op.execute("DROP FUNCTION m40_sources_valid(jsonb)")
    op.execute("DROP FUNCTION m40_sections_valid(jsonb)")
    op.execute("DROP FUNCTION m40_score_valid(numeric, numeric)")
