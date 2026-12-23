"""M76 extension packages: the signed ZIP of a version (NEX-695, D295). Platform content; the app may only read it."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0143_extension_packages"
down_revision: str | None = "0142_marketplace"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "extension_packages",
        sa.Column("version_id", sa.String(128), sa.ForeignKey("extension_versions.id"), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.CheckConstraint("octet_length(content) BETWEEN 1 AND 5000000", name="content"),
    )
    op.execute("GRANT SELECT ON extension_packages TO nexus_app")


def downgrade() -> None:
    op.drop_table("extension_packages")
