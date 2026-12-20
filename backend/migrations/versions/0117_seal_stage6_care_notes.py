"""Seal hostel allocation end reasons under tenant_data (D214)."""

from alembic import op

revision = "0117_seal_stage6_care_notes"
down_revision = "0116_roll_call_id"
branch_labels = None
depends_on = None

TABLE = "bed_allocations"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."


def upgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    op.execute(
        f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {TABLE} WHERE ended_reason IS NOT NULL "
        f"AND ended_reason NOT LIKE 'v1:%') THEN RAISE EXCEPTION 'Plaintext in {TABLE}.ended_reason. {FIX}'; "
        "END IF; END $$"
    )
    op.drop_constraint(op.f("ck_bed_allocations_rule_5"), TABLE, type_="check")
    op.create_check_constraint(
        op.f("ck_bed_allocations_ended_reason_sealed"), TABLE, "ended_reason IS NULL OR ended_reason LIKE 'v1:%%'"
    )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_bed_allocations_ended_reason_sealed"), TABLE, type_="check")
    op.create_check_constraint(
        op.f("ck_bed_allocations_rule_5"),
        TABLE,
        r"(length(ended_reason) + regexp_count(ended_reason, U&'[\+010000-\+10FFFF]')) BETWEEN 1 AND 200 "
        r"AND ended_reason = btrim(ended_reason, U&'\0009\000A\000B\000C\000D\0020\00A0\1680"
        r"\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')",
        postgresql_not_valid=True,
    )
