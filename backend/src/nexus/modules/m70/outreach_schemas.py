"""M70 AI outreach: donor segments, appeal drafts, their decisions and sending."""

from datetime import datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BeforeValidator, field_validator, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m70.models import Draft, Segment

Subject = Annotated[str, BeforeValidator(_trimmed(120))]
Body = Annotated[str, BeforeValidator(_trimmed(5000))]


class SegmentDecision(WriteInput):
    decision: Literal["accepted", "dismissed"]


class DraftDecision(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    subject: Subject | None = None
    body: Body | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        paths = []
        for name in ("subject", "body"):
            if self.decision == "edited":
                if getattr(self, name) is None:
                    paths.append(name)
            elif name in self.model_fields_set:
                paths.append(name)
        if paths:
            raise invalid_field(*paths)
        return self


class AppealSendIn(WriteInput):
    """Null sends to every alumnus who agreed to be contacted."""

    segment_id: RecordId | None


class SegmentOut(Contract):
    id: str
    tenant_id: str
    name: str
    alumnus_ids: list[str]
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, Segment):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        elif isinstance(obj, dict) and "aiGenerated" not in obj and "ai_generated" not in obj:
            # The service maps the stored segment to a dict after filtering member consent.
            obj = {**obj, "aiGenerated": True}
        return super().model_validate(obj, **kwargs)


class AppealSending(Contract):
    sent_at: datetime
    sent_by_staff_profile_id: str
    segment_id: str | None
    recipients: int
    not_reachable: int
    delivered: int
    failed: int


class DraftOut(Contract):
    id: str
    tenant_id: str
    campaign_id: str
    locale: str
    subject: str
    body: str
    reasons: list[str]
    decision: str
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime
    ai_generated: Literal[True]
    sending: AppealSending | None

    @classmethod
    def of(cls, row: Draft, reached: tuple[int, int]) -> Self:
        """`reached` is people delivered to and people not, from the delivery log."""
        sending = None
        if row.sent_at is not None:
            sending = {
                "sent_at": row.sent_at,
                "sent_by_staff_profile_id": row.sent_by_staff_profile_id,
                "segment_id": row.sent_segment_id,
                "recipients": row.recipients,
                "not_reachable": row.not_reachable,
                "delivered": reached[0],
                "failed": reached[1],
            }
        stored = {name: getattr(row, name) for name in cls.model_fields if name not in ("ai_generated", "sending")}
        # The AI marker is derived from the stored suggestion, but required on the wire.
        return cls.model_validate({**stored, "ai_generated": True, "sending": sending})

    @field_validator("locale")
    @classmethod
    def valid_locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value
