"""M33 question banks, question items, online tests, attempts, responses and item statistics with tenant-bound
references and forced RLS (NEX-284)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0045_online_tests"
down_revision: str | None = "0044_assignments"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("question_banks", "question_items", "online_tests", "test_attempts", "test_responses", "item_statistics")
ID = sa.String(length=128)
UUID_REGEX = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"

OPT_COUNT_SQL = (
    "jsonb_typeof(options) = 'array' AND ("
    "(kind IN ('single_choice', 'multiple_choice', 'order') AND jsonb_array_length(options) BETWEEN 2 AND 10) "
    "OR (kind = 'true_false' AND jsonb_array_length(options) = 2) "
    "OR (kind IN ('short_text', 'numeric', 'essay') AND jsonb_array_length(options) = 0))"
)
OPT_CORRECT_SQL = (
    "(kind IN ('single_choice', 'true_false') AND "
    "jsonb_array_length(jsonb_path_query_array(options, '$[*] ? (@.correct == true)')) = 1) "
    "OR (kind = 'multiple_choice' AND "
    "jsonb_array_length(jsonb_path_query_array(options, '$[*] ? (@.correct == true)')) BETWEEN 1 AND 10) "
    "OR (kind IN ('order', 'short_text', 'numeric', 'essay') AND NOT (options @> '[{\"correct\": true}]'::jsonb))"
)
ACCEPTED_SQL = (
    "jsonb_typeof(accepted_answers) = 'array' AND ("
    "(kind = 'short_text' AND jsonb_array_length(accepted_answers) BETWEEN 1 AND 20) "
    "OR (kind <> 'short_text' AND jsonb_array_length(accepted_answers) = 0))"
)
NUMERIC_ANS_SQL = (
    "numeric_answer IS NULL OR (jsonb_typeof(numeric_answer) = 'object' AND "
    "jsonb_typeof(numeric_answer->'value') = 'number' AND jsonb_typeof(numeric_answer->'tolerance') = 'number' "
    "AND (numeric_answer->>'tolerance')::numeric >= 0)"
)
FINITE_NUM_SQL = (
    "numeric_answer IS NULL OR (numeric_answer <> 'NaN'::double precision AND "
    "numeric_answer <> 'Infinity'::double precision AND numeric_answer <> '-Infinity'::double precision)"
)
DISC_SQL = "discrimination IS NULL OR (discrimination <> 'NaN'::double precision AND discrimination BETWEEN -1 AND 1)"


def _c(name: str, typ: sa.types.TypeEngine[object], nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _ck(table: str, name: str, sql: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _table(
    name: str, *items: SchemaItem, stamps: bool = False, ref: bool = True, idx: dict[str, str] | None = None
) -> None:
    dt_now = sa.DateTime(timezone=True)
    extra: list[SchemaItem] = []
    if stamps:
        for col in ("created_at", "updated_at"):
            extra.append(sa.Column(col, dt_now, server_default=sa.text("now()"), nullable=False))
        extra.append(_ck(name, "updated_at_valid", "updated_at >= created_at"))
    if ref:
        extra.append(sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"))
    op.create_table(
        name,
        *items,
        *extra,
        _id("id"),
        _id("tenant_id"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, col in (idx or {}).items():
        op.create_index(idx_name, name, [col], unique=False)


def upgrade() -> None:
    dt, js, arr, s = (
        sa.DateTime(timezone=True),
        postgresql.JSONB(astext_type=sa.Text()),
        postgresql.ARRAY(ID),
        sa.String,
    )
    t = "question_banks"
    _table(
        t,
        _id("institution_id", True),
        _c("code", s(32)),
        _c("name", s(200)),
        _c("subject_ids", arr),
        _c("editor_staff_profile_ids", arr),
        _ck(t, "code_valid", "code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'"),
        _ck(t, "name_valid", "length(btrim(name)) BETWEEN 1 AND 200"),
        _ck(t, "subject_ids_valid", "m29_ids_valid(subject_ids, 20)"),
        _ck(
            t,
            "editor_staff_profile_ids_valid",
            "cardinality(editor_staff_profile_ids) >= 1 AND m29_ids_valid(editor_staff_profile_ids, 20)",
        ),
        _fk(t, "institution_id", "institutions"),
        stamps=True,
    )

    t = "question_items"
    _table(
        t,
        _id("bank_id"),
        _c("kind", s(24)),
        _c("stem", sa.Text()),
        _c("language", s(35)),
        _c("options", js),
        _c("accepted_answers", js),
        _c("numeric_answer", js, True),
        _c("max_points", sa.Numeric(5, 1)),
        _c("negative_points", sa.Numeric(5, 2)),
        _c("difficulty", s(16), True),
        _c("outcome_ids", arr),
        _c("qti_identifier", s(200), True),
        _c("explanation", sa.Text(), True),
        _c("source", s(16)),
        _c("status", s(16)),
        _c("version", sa.Integer()),
        _id("created_by_profile_id"),
        _ck(
            t,
            "kind_valid",
            "kind IN ('single_choice', 'multiple_choice', 'true_false', 'short_text', 'numeric', 'essay', 'order')",
        ),
        _ck(t, "stem_valid", "length(btrim(stem)) BETWEEN 1 AND 10000"),
        _ck(t, "language_valid", "length(btrim(language)) BETWEEN 2 AND 35"),
        _ck(t, "options_valid", OPT_COUNT_SQL),
        _ck(t, "options_correct_valid", OPT_CORRECT_SQL),
        _ck(t, "accepted_answers_valid", ACCEPTED_SQL),
        _ck(t, "numeric_kind_valid", "(kind = 'numeric') = (numeric_answer IS NOT NULL)"),
        _ck(t, "numeric_answer_valid", NUMERIC_ANS_SQL),
        _ck(t, "max_points_valid", "max_points BETWEEN 0.5 AND 100 AND max_points * 2 = trunc(max_points * 2)"),
        _ck(t, "negative_points_valid", "negative_points BETWEEN 0 AND 100 AND negative_points <= max_points"),
        _ck(t, "negative_points_kind_valid", "negative_points = 0 OR kind NOT IN ('essay', 'order')"),
        _ck(t, "difficulty_valid", "difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard')"),
        _ck(t, "outcome_ids_valid", "m29_ids_valid(outcome_ids, 20)"),
        _ck(t, "qti_identifier_valid", "qti_identifier IS NULL OR length(btrim(qti_identifier)) BETWEEN 1 AND 200"),
        _ck(t, "explanation_valid", "explanation IS NULL OR length(explanation) <= 5000"),
        _ck(t, "source_valid", "source IN ('manual', 'ai_generated')"),
        _ck(t, "status_valid", "status IN ('draft', 'in_review', 'approved', 'retired')"),
        _ck(t, "version_positive", "version >= 1"),
        _fk(t, "bank_id", "question_banks"),
        _fk(t, "created_by_profile_id", "role_profiles"),
        stamps=True,
        idx={"ix_question_items_bank": "bank_id"},
    )

    t = "online_tests"
    _table(
        t,
        _id("course_space_id", True),
        _id("assessment_id", True),
        _c("title", s(200)),
        _c("mode", s(16)),
        _c("sections", js),
        _c("time_limit_minutes", sa.Integer(), True),
        _c("opens_at", dt),
        _c("closes_at", dt),
        _c("attempts_allowed", sa.Integer(), True),
        _c("shuffle_options", sa.Boolean()),
        _c("show_results", s(16)),
        _c("pass_mark_bps", sa.Integer(), True),
        _c("proctored", sa.Boolean()),
        _c("status", s(16)),
        _ck(t, "title_valid", "length(btrim(title)) BETWEEN 1 AND 200"),
        _ck(t, "mode_valid", "mode IN ('practice', 'graded', 'adaptive')"),
        _ck(t, "sections_valid", "jsonb_typeof(sections) = 'array' AND jsonb_array_length(sections) BETWEEN 1 AND 20"),
        _ck(t, "adaptive_pool_valid", "mode <> 'adaptive' OR NOT (sections @> '[{\"pool\": null}]'::jsonb)"),
        _ck(t, "time_limit_valid", "time_limit_minutes IS NULL OR time_limit_minutes BETWEEN 1 AND 600"),
        _ck(t, "closes_after_opens", "closes_at > opens_at"),
        _ck(t, "attempts_allowed_range", "attempts_allowed IS NULL OR attempts_allowed BETWEEN 1 AND 10"),
        _ck(t, "attempts_allowed_mode", "attempts_allowed IS NOT NULL OR mode = 'practice'"),
        _ck(t, "show_results_valid", "show_results IN ('immediately', 'after_close', 'manual')"),
        _ck(t, "pass_mark_valid", "pass_mark_bps IS NULL OR pass_mark_bps BETWEEN 1 AND 10000"),
        _ck(t, "proctored_mode", "NOT proctored OR mode <> 'practice'"),
        _ck(t, "status_valid", "status IN ('draft', 'scheduled', 'open', 'closed', 'archived')"),
        _fk(t, "course_space_id", "course_spaces"),
        _fk(t, "assessment_id", "assessments"),
        stamps=True,
        idx={"ix_online_tests_space": "course_space_id"},
    )

    t = "test_attempts"
    _table(
        t,
        _id("test_id"),
        _id("learner_id"),
        _c("attempt_number", sa.Integer()),
        _c("status", s(16)),
        _c("started_at", dt),
        _c("submitted_at", dt, True),
        _c("score_points", sa.Numeric(10, 2), True),
        _c("max_points", sa.Numeric(9, 1)),
        _c("client_id", s(36)),
        _id("device_id", True),
        _ck(t, "attempt_number_positive", "attempt_number >= 1"),
        _ck(t, "status_valid", "status IN ('in_progress', 'submitted', 'auto_submitted', 'marked', 'released')"),
        _ck(t, "submitted_at_status_valid", "(status = 'in_progress') = (submitted_at IS NULL)"),
        _ck(t, "submitted_at_order_valid", "submitted_at IS NULL OR submitted_at >= started_at"),
        _ck(
            t,
            "score_status_valid",
            "(status <> 'in_progress' OR score_points IS NULL) AND "
            "(status NOT IN ('marked', 'released') OR score_points IS NOT NULL)",
        ),
        _ck(t, "max_points_valid", "max_points >= 0.5 AND max_points * 2 = trunc(max_points * 2)"),
        _ck(t, "score_range", "score_points IS NULL OR (score_points >= -max_points AND score_points <= max_points)"),
        _ck(t, "client_id_valid", f"client_id ~ '{UUID_REGEX}'"),
        _fk(t, "test_id", "online_tests"),
        _fk(t, "learner_id", "learners"),
        sa.UniqueConstraint("test_id", "learner_id", "attempt_number", name="uq_test_attempts_number"),
        sa.UniqueConstraint("test_id", "learner_id", "client_id", name="uq_test_attempts_learner_client"),
        idx={"ix_test_attempts_test": "test_id", "ix_test_attempts_learner": "learner_id"},
    )

    t = "test_responses"
    _table(
        t,
        _id("attempt_id"),
        _id("item_id"),
        _c("selected_option_ids", postgresql.ARRAY(sa.String(length=32))),
        _c("text_answer", sa.Text(), True),
        _c("numeric_answer", postgresql.DOUBLE_PRECISION(), True),
        _c("flagged", sa.Boolean()),
        _c("auto_score", sa.Numeric(7, 2), True),
        _c("manual_score", sa.Numeric(7, 2), True),
        _id("marked_by_staff_profile_id", True),
        _c("answered_at", dt),
        _ck(t, "selected_option_ids_valid", "m29_ids_valid(selected_option_ids, 10)"),
        _ck(t, "text_answer_valid", "text_answer IS NULL OR length(text_answer) <= 20000"),
        _ck(t, "numeric_answer_finite", FINITE_NUM_SQL),
        _ck(t, "manual_marker_valid", "(manual_score IS NOT NULL) = (marked_by_staff_profile_id IS NOT NULL)"),
        _fk(t, "attempt_id", "test_attempts"),
        _fk(t, "item_id", "question_items"),
        _fk(t, "marked_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("attempt_id", "item_id", name="uq_test_responses_attempt_item"),
        ref=False,
        idx={"ix_test_responses_attempt": "attempt_id"},
    )

    t = "item_statistics"
    _table(
        t,
        _id("item_id"),
        _id("test_id", True),
        _c("responses", sa.Integer()),
        _c("facility_bps", sa.Integer()),
        _c("discrimination", postgresql.DOUBLE_PRECISION(), True),
        _c("option_counts", js),
        _c("computed_at", dt),
        _ck(t, "responses_non_negative", "responses >= 0"),
        _ck(t, "facility_bps_range", "facility_bps BETWEEN 0 AND 10000"),
        _ck(t, "discrimination_range", DISC_SQL),
        _ck(t, "option_counts_valid", "jsonb_typeof(option_counts) = 'object'"),
        _fk(t, "item_id", "question_items"),
        _fk(t, "test_id", "online_tests"),
        sa.UniqueConstraint(
            "item_id", "test_id", name="uq_item_statistics_item_test", postgresql_nulls_not_distinct=True
        ),
        ref=False,
        idx={"ix_item_statistics_item": "item_id", "ix_item_statistics_test": "test_id"},
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
