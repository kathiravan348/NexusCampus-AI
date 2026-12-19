"""M56 campus card and wallet mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


class CampusCard(Base):
    __tablename__ = "campus_cards"
    __table_args__ = (
        sa.ForeignKeyConstraint(["holder_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_campus_cards_ref_tenant"),
        sa.CheckConstraint("holder_kind IN ('learner','staff')", name="rule_1"),
        sa.CheckConstraint("card_number_last4 ~ '^[0-9]{4}$'", name="rule_2"),
        sa.CheckConstraint("form IN ('physical','virtual')", name="rule_3"),
        sa.CheckConstraint("status IN ('active','lost','blocked','expired')", name="rule_4"),
        sa.CheckConstraint("expires_on > issued_on", name="rule_5"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_6"),
        sa.Index("ix_campus_cards_tenant_holder_kind_holder_ref_id", "tenant_id", "holder_kind", "holder_ref_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    holder_kind: Mapped[str] = mapped_column(sa.Text())
    holder_ref_id: Mapped[str] = mapped_column(sa.String(128))
    card_number_last4: Mapped[str] = mapped_column(sa.Text())
    form: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    issued_on: Mapped[date] = mapped_column(sa.Date())
    expires_on: Mapped[date | None] = mapped_column(sa.Date())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Wallet(Base):
    __tablename__ = "wallets"
    __table_args__ = (
        sa.ForeignKeyConstraint(["holder_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_wallets_ref_tenant"),
        sa.UniqueConstraint(
            "tenant_id",
            "holder_kind",
            "holder_ref_id",
            "currency",
            name="uq_wallets_tenant_holder_currency",
        ),
        sa.CheckConstraint("holder_kind IN ('learner','staff')", name="rule_1"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_2"),
        sa.CheckConstraint("status IN ('active','frozen','closed')", name="rule_3"),
        sa.CheckConstraint("low_balance_alert BETWEEN 0 AND 9007199254740991", name="rule_4"),
        sa.Index("ix_wallets_tenant_holder_kind_holder_ref_id", "tenant_id", "holder_kind", "holder_ref_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    holder_kind: Mapped[str] = mapped_column(sa.Text())
    holder_ref_id: Mapped[str] = mapped_column(sa.String(128))
    currency: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    low_balance_alert: Mapped[int | None] = mapped_column(sa.BigInteger())
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class WalletEntry(Base):
    __tablename__ = "wallet_entries"
    __table_args__ = (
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
            name="rule_1",
        ),
        sa.CheckConstraint("amount <> 0 AND amount BETWEEN -9007199254740991 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("kind NOT IN ('top_up','refund','transfer_in') OR amount > 0", name="rule_3"),
        sa.CheckConstraint("kind NOT IN ('purchase','transfer_out') OR amount < 0", name="rule_4"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_5"),
        sa.CheckConstraint("balance_after BETWEEN 0 AND 9007199254740991", name="rule_6"),
        sa.CheckConstraint("source_module IN ('M54','M55','M56','M64','M66')", name="rule_7"),
        sa.CheckConstraint("(source_module IS NULL) = (source_ref_id IS NULL)", name="rule_8"),
        sa.CheckConstraint("(kind = 'reversal') = (reverses_entry_id IS NOT NULL)", name="rule_9"),
        sa.CheckConstraint("reverses_entry_id <> id", name="rule_10"),
        sa.Index("ix_wallet_entries_tenant_wallet_id_seq", "tenant_id", "wallet_id", "seq"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    wallet_id: Mapped[str] = mapped_column(sa.String(128))
    seq: Mapped[int] = mapped_column(sa.BigInteger(), sa.Identity(always=True))
    kind: Mapped[str] = mapped_column(sa.Text())
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    balance_after: Mapped[int] = mapped_column(sa.BigInteger())
    source_module: Mapped[str | None] = mapped_column(sa.Text())
    source_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    reverses_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    recorded_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    client_id: Mapped[UUID | None] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))


class TopUp(Base):
    __tablename__ = "top_ups"
    __table_args__ = (
        sa.ForeignKeyConstraint(["wallet_id", "tenant_id"], ["wallets.id", "wallets.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_top_ups_ref_tenant"),
        sa.CheckConstraint("amount BETWEEN 1 AND 10000000", name="rule_1"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_2"),
        sa.CheckConstraint(_label("provider", 40), name="rule_3"),
        sa.CheckConstraint(_label("provider_reference", 100), name="rule_4"),
        sa.CheckConstraint("status IN ('pending','succeeded','failed','refunded')", name="rule_5"),
        sa.CheckConstraint("(status IN ('succeeded','refunded')) = (wallet_entry_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_7"),
        sa.Index("ix_top_ups_tenant_wallet_id_created_at", "tenant_id", "wallet_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    wallet_id: Mapped[str] = mapped_column(sa.String(128))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    payer_person_id: Mapped[str] = mapped_column(sa.String(128))
    provider: Mapped[str] = mapped_column(sa.Text())
    provider_reference: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class SpendingLimit(Base):
    __tablename__ = "spending_limits"
    __table_args__ = (
        sa.ForeignKeyConstraint(["wallet_id", "tenant_id"], ["wallets.id", "wallets.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_spending_limits_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_id", name="uq_spending_limits_tenant_wallet_id"),
        sa.CheckConstraint("daily_limit BETWEEN 0 AND 9007199254740991", name="rule_1"),
        sa.CheckConstraint("weekly_limit BETWEEN 0 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("daily_limit <= weekly_limit", name="rule_3"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_4"),
        sa.CheckConstraint(
            "cardinality(blocked_categories) <= 5 AND blocked_categories <@ "
            "ARRAY['canteen','store','trips','events','other'] AND array_position(blocked_categories, "
            "NULL) IS NULL",
            name="rule_5",
        ),
        sa.CheckConstraint("cardinality(array_positions(blocked_categories, 'canteen')) <= 1", name="rule_6"),
        sa.CheckConstraint("cardinality(array_positions(blocked_categories, 'store')) <= 1", name="rule_7"),
        sa.CheckConstraint("cardinality(array_positions(blocked_categories, 'trips')) <= 1", name="rule_8"),
        sa.CheckConstraint("cardinality(array_positions(blocked_categories, 'events')) <= 1", name="rule_9"),
        sa.CheckConstraint("cardinality(array_positions(blocked_categories, 'other')) <= 1", name="rule_10"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    wallet_id: Mapped[str] = mapped_column(sa.String(128))
    set_by_guardian_person_id: Mapped[str] = mapped_column(sa.String(128))
    daily_limit: Mapped[int | None] = mapped_column(sa.BigInteger())
    weekly_limit: Mapped[int | None] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    blocked_categories: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class AccessTap(Base):
    __tablename__ = "access_taps"
    __table_args__ = (
        sa.ForeignKeyConstraint(["card_id", "tenant_id"], ["campus_cards.id", "campus_cards.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_access_taps_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_access_taps_tenant_client_id"),
        sa.CheckConstraint("result IN ('granted','denied')", name="rule_1"),
        sa.CheckConstraint(
            "denied_reason IN ('card_blocked','out_of_hours','not_permitted','unknown_card')",
            name="rule_2",
        ),
        sa.CheckConstraint("(result = 'denied') = (denied_reason IS NOT NULL)", name="rule_3"),
        sa.Index("ix_access_taps_tenant_card_id_at", "tenant_id", "card_id", "at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    card_id: Mapped[str] = mapped_column(sa.String(128))
    reader_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    result: Mapped[str] = mapped_column(sa.Text())
    denied_reason: Mapped[str | None] = mapped_column(sa.Text())
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
