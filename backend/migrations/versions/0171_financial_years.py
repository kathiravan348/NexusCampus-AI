"""Financial years, opening balances and ledger account setup (NEX-808).

Entries stay insert-only. A trigger refuses an entry dated in a closed year, whoever writes it. Opening entries may hold
up to 500 lines, because a carried chart of accounts can be long; the API still takes at most 100 for a typed entry.
"""

import sqlalchemy as sa
from alembic import op

revision = "0171_financial_years"
down_revision = "0170_fee_work"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,institution_id,code,name,kind,parent_id,active), "
    "UPDATE (code,name,kind,parent_id,active) ON ledger_accounts",
    "SELECT, INSERT (id,tenant_id,institution_id,name,starts_on,ends_on,status,closed_at,created_at,updated_at), "
    "UPDATE (name,starts_on,ends_on,status,closed_at,updated_at) ON financial_years",
)


def _line_limit(old: int, new: int) -> None:
    """Changes only the number in the function of 0034, so its other rules stay word for word."""
    op.execute(
        f"""
        DO $do$
        DECLARE body text := pg_get_functiondef('m19_journal_lines_valid(jsonb)'::regprocedure);
        BEGIN
          IF position('BETWEEN 2 AND {old} ' IN body) = 0 THEN RAISE EXCEPTION 'unexpected line check'; END IF;
          EXECUTE replace(body, 'BETWEEN 2 AND {old} ', 'BETWEEN 2 AND {new} ');
        END $do$
        """
    )


def upgrade() -> None:
    op.create_table(
        "financial_years",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False, index=True),
        sa.Column("list_order", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("institution_id", sa.String(128), nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_financial_years_ref_tenant"),
        sa.UniqueConstraint("institution_id", "starts_on", name="uq_financial_years_start"),
        sa.CheckConstraint("length(btrim(name)) > 0", name="name_present"),
        sa.CheckConstraint("ends_on > starts_on AND ends_on - starts_on < 550", name="dates_valid"),
        sa.CheckConstraint("status IN ('open','closed')", name="status_valid"),
        sa.CheckConstraint("(status = 'closed') = (closed_at IS NOT NULL)", name="closed_at_matches"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    op.execute("ALTER TABLE financial_years ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE financial_years FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON financial_years "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("REVOKE ALL ON financial_years FROM nexus_app")
    op.add_column("journal_entries", sa.Column("opening_year_id", sa.String(128), nullable=True))
    op.create_foreign_key(
        "fk_journal_entries_opening_year",
        "journal_entries",
        "financial_years",
        ["opening_year_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    # One set of opening balances per year and currency.
    op.create_index(
        "uq_journal_entries_opening",
        "journal_entries",
        ["opening_year_id", "currency"],
        unique=True,
        postgresql_where=sa.text("opening_year_id IS NOT NULL"),
    )
    op.create_index("ix_journal_entries_books", "journal_entries", ["institution_id", "posted_on"])
    _line_limit(100, 500)
    op.execute(
        """
        CREATE FUNCTION m19_refuse_closed_year() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM financial_years y
            WHERE y.institution_id = NEW.institution_id AND y.status = 'closed'
              AND NEW.posted_on BETWEEN y.starts_on AND y.ends_on
          ) THEN
            RAISE EXCEPTION 'the financial year is closed' USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER journal_entries_open_year BEFORE INSERT ON journal_entries "
        "FOR EACH ROW EXECUTE FUNCTION m19_refuse_closed_year()"
    )
    for right in RIGHTS:
        op.execute(f"GRANT {right} TO nexus_app")


def downgrade() -> None:
    op.execute(f"REVOKE {RIGHTS[0]} FROM nexus_app")
    op.execute("DROP TRIGGER journal_entries_open_year ON journal_entries")
    op.execute("DROP FUNCTION m19_refuse_closed_year()")
    _line_limit(500, 100)
    op.drop_index("ix_journal_entries_books", table_name="journal_entries")
    op.drop_index("uq_journal_entries_opening", table_name="journal_entries")
    op.drop_constraint("fk_journal_entries_opening_year", "journal_entries", type_="foreignkey")
    op.drop_column("journal_entries", "opening_year_id")
    op.drop_table("financial_years")
