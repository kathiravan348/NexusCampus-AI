"""Frozen M39 wire models. Request errors contain field paths only."""

import json
import re
from datetime import UTC, date, datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StringConstraints, ValidationError, field_validator, model_validator

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract
from nexus.core.validation import check

Id = Annotated[str, StringConstraints(strict=True, min_length=1, max_length=128)]
ClientId = Annotated[
    str,
    StringConstraints(
        pattern=(
            r"(?i)^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
            r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
        )
    ),
]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Subject = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
BorrowerKind = Literal["staff", "learner"]
STRICT_IN = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)


class DigitalAccess(Contract):
    provider: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{1,31}$")]
    external_id: ShortText


class CatalogueRecordOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    kind: Literal["book", "ebook", "journal", "audio", "video", "digital_resource"]
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    authors: Annotated[list[ShortText], Field(max_length=20)]
    isbn: str | None
    publisher: ShortText | None
    year: Annotated[int, Field(ge=1000, le=2100)] | None
    language: str
    subjects: Annotated[list[Subject], Field(max_length=20)]
    classification: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)] | None
    summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)]
    digital_access: DigitalAccess | None
    source: Literal["manual", "ai_photo", "isbn_lookup"]
    confirmed_by_staff_profile_id: Id | None
    created_at: datetime
    updated_at: datetime

    @field_validator("isbn")
    @classmethod
    def _isbn(cls, value: str | None) -> str | None:
        if value is not None:
            check(bool(re.fullmatch(r"[0-9]{9}[0-9X]|[0-9]{13}", value)), "Invalid ISBN")
            digits = [10 if digit == "X" else int(digit) for digit in value]
            weights = range(10, 0, -1) if len(value) == 10 else [1, 3] * 6 + [1]
            divisor = 11 if len(value) == 10 else 10
            check(sum(a * b for a, b in zip(digits, weights, strict=True)) % divisor == 0, "Invalid ISBN")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "Invalid update time")
        digital = self.kind in {"ebook", "digital_resource"}
        check(digital == (self.digital_access is not None), "Invalid digital access")
        check((self.source != "manual") == (self.confirmed_by_staff_profile_id is not None), "Invalid confirmation")
        return self


class LibraryCopyOut(Contract):
    id: Id
    tenant_id: Id
    record_id: Id
    barcode: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{4,32}$")]
    campus_id: Id | None
    shelf: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)] | None
    status: Literal["available", "on_loan", "on_hold", "in_repair", "lost", "withdrawn"]
    acquired_on: date | None
    price: Annotated[int, Field(ge=0)] | None
    currency: Currency | None

    @model_validator(mode="after")
    def _money(self) -> Self:
        check((self.price is None) == (self.currency is None), "Invalid price")
        return self


class LoanIssueIn(Contract):
    model_config = STRICT_IN
    client_id: ClientId
    device_id: Id | None
    copy_id: Id
    borrower_profile_id: Id
    due_on: date

    @field_validator("due_on", mode="before")
    @classmethod
    def _date(cls, value: object) -> object:
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Expected an ISO date")
        return value


class LoanOut(Contract):
    id: Id
    tenant_id: Id
    copy_id: Id
    borrower_profile_id: Id
    borrower_kind: BorrowerKind
    issued_at: datetime
    due_on: date
    renewals: Annotated[int, Field(ge=0, le=10)]
    status: Literal["active", "overdue", "lost", "returned"]
    returned_at: datetime | None
    issued_by_staff_profile_id: Id
    client_id: ClientId
    device_id: Id | None

    @model_validator(mode="after")
    def _dates(self) -> Self:
        check(self.due_on >= self.issued_at.astimezone(UTC).date(), "Invalid due date")
        check((self.status == "returned") == (self.returned_at is not None), "Invalid return")
        check(self.returned_at is None or self.returned_at >= self.issued_at, "Invalid return time")
        return self


class HoldPlaceIn(Contract):
    model_config = STRICT_IN
    record_id: Id
    borrower_profile_id: Id


class HoldOut(Contract):
    id: Id
    tenant_id: Id
    record_id: Id
    borrower_profile_id: Id
    placed_at: datetime
    position: Annotated[int, Field(ge=1)]
    status: Literal["waiting", "ready", "fulfilled", "cancelled", "expired"]
    ready_until: datetime | None

    @model_validator(mode="after")
    def _ready(self) -> Self:
        check((self.status == "ready") == (self.ready_until is not None), "Invalid ready state")
        check(self.ready_until is None or self.ready_until > self.placed_at, "Invalid ready time")
        return self


class LibraryFineOut(Contract):
    id: Id
    tenant_id: Id
    loan_id: Id
    borrower_profile_id: Id
    reason: Literal["overdue", "lost", "damage"]
    amount: Annotated[int, Field(ge=1)]
    currency: Currency
    status: Literal["open", "invoiced", "paid", "waived"]
    fee_invoice_id: Id | None
    desk_receipt_number: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{3,32}$")] | None
    waived_by_staff_profile_id: Id | None
    waive_reason: Reason | None

    @model_validator(mode="after")
    def _settlement(self) -> Self:
        invoice, receipt = self.fee_invoice_id is not None, self.desk_receipt_number is not None
        if self.status == "paid":
            check(invoice != receipt, "Invalid payment")
        else:
            check(not receipt and invoice == (self.status == "invoiced"), "Invalid invoice")
        waived = self.status == "waived"
        check(
            waived == (self.waived_by_staff_profile_id is not None) == (self.waive_reason is not None), "Invalid waiver"
        )
        return self


class ReadingRecommendationOut(Contract):
    tenant_id: Id
    borrower_profile_id: Id
    record_id: Id
    reason: Reason
    ai_generated: Literal[True]
    tier: Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
    created_at: datetime


def invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=p, message="Invalid library field") for p in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def fields(body: bytes) -> dict[str, object]:
    try:
        value = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def parse[T: Contract](schema: type[T], body: bytes) -> T:
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = []
        for error in exc.errors(include_input=False):
            loc = error["loc"]
            paths.append("body" if error["type"] == "extra_forbidden" or not loc else ".".join(map(str, loc)))
        raise invalid(*dict.fromkeys(paths)) from None
