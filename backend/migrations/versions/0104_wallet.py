"""M56 campus cards and append-only wallet ledger."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0104_wallet"
down_revision: str | None = "0103_wellbeing"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.create_table(
        "campus_cards",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("holder_kind", sa.Text(), nullable=False),
        sa.Column("holder_ref_id", sa.String(128), nullable=False),
        sa.Column("card_number_last4", sa.Text(), nullable=False),
        sa.Column("form", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("issued_on", sa.Date(), nullable=False),
        sa.Column("expires_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["holder_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_campus_cards_ref_tenant"),
        sa.CheckConstraint("holder_kind IN ('learner','staff')", name=op.f("ck_campus_cards_rule_1")),
        sa.CheckConstraint("card_number_last4 ~ '^[0-9]{4}$'", name=op.f("ck_campus_cards_rule_2")),
        sa.CheckConstraint("form IN ('physical','virtual')", name=op.f("ck_campus_cards_rule_3")),
        sa.CheckConstraint("status IN ('active','lost','blocked','expired')", name=op.f("ck_campus_cards_rule_4")),
        sa.CheckConstraint("expires_on > issued_on", name=op.f("ck_campus_cards_rule_5")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_campus_cards_rule_6")),
    )
    op.create_index("ix_campus_cards_tenant_id", "campus_cards", ["tenant_id"])
    op.create_index(
        "ix_campus_cards_tenant_holder_kind_holder_ref_id",
        "campus_cards",
        ["tenant_id", "holder_kind", "holder_ref_id"],
    )
    op.create_table(
        "wallets",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("holder_kind", sa.Text(), nullable=False),
        sa.Column("holder_ref_id", sa.String(128), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("low_balance_alert", sa.BigInteger(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["holder_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_wallets_ref_tenant"),
        sa.UniqueConstraint(
            "tenant_id",
            "holder_kind",
            "holder_ref_id",
            "currency",
            name="uq_wallets_tenant_holder_currency",
        ),
        sa.CheckConstraint("holder_kind IN ('learner','staff')", name=op.f("ck_wallets_rule_1")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_wallets_rule_2")),
        sa.CheckConstraint("status IN ('active','frozen','closed')", name=op.f("ck_wallets_rule_3")),
        sa.CheckConstraint("low_balance_alert BETWEEN 0 AND 9007199254740991", name=op.f("ck_wallets_rule_4")),
    )
    op.create_index("ix_wallets_tenant_id", "wallets", ["tenant_id"])
    op.create_index(
        "ix_wallets_tenant_holder_kind_holder_ref_id",
        "wallets",
        ["tenant_id", "holder_kind", "holder_ref_id"],
    )
    op.create_table(
        "wallet_entries",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("wallet_id", sa.String(128), nullable=False),
        sa.Column("seq", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("balance_after", sa.BigInteger(), nullable=False),
        sa.Column("source_module", sa.Text(), nullable=True),
        sa.Column("source_ref_id", sa.String(128), nullable=True),
        sa.Column("reverses_entry_id", sa.String(128), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=True),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["wallet_id", "tenant_id"], ["wallets.id", "wallets.tenant_id"]),
        sa.ForeignKeyConstraint(["reverses_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_wallet_entries_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "reverses_entry_id", name="uq_wallet_entries_tenant_reverses_entry_id"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_wallet_entries_tenant_client_id"),
        sa.CheckConstraint(
            "kind IN ('top_up','purchase','refund','reversal','adjustment','transfer_in','transfer_out')",
            name=op.f("ck_wallet_entries_rule_1"),
        ),
        sa.CheckConstraint(
            "amount <> 0 AND amount BETWEEN -9007199254740991 AND 9007199254740991",
            name=op.f("ck_wallet_entries_rule_2"),
        ),
        sa.CheckConstraint(
            "kind NOT IN ('top_up','refund','transfer_in') OR amount > 0",
            name=op.f("ck_wallet_entries_rule_3"),
        ),
        sa.CheckConstraint(
            "kind NOT IN ('purchase','transfer_out') OR amount < 0",
            name=op.f("ck_wallet_entries_rule_4"),
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_wallet_entries_rule_5")),
        sa.CheckConstraint("balance_after BETWEEN 0 AND 9007199254740991", name=op.f("ck_wallet_entries_rule_6")),
        sa.CheckConstraint("source_module IN ('M54','M55','M56','M64','M66')", name=op.f("ck_wallet_entries_rule_7")),
        sa.CheckConstraint("(source_module IS NULL) = (source_ref_id IS NULL)", name=op.f("ck_wallet_entries_rule_8")),
        sa.CheckConstraint(
            "(kind = 'reversal') = (reverses_entry_id IS NOT NULL)",
            name=op.f("ck_wallet_entries_rule_9"),
        ),
        sa.CheckConstraint("reverses_entry_id <> id", name=op.f("ck_wallet_entries_rule_10")),
    )
    op.create_index("ix_wallet_entries_tenant_id", "wallet_entries", ["tenant_id"])
    op.create_index("ix_wallet_entries_tenant_wallet_id_seq", "wallet_entries", ["tenant_id", "wallet_id", "seq"])
    op.create_table(
        "top_ups",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("wallet_id", sa.String(128), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("payer_person_id", sa.String(128), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("provider_reference", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["wallet_id", "tenant_id"], ["wallets.id", "wallets.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_top_ups_ref_tenant"),
        sa.CheckConstraint("amount BETWEEN 1 AND 10000000", name=op.f("ck_top_ups_rule_1")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_top_ups_rule_2")),
        sa.CheckConstraint(_label("provider", 40), name=op.f("ck_top_ups_rule_3")),
        sa.CheckConstraint(_label("provider_reference", 100), name=op.f("ck_top_ups_rule_4")),
        sa.CheckConstraint("status IN ('pending','succeeded','failed','refunded')", name=op.f("ck_top_ups_rule_5")),
        sa.CheckConstraint(
            "(status IN ('succeeded','refunded')) = (wallet_entry_id IS NOT NULL)",
            name=op.f("ck_top_ups_rule_6"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_top_ups_rule_7")),
    )
    op.create_index("ix_top_ups_tenant_id", "top_ups", ["tenant_id"])
    op.create_index("ix_top_ups_tenant_wallet_id_created_at", "top_ups", ["tenant_id", "wallet_id", "created_at"])
    op.create_table(
        "spending_limits",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("wallet_id", sa.String(128), nullable=False),
        sa.Column("set_by_guardian_person_id", sa.String(128), nullable=False),
        sa.Column("daily_limit", sa.BigInteger(), nullable=True),
        sa.Column("weekly_limit", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("blocked_categories", ARRAY(sa.Text()), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["wallet_id", "tenant_id"], ["wallets.id", "wallets.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_spending_limits_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_id", name="uq_spending_limits_tenant_wallet_id"),
        sa.CheckConstraint("daily_limit BETWEEN 0 AND 9007199254740991", name=op.f("ck_spending_limits_rule_1")),
        sa.CheckConstraint("weekly_limit BETWEEN 0 AND 9007199254740991", name=op.f("ck_spending_limits_rule_2")),
        sa.CheckConstraint("daily_limit <= weekly_limit", name=op.f("ck_spending_limits_rule_3")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_spending_limits_rule_4")),
        sa.CheckConstraint(
            "cardinality(blocked_categories) <= 5 AND blocked_categories <@ "
            "ARRAY['canteen','store','trips','events','other'] AND array_position(blocked_categories, "
            "NULL) IS NULL",
            name=op.f("ck_spending_limits_rule_5"),
        ),
        sa.CheckConstraint(
            "cardinality(array_positions(blocked_categories, 'canteen')) <= 1",
            name=op.f("ck_spending_limits_rule_6"),
        ),
        sa.CheckConstraint(
            "cardinality(array_positions(blocked_categories, 'store')) <= 1",
            name=op.f("ck_spending_limits_rule_7"),
        ),
        sa.CheckConstraint(
            "cardinality(array_positions(blocked_categories, 'trips')) <= 1",
            name=op.f("ck_spending_limits_rule_8"),
        ),
        sa.CheckConstraint(
            "cardinality(array_positions(blocked_categories, 'events')) <= 1",
            name=op.f("ck_spending_limits_rule_9"),
        ),
        sa.CheckConstraint(
            "cardinality(array_positions(blocked_categories, 'other')) <= 1",
            name=op.f("ck_spending_limits_rule_10"),
        ),
    )
    op.create_index("ix_spending_limits_tenant_id", "spending_limits", ["tenant_id"])
    op.create_table(
        "access_taps",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("card_id", sa.String(128), nullable=False),
        sa.Column("reader_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("result", sa.Text(), nullable=False),
        sa.Column("denied_reason", sa.Text(), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["card_id", "tenant_id"], ["campus_cards.id", "campus_cards.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_access_taps_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_access_taps_tenant_client_id"),
        sa.CheckConstraint("result IN ('granted','denied')", name=op.f("ck_access_taps_rule_1")),
        sa.CheckConstraint(
            "denied_reason IN ('card_blocked','out_of_hours','not_permitted','unknown_card')",
            name=op.f("ck_access_taps_rule_2"),
        ),
        sa.CheckConstraint("(result = 'denied') = (denied_reason IS NOT NULL)", name=op.f("ck_access_taps_rule_3")),
    )
    op.create_index("ix_access_taps_tenant_id", "access_taps", ["tenant_id"])
    op.create_index("ix_access_taps_tenant_card_id_at", "access_taps", ["tenant_id", "card_id", "at"])
    for table in ("campus_cards", "wallets", "wallet_entries", "top_ups", "spending_limits", "access_taps"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = "
            "current_setting('app.tenant_id', true)) WITH CHECK (tenant_id = "
            "current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT ON wallet_entries, top_ups, spending_limits, access_taps TO nexus_app")
    op.execute("GRANT UPDATE (status, updated_at) ON campus_cards, wallets TO nexus_app")
    op.execute(
        "GRANT UPDATE (daily_limit, weekly_limit, blocked_categories, set_by_guardian_person_id, "
        "updated_at) ON spending_limits TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m56_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("wallet_entries", "access_taps"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE "
            "FUNCTION m56_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} FOR EACH STATEMENT EXECUTE "
            "FUNCTION m56_append_only()"
        )
    op.execute("""
        CREATE FUNCTION m56_check_posting() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        DECLARE previous_balance bigint; wallet_currency text;
        BEGIN
            SELECT currency INTO wallet_currency FROM public.wallets
                WHERE id = NEW.wallet_id AND tenant_id = NEW.tenant_id;
            SELECT balance_after INTO previous_balance FROM public.wallet_entries
                WHERE wallet_id = NEW.wallet_id AND tenant_id = NEW.tenant_id ORDER BY seq DESC LIMIT 1;
            IF wallet_currency IS DISTINCT FROM NEW.currency
                OR NEW.balance_after <> coalesce(previous_balance, 0) + NEW.amount THEN
                RAISE EXCEPTION 'Invalid wallet posting' USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END $$
    """)
    op.execute(
        "CREATE TRIGGER wallet_entries_posting BEFORE INSERT ON wallet_entries FOR EACH ROW EXECUTE "
        "FUNCTION m56_check_posting()"
    )


def downgrade() -> None:
    op.drop_table("access_taps")
    op.drop_table("spending_limits")
    op.drop_table("top_ups")
    op.drop_table("wallet_entries")
    op.drop_table("wallets")
    op.drop_table("campus_cards")
    op.execute("DROP FUNCTION m56_check_posting()")
    op.execute("DROP FUNCTION m56_append_only()")
