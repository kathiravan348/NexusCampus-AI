"""Keep the exact placement for a subsequent correction."""

from alembic import op

revision = "0163_placement"
down_revision = "0162_admissions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE UNIQUE INDEX uq_placement_ref ON enrolments(id,tenant_id)")
    op.execute("""ALTER TABLE applications ADD COLUMN enrolment_id varchar(128)
        CONSTRAINT uq_applications_enrolment_id UNIQUE,
        ADD CONSTRAINT fk_placement FOREIGN KEY(enrolment_id,tenant_id) REFERENCES enrolments(id,tenant_id)""")
    op.execute("GRANT INSERT (enrolment_id), UPDATE (enrolment_id) ON applications TO nexus_app")


def downgrade() -> None:
    op.execute("ALTER TABLE applications DROP COLUMN enrolment_id")
    op.execute("DROP INDEX uq_placement_ref")
