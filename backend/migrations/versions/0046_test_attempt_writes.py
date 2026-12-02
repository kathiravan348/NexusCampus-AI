"""M33 learner attempt writes: the delivered paper and deadline on `test_attempts`, the answer replay key on
`test_responses`, and INSERT / UPDATE for `nexus_app` on both (NEX-303, D98, D99)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0046_test_attempt_writes"
down_revision: str | None = "0045_online_tests"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

WRITABLE = ("test_attempts", "test_responses")
# Server-only (D99): an in-progress attempt always has its delivered paper (learner-safe `QuestionDelivery` sections)
# and deadline; the paper never holds the answer key.
DELIVERY_SQL = (
    "(delivery IS NULL) = (deadline_at IS NULL) AND (status <> 'in_progress' OR delivery IS NOT NULL) AND "
    "(delivery IS NULL OR jsonb_typeof(delivery) = 'array') AND (deadline_at IS NULL OR deadline_at > started_at)"
)
NO_KEY_SQL = (
    "delivery IS NULL OR NOT jsonb_path_exists(delivery, '$.** ? (exists(@.correct) || exists(@.acceptedAnswers) "
    "|| exists(@.numericAnswer) || exists(@.explanation))')"
)
REQUEST_KEY_SQL = "request_key IS NULL OR length(request_key) BETWEEN 1 AND 255"


def upgrade() -> None:
    op.add_column("test_attempts", sa.Column("delivery", postgresql.JSONB(none_as_null=True), nullable=True))
    op.add_column("test_attempts", sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(op.f("ck_test_attempts_delivery_valid"), "test_attempts", DELIVERY_SQL)
    op.create_check_constraint(op.f("ck_test_attempts_delivery_no_key"), "test_attempts", NO_KEY_SQL)
    op.add_column("test_responses", sa.Column("request_key", sa.String(length=255), nullable=True))
    op.create_check_constraint(op.f("ck_test_responses_request_key_valid"), "test_responses", REQUEST_KEY_SQL)
    for table in WRITABLE:
        op.execute(f"GRANT INSERT, UPDATE ON {table} TO nexus_app")


def downgrade() -> None:
    for table in WRITABLE:
        op.execute(f"REVOKE INSERT, UPDATE ON {table} FROM nexus_app")
    op.drop_constraint(op.f("ck_test_responses_request_key_valid"), "test_responses", type_="check")
    op.drop_column("test_responses", "request_key")
    for name in ("delivery_no_key", "delivery_valid"):
        op.drop_constraint(op.f(f"ck_test_attempts_{name}"), "test_attempts", type_="check")
    op.drop_column("test_attempts", "deadline_at")
    op.drop_column("test_attempts", "delivery")
