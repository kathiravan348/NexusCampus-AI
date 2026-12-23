"""M82 trust centre: the copy of what Nexus Control publishes (NEX-689, D289).

Both tables hold platform content only, the same for every tenant, so they have no tenant id and no row security.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0137_trust_centre"
down_revision: str | None = "0136_report_jobs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE trust_copy (
            id smallint NOT NULL CONSTRAINT pk_trust_copy PRIMARY KEY,
            content jsonb NOT NULL,
            fetched_at timestamptz NOT NULL,
            CONSTRAINT ck_trust_copy_one_row CHECK (id = 1)
        )
    """)
    op.execute("""
        CREATE TABLE trust_reports (
            file_id varchar(128) NOT NULL CONSTRAINT pk_trust_reports PRIMARY KEY,
            storage_key text NOT NULL
        )
    """)
    op.execute("GRANT SELECT, INSERT, UPDATE ON trust_copy TO nexus_app")
    op.execute("GRANT SELECT, INSERT, DELETE ON trust_reports TO nexus_app")


def downgrade() -> None:
    op.execute("DROP TABLE trust_reports")
    op.execute("DROP TABLE trust_copy")
