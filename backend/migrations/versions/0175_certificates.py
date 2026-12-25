"""Certificates keep the facts of their issue day, and staff may issue them (NEX-814, D323)."""

import sqlalchemy as sa
from alembic import op

revision = "0175_certificates"
down_revision = "0174_report_cards"
branch_labels = None
depends_on = None

KIND = "ck_issued_documents_kind_valid"
CONTENT = "ck_issued_documents_content_encrypted"
OLD = "'bonafide','transfer','completion','character','transcript','letter','other'"
CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
INSERT = (
    "INSERT (id,tenant_id,learner_id,kind,number,template_id,issued_on,signatures,verification_code,revoked,content)"
)


def upgrade() -> None:
    op.add_column("issued_documents", sa.Column("content", sa.Text(), nullable=True))
    op.create_check_constraint(op.f(CONTENT), "issued_documents", f"content ~ {CIPHER}")
    op.drop_constraint(op.f(KIND), "issued_documents", type_="check")
    op.create_check_constraint(op.f(KIND), "issued_documents", f"kind IN ({OLD},'study','fee')")
    op.create_index(
        "uq_issued_documents_number",
        "issued_documents",
        ["tenant_id", "number"],
        unique=True,
        postgresql_where=sa.text("content IS NOT NULL"),
    )
    # A learner has at most one valid transfer certificate made here.
    op.create_index(
        "uq_issued_documents_transfer",
        "issued_documents",
        ["tenant_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'transfer' AND NOT revoked AND content IS NOT NULL"),
    )
    op.execute(f"GRANT {INSERT} ON issued_documents TO nexus_app")


def downgrade() -> None:
    op.execute(f"REVOKE {INSERT} ON issued_documents FROM nexus_app")
    op.drop_index("uq_issued_documents_transfer", table_name="issued_documents")
    op.drop_index("uq_issued_documents_number", table_name="issued_documents")
    op.execute("UPDATE issued_documents SET kind = 'other' WHERE kind IN ('study','fee')")
    op.drop_constraint(op.f(KIND), "issued_documents", type_="check")
    op.create_check_constraint(op.f(KIND), "issued_documents", f"kind IN ({OLD})")
    op.drop_constraint(op.f(CONTENT), "issued_documents", type_="check")
    op.drop_column("issued_documents", "content")
