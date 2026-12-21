"""Allow medication orders and consent uploads."""

from alembic import op

revision = "0121_m61_medication_orders"
down_revision = "0120_m53_out_pass_gate_grants"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT INSERT ON medication_orders TO nexus_app")
    op.execute("GRANT UPDATE (ends_on, updated_at) ON medication_orders TO nexus_app")
    op.drop_constraint(op.f("ck_health_files_purpose"), "health_files", type_="check")
    op.create_check_constraint(
        op.f("ck_health_files_purpose"),
        "health_files",
        "purpose IN ('allergy_plan', 'immunisation_evidence', 'medication_consent')",
    )


def downgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE health_files IN ACCESS EXCLUSIVE MODE")
    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM health_files WHERE purpose = 'medication_consent') "
        "THEN RAISE EXCEPTION 'Cannot downgrade: medication consent files exist'; END IF; END $$"
    )
    op.drop_constraint(op.f("ck_health_files_purpose"), "health_files", type_="check")
    op.create_check_constraint(
        op.f("ck_health_files_purpose"), "health_files", "purpose IN ('allergy_plan', 'immunisation_evidence')"
    )
    op.execute("REVOKE UPDATE (ends_on, updated_at) ON medication_orders FROM nexus_app")
    op.execute("REVOKE INSERT ON medication_orders FROM nexus_app")
    op.execute("SET LOCAL row_security = on")
