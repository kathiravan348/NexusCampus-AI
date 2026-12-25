"""Frozen M22 / M23 wire shapes (`frontend/packages/contracts/src/records.ts`)."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import ConfigDict, Field, StrictBool, StringConstraints, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m15.schemas import Id, Record
from nexus.modules.m20.schemas import Number

Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]


class ReportCardLine(Contract):
    subject_id: Id
    grade: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8)]
    marks_percent: Annotated[Number, Field(ge=0, le=100)] | None
    remark: Annotated[str, Field(max_length=300)] | None


class ReportCardOut(Record):
    learner_id: Id
    academic_year_id: Id
    period_id: Id | None
    class_group_id: Id | None
    replaces_id: Id | None
    template_id: Id
    lines: Annotated[list[ReportCardLine], Field(min_length=1, max_length=60)]
    overall_remark: Annotated[str, Field(max_length=1000)] | None
    status: Literal["draft", "approved", "published", "withdrawn", "superseded"]
    published_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.updated_at < self.created_at:
            raise ValueError("updatedAt is before createdAt")
        return self


class ReportCardStatusIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)

    status: Literal["draft", "approved", "published", "withdrawn"]


class ReportCardsStatusIn(ReportCardStatusIn):
    card_ids: Annotated[list[Id], Field(min_length=1, max_length=300)]


class ReportCardsIn(Contract):
    """The class, the term (null: the whole year) and the grades of the cards (NEX-813)."""

    class_group_id: Id
    period_id: Id | None
    grading_scheme_id: Id


class ReportCardsMakeIn(ReportCardsIn):
    learner_ids: Annotated[list[Id], Field(min_length=1, max_length=300)]


class GradeOut(Contract):
    grade: str
    marks_percent: Number | None


class GradeChangeOut(Contract):
    subject_id: Id
    before: GradeOut | None
    after: GradeOut | None


class ReportCardCheckRow(Contract):
    learner_id: Id
    #: `waiting`: a paper has no mark yet, or nothing counts; `replace`: the published card is out of date.
    state: Literal["new", "update", "replace", "same", "waiting"]
    changes: list[GradeChangeOut]


class ReportCardCheckOut(Contract):
    open_assessments: Annotated[int, Field(ge=0)]
    rows: list[ReportCardCheckRow]


class ReportCardsMadeOut(Contract):
    made: Annotated[int, Field(ge=0)]


class LineRemarkIn(Contract):
    subject_id: Id
    remark: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None


class RemarksIn(Contract):
    lines: Annotated[list[LineRemarkIn], Field(max_length=60)]
    overall_remark: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None


class ReportCardPrintIn(Contract):
    """Chosen cards, or the transcript of one learner."""

    output: Literal["print", "xlsx"]
    card_ids: Annotated[list[Id], Field(min_length=1, max_length=100)] | None
    learner_id: Id | None


def print_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    both = (raw.get("cardIds") is None) == (raw.get("learnerId") is None)
    return [("cardIds", "Choose cards or one learner")] if both else []


class PrintLineOut(Contract):
    subject_name: str
    grade: str
    marks_percent: Number | None
    remark: str | None


class PrintCardOut(Contract):
    id: Id
    learner_name: str
    learner_number: str
    class_name: str | None
    academic_year: str
    period_name: str | None
    status: Literal["approved", "published"]
    published_at: datetime | None
    lines: list[PrintLineOut]
    overall_remark: str | None


class ReportCardPrintOut(Contract):
    cards: list[PrintCardOut]


class DocumentSignature(Contract):
    staff_profile_id: Id
    signed_at: datetime
    method: Literal["drawn", "digital_certificate", "otp"]


class IssuedDocumentReadOut(Record):
    learner_id: Id | None
    kind: Literal["bonafide", "study", "transfer", "completion", "character", "fee", "transcript", "letter", "other"]
    number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    template_id: Id
    issued_on: date
    signatures: Annotated[list[DocumentSignature], Field(max_length=5)]
    verification_code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]{10,16}$")]
    revoked: StrictBool
    revoked_reason: Reason | None

    @model_validator(mode="after")
    def reason_needs_revocation(self) -> Self:
        if self.revoked_reason is not None and not self.revoked:
            raise ValueError("A reason requires a revoked document")
        return self


class IssuedDocumentOut(IssuedDocumentReadOut):
    @model_validator(mode="after")
    def reason_iff_revoked(self) -> Self:
        if self.revoked != (self.revoked_reason is not None):
            raise ValueError("revokedReason is set exactly when revoked is true")
        return self


class RevokeIn(Contract):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)

    reason: Reason
