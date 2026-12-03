"""Store tenant session courses, packs, bookings, exams and practice feedback (NEX-296)."""

from alembic import op

revision = "0056_session_courses"
down_revision = "0055_test_prep"
branch_labels = None
depends_on = None

TABLES = (
    "catalogue_courses",
    "session_packs",
    "pack_purchases",
    "class_sessions",
    "session_bookings",
    "level_exams",
    "practice_feedback",
)
POLICY = "tenant_id = current_setting('app.tenant_id', true)"


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m41_focus_points_valid(points varchar[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT
        SET search_path = pg_catalog
        AS $$
            SELECT cardinality(points) <= 5
                AND (array_ndims(points) IS NULL OR array_ndims(points) = 1)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(points) AS p(point)
                    WHERE point IS NULL OR point = '' OR point <> btrim(point)
                )
        $$
    """)
    op.execute("""
        CREATE TABLE catalogue_courses (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            institution_id varchar(128) NOT NULL,
            code varchar(32) NOT NULL,
            name varchar(200) NOT NULL,
            program_id varchar(128),
            delivery_mode varchar(12) NOT NULL,
            session_minutes integer NOT NULL,
            age_min integer,
            age_max integer,
            status varchar(12) NOT NULL,
            created_at timestamptz NOT NULL,
            updated_at timestamptz NOT NULL,
            CONSTRAINT uq_catalogue_courses_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (institution_id, tenant_id) REFERENCES institutions (id, tenant_id),
            FOREIGN KEY (program_id, tenant_id) REFERENCES programs (id, tenant_id),
            CONSTRAINT ck_catalogue_courses_code_valid CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
            CONSTRAINT ck_catalogue_courses_name_valid CHECK (name = btrim(name) AND length(name) > 0),
            CONSTRAINT ck_catalogue_courses_delivery_valid CHECK (delivery_mode IN ('in_person', 'online', 'hybrid')),
            CONSTRAINT ck_catalogue_courses_minutes_valid CHECK (session_minutes BETWEEN 15 AND 480),
            CONSTRAINT ck_catalogue_courses_ages_valid CHECK (
                age_min BETWEEN 0 AND 120
                AND age_max BETWEEN 0 AND 120
                AND (age_min IS NULL OR age_max IS NULL OR age_min <= age_max)),
            CONSTRAINT ck_catalogue_courses_status_valid CHECK (status IN ('draft', 'active', 'retired')),
            CONSTRAINT ck_catalogue_courses_timestamps_valid CHECK (updated_at >= created_at)
        )
    """)
    op.execute("""
        CREATE TABLE session_packs (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            course_id varchar(128) NOT NULL,
            name varchar(200) NOT NULL,
            sessions integer NOT NULL,
            validity_days integer NOT NULL,
            price bigint NOT NULL,
            currency varchar(3) NOT NULL,
            trial boolean NOT NULL,
            active boolean NOT NULL,
            CONSTRAINT uq_session_packs_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (course_id, tenant_id) REFERENCES catalogue_courses (id, tenant_id),
            CONSTRAINT ck_session_packs_name_valid CHECK (name = btrim(name) AND length(name) > 0),
            CONSTRAINT ck_session_packs_sessions_valid CHECK (
                sessions BETWEEN 1 AND 200 AND (NOT trial OR sessions <= 2)),
            CONSTRAINT ck_session_packs_validity_valid CHECK (validity_days BETWEEN 1 AND 730),
            CONSTRAINT ck_session_packs_price_valid CHECK (
                price BETWEEN 0 AND 9007199254740991 AND currency ~ '^[A-Z]{3}$')
        )
    """)
    op.execute("""
        CREATE TABLE pack_purchases (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            pack_id varchar(128) NOT NULL,
            learner_id varchar(128) NOT NULL,
            purchased_at timestamptz NOT NULL,
            expires_on date NOT NULL,
            sessions_total integer NOT NULL,
            sessions_used integer NOT NULL,
            fee_invoice_id varchar(128),
            status varchar(12) NOT NULL,
            request_user_id varchar(128),
            request_key varchar(255),
            CONSTRAINT uq_pack_purchases_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (pack_id, tenant_id) REFERENCES session_packs (id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners (id, tenant_id),
            FOREIGN KEY (fee_invoice_id, tenant_id) REFERENCES fee_invoices (id, tenant_id),
            FOREIGN KEY (request_user_id, tenant_id) REFERENCES users (id, tenant_id),
            CONSTRAINT ck_pack_purchases_counts_valid CHECK (
                sessions_total BETWEEN 1 AND 200 AND sessions_used BETWEEN 0 AND sessions_total),
            CONSTRAINT ck_pack_purchases_status_valid CHECK (
                status IN ('active', 'exhausted', 'expired', 'refunded')
                AND (status = 'exhausted') = (sessions_used = sessions_total)),
            CONSTRAINT ck_pack_purchases_expiry_valid CHECK (expires_on >= (purchased_at AT TIME ZONE 'UTC')::date),
            CONSTRAINT ck_pack_purchases_request_key_valid CHECK (
                (request_user_id IS NULL) = (request_key IS NULL) AND (request_key IS NULL OR length(request_key) > 0)),
            CONSTRAINT uq_pack_purchases_invoice UNIQUE (fee_invoice_id),
            CONSTRAINT uq_pack_purchases_request UNIQUE (tenant_id, request_user_id, request_key)
        )
    """)
    op.create_index("ix_pack_purchases_learner_id", "pack_purchases", ["tenant_id", "learner_id"])
    op.execute("""
        CREATE TABLE class_sessions (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            course_id varchar(128) NOT NULL,
            staff_profile_id varchar(128) NOT NULL,
            kind varchar(8) NOT NULL,
            starts_at timestamptz NOT NULL,
            ends_at timestamptz NOT NULL,
            room_id varchar(128),
            live_session_id varchar(128),
            capacity integer NOT NULL,
            status varchar(12) NOT NULL,
            CONSTRAINT uq_class_sessions_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (course_id, tenant_id) REFERENCES catalogue_courses (id, tenant_id),
            FOREIGN KEY (staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
            FOREIGN KEY (room_id, tenant_id) REFERENCES rooms (id, tenant_id),
            FOREIGN KEY (live_session_id, tenant_id) REFERENCES live_sessions (id, tenant_id),
            CONSTRAINT ck_class_sessions_kind_valid CHECK (kind IN ('regular', 'trial', 'make_up')),
            CONSTRAINT ck_class_sessions_times_valid CHECK (ends_at > starts_at),
            CONSTRAINT ck_class_sessions_capacity_valid CHECK (capacity BETWEEN 1 AND 500),
            CONSTRAINT ck_class_sessions_status_valid CHECK (status IN ('scheduled', 'done', 'cancelled'))
        )
    """)
    op.create_index("ix_class_sessions_starts_at", "class_sessions", ["tenant_id", "starts_at"])
    op.execute("""
        CREATE TABLE session_bookings (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            session_id varchar(128) NOT NULL,
            learner_id varchar(128) NOT NULL,
            purchase_id varchar(128) NOT NULL,
            status varchar(24) NOT NULL,
            deducts_session boolean NOT NULL,
            make_up_for_booking_id varchar(128),
            client_id uuid NOT NULL,
            device_id varchar(128),
            booked_at timestamptz NOT NULL,
            request_user_id varchar(128),
            request_key varchar(255),
            cancel_user_id varchar(128),
            cancel_request_key varchar(255),
            CONSTRAINT uq_session_bookings_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (session_id, tenant_id) REFERENCES class_sessions (id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners (id, tenant_id),
            FOREIGN KEY (purchase_id, tenant_id) REFERENCES pack_purchases (id, tenant_id),
            FOREIGN KEY (make_up_for_booking_id, tenant_id) REFERENCES session_bookings (id, tenant_id),
            FOREIGN KEY (request_user_id, tenant_id) REFERENCES users (id, tenant_id),
            FOREIGN KEY (cancel_user_id, tenant_id) REFERENCES users (id, tenant_id),
            CONSTRAINT ck_session_bookings_status_valid CHECK (
                status IN ('booked', 'attended', 'no_show', 'cancelled_by_learner', 'cancelled_by_institution')),
            CONSTRAINT ck_session_bookings_deduction_valid CHECK (
                NOT deducts_session
                OR (status <> 'cancelled_by_institution' AND make_up_for_booking_id IS NULL)),
            CONSTRAINT ck_session_bookings_make_up_valid CHECK (make_up_for_booking_id IS DISTINCT FROM id),
            CONSTRAINT ck_session_bookings_request_key_valid CHECK (
                (request_user_id IS NULL) = (request_key IS NULL) AND (request_key IS NULL OR length(request_key) > 0)),
            CONSTRAINT ck_session_bookings_cancel_key_valid CHECK (
                (cancel_user_id IS NULL) = (cancel_request_key IS NULL)
                AND (cancel_request_key IS NULL
                OR (length(cancel_request_key) > 0
                AND status IN ('cancelled_by_learner', 'cancelled_by_institution')))),
            CONSTRAINT uq_session_bookings_client UNIQUE (tenant_id, client_id),
            CONSTRAINT uq_session_bookings_request UNIQUE (tenant_id, request_user_id, request_key)
        )
    """)
    op.create_index("ix_session_bookings_session_id", "session_bookings", ["tenant_id", "session_id"])
    op.create_index(
        "ix_session_bookings_make_up_for_booking_id", "session_bookings", ["tenant_id", "make_up_for_booking_id"]
    )
    op.execute("""
        CREATE TABLE level_exams (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            course_id varchar(128) NOT NULL,
            learner_id varchar(128) NOT NULL,
            level integer NOT NULL,
            exam_date date NOT NULL,
            external_board varchar(100),
            examiner_staff_profile_id varchar(128),
            result varchar(12) NOT NULL,
            credential_id uuid,
            CONSTRAINT uq_level_exams_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (course_id, tenant_id) REFERENCES catalogue_courses (id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners (id, tenant_id),
            FOREIGN KEY (examiner_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
            CONSTRAINT ck_level_exams_level_valid CHECK (level BETWEEN 1 AND 50),
            CONSTRAINT ck_level_exams_board_valid CHECK (
                external_board = btrim(external_board) AND length(external_board) > 0),
            CONSTRAINT ck_level_exams_result_valid CHECK (
                result IN ('pending', 'pass', 'merit', 'distinction', 'fail')),
            CONSTRAINT ck_level_exams_credential_valid CHECK (
                credential_id IS NULL OR result IN ('pass', 'merit', 'distinction'))
        )
    """)
    op.create_index("ix_level_exams_learner_id", "level_exams", ["tenant_id", "learner_id"])
    op.execute("""
        CREATE TABLE practice_feedback (
            id varchar(128) PRIMARY KEY,
            tenant_id varchar(128) NOT NULL REFERENCES tenants (id),
            learner_id varchar(128) NOT NULL,
            course_id varchar(128) NOT NULL,
            media_item_id varchar(128) NOT NULL,
            ai_generated boolean NOT NULL,
            tier varchar(12) NOT NULL,
            feedback varchar(3000) NOT NULL,
            focus_points varchar(200)[] NOT NULL,
            status varchar(8) NOT NULL,
            shared_by_staff_profile_id varchar(128),
            shared_at timestamptz,
            CONSTRAINT uq_practice_feedback_ref_tenant UNIQUE (id, tenant_id),
            FOREIGN KEY (learner_id, tenant_id) REFERENCES learners (id, tenant_id),
            FOREIGN KEY (course_id, tenant_id) REFERENCES catalogue_courses (id, tenant_id),
            FOREIGN KEY (media_item_id, tenant_id) REFERENCES media_items (id, tenant_id),
            FOREIGN KEY (shared_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
            CONSTRAINT ck_practice_feedback_ai_valid CHECK (ai_generated),
            CONSTRAINT ck_practice_feedback_tier_valid CHECK (
                tier IN ('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')),
            CONSTRAINT ck_practice_feedback_feedback_valid CHECK (feedback = btrim(feedback) AND length(feedback) > 0),
            CONSTRAINT ck_practice_feedback_focus_valid CHECK (m41_focus_points_valid(focus_points)),
            CONSTRAINT ck_practice_feedback_status_valid CHECK (status IN ('draft', 'shared')),
            CONSTRAINT ck_practice_feedback_sharing_valid CHECK (
                (status = 'shared') = (shared_by_staff_profile_id IS NOT NULL)
                AND (status = 'shared') = (shared_at IS NOT NULL))
        )
    """)
    op.create_index("ix_practice_feedback_learner_id", "practice_feedback", ["tenant_id", "learner_id"])
    for table in TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"CREATE POLICY tenant_isolation ON {table} USING ({POLICY}) WITH CHECK ({POLICY})")
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT ON pack_purchases, session_bookings TO nexus_app")
    op.execute("GRANT UPDATE (sessions_used, status) ON pack_purchases TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, deducts_session, cancel_user_id, cancel_request_key) ON session_bookings TO nexus_app"
    )
    # PostgreSQL requires an UPDATE grant for FOR UPDATE. This function locks one tenant row without granting writes.
    op.execute("""
        CREATE FUNCTION m41_lock_class_session(session_id varchar) RETURNS boolean
        LANGUAGE sql VOLATILE SECURITY DEFINER
        SET search_path = pg_catalog
        AS $$
            SELECT EXISTS (
                SELECT 1 FROM public.class_sessions
                WHERE id = session_id AND tenant_id = current_setting('app.tenant_id', true)
                FOR UPDATE
            )
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION m41_lock_class_session(varchar) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION m41_lock_class_session(varchar) TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION m41_lock_class_session(varchar)")
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m41_focus_points_valid(varchar[])")
