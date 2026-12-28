"""M56 response contracts."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from nexus.core.pagination import PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX, PageQuery
from nexus.core.schemas import Contract


class CampusCardOut(Contract):
    id: str
    tenant_id: str
    holder_kind: Literal["learner", "staff"]
    holder_ref_id: str
    card_number_last4: str
    form: Literal["physical", "virtual"]
    status: Literal["active", "lost", "blocked", "expired"]
    issued_on: date
    expires_on: date | None
    created_at: datetime
    updated_at: datetime


class CardDigitsIn(Contract):
    card_number_last4: Annotated[str, Field(pattern=r"^[0-9]{4}$", max_length=4)]
    page: Annotated[int, Field(ge=1, strict=True)] = 1
    page_size: Annotated[int, Field(ge=1, le=PAGE_SIZE_MAX, strict=True)] = PAGE_SIZE_DEFAULT

    @property
    def paging(self) -> PageQuery:
        return PageQuery(page=self.page, page_size=self.page_size)


class CampusCardSearchIn(CardDigitsIn):
    status: Literal["active", "lost", "blocked", "expired"] | None = None


class WalletSearchIn(CardDigitsIn):
    status: Literal["active", "frozen", "closed"] | None = None


class WalletOut(Contract):
    id: str
    tenant_id: str
    holder_kind: Literal["learner", "staff"]
    holder_ref_id: str
    currency: str
    status: Literal["active", "frozen", "closed"]
    low_balance_alert: int | None
    updated_at: datetime
    balance: int


class WalletBulkOpenResult(Contract):
    opened: list[WalletOut]
    skipped_holder_ref_ids: list[str]


class WalletEntryOut(Contract):
    id: str
    tenant_id: str
    wallet_id: str
    kind: Literal["top_up", "purchase", "refund", "reversal", "adjustment", "transfer_in", "transfer_out"]
    amount: int
    currency: str
    balance_after: int
    source_module: Literal["M54", "M55", "M56", "M64", "M66"] | None
    source_ref_id: str | None
    reverses_entry_id: str | None
    at: datetime
    recorded_by_staff_profile_id: str | None
    client_id: UUID | None
    device_id: str | None


class TopUpOut(Contract):
    id: str
    tenant_id: str
    wallet_id: str
    amount: int
    currency: str
    payer_person_id: str
    provider: str
    provider_reference: str
    status: Literal["pending", "succeeded", "failed", "refunded"]
    wallet_entry_id: str | None
    created_at: datetime
    updated_at: datetime


class SpendingLimitOut(Contract):
    id: str
    tenant_id: str
    wallet_id: str
    set_by_guardian_person_id: str
    daily_limit: int | None
    weekly_limit: int | None
    currency: str
    blocked_categories: list[Literal["canteen", "store", "trips", "events", "other"]]
    updated_at: datetime


class AccessTapOut(Contract):
    id: str
    tenant_id: str
    card_id: str
    reader_id: str
    at: datetime
    result: Literal["granted", "denied"]
    denied_reason: Literal["card_blocked", "out_of_hours", "not_permitted", "unknown_card"] | None
    client_id: UUID
    device_id: str | None
