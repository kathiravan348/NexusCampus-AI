"""Frozen M41 wire shapes and privacy-safe write validation."""

import json
import re
from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StrictStr, StringConstraints, ValidationError
from pydantic.alias_generators import to_camel

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract

Id = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200)]
CLIENT_ID_PATTERN = (
    r"(?i)^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"
)
ClientId = Annotated[StrictStr, StringConstraints(pattern=CLIENT_ID_PATTERN)]
CLIENT_ID_RE = re.compile(CLIENT_ID_PATTERN)


class TenantRowOut(Contract):
    id: Id
    tenant_id: Id


class CatalogueCourseOut(TenantRowOut):
    institution_id: Id
    code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
    name: Name
    program_id: Id | None
    delivery_mode: Literal["in_person", "online", "hybrid"]
    session_minutes: Annotated[int, Field(ge=15, le=480)]
    age_min: Annotated[int, Field(ge=0, le=120)] | None
    age_max: Annotated[int, Field(ge=0, le=120)] | None
    status: Literal["draft", "active", "retired"]
    created_at: datetime
    updated_at: datetime


class SessionPackOut(TenantRowOut):
    course_id: Id
    name: Name
    sessions: Annotated[int, Field(ge=1, le=200)]
    validity_days: Annotated[int, Field(ge=1, le=730)]
    price: Annotated[int, Field(ge=0, le=9007199254740991)]
    currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
    trial: bool
    active: bool


class PackPurchaseIn(Contract):
    pack_id: Id
    learner_id: Id
    fee_invoice_id: Id | None


class PackPurchaseOut(TenantRowOut, PackPurchaseIn):
    purchased_at: datetime
    expires_on: date
    sessions_total: Annotated[int, Field(ge=1, le=200)]
    sessions_used: Annotated[int, Field(ge=0)]
    status: Literal["active", "exhausted", "expired", "refunded"]


class ClassSessionOut(TenantRowOut):
    course_id: Id
    staff_profile_id: Id
    kind: Literal["regular", "trial", "make_up"]
    starts_at: datetime
    ends_at: datetime
    room_id: Id | None
    live_session_id: Id | None
    capacity: Annotated[int, Field(ge=1, le=500)]
    status: Literal["scheduled", "done", "cancelled"]


class BookingFields(Contract):
    device_id: Id | None
    session_id: Id
    learner_id: Id
    purchase_id: Id
    make_up_for_booking_id: Id | None


class SessionBookingIn(BookingFields):
    client_id: ClientId


class SessionBookingOut(TenantRowOut, BookingFields):
    client_id: UUID
    status: Literal["booked", "attended", "no_show", "cancelled_by_learner", "cancelled_by_institution"]
    deducts_session: bool
    booked_at: datetime


class BookingCancelIn(Contract):
    by: Literal["learner", "institution"]


class LevelExamOut(TenantRowOut):
    course_id: Id
    learner_id: Id
    level: Annotated[int, Field(ge=1, le=50)]
    exam_date: date
    external_board: Annotated[str, StringConstraints(min_length=1, max_length=100)] | None
    examiner_staff_profile_id: Id | None
    result: Literal["pending", "pass", "merit", "distinction", "fail"]
    credential_id: UUID | None


class PracticeFeedbackOut(TenantRowOut):
    learner_id: Id
    course_id: Id
    media_item_id: Id
    ai_generated: Literal[True]
    tier: Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
    feedback: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    focus_points: Annotated[
        list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]],
        Field(max_length=5),
    ]
    status: Literal["draft", "shared"]
    shared_by_staff_profile_id: Id | None
    shared_at: datetime | None


def invalid(*paths: str) -> ApiError:
    return ApiError(
        422,
        "invalid_request",
        "The request is not valid.",
        [ApiErrorDetail(path=path, message="Invalid session course field") for path in paths],
    )


def parse[Input: Contract](schema: type[Input], body: bytes) -> Input:
    try:
        return schema.model_validate_json(body, by_alias=True, by_name=False)
    except ValidationError as exc:
        public_fields = {to_camel(field) for field in schema.model_fields}
        paths = dict.fromkeys(
            str(issue["loc"][0])
            if issue["loc"] and issue["type"] != "extra_forbidden" and issue["loc"][0] in public_fields
            else "body"
            for issue in exc.errors(include_input=False)
        )
        raise invalid(*paths) from None


def client_id_for_replay(body: bytes) -> UUID | None:
    try:
        raw = json.loads(body)
    except (ValueError, RecursionError):
        return None
    value = raw.get("clientId") if isinstance(raw, dict) else None
    return UUID(value) if isinstance(value, str) and CLIENT_ID_RE.fullmatch(value) else None
