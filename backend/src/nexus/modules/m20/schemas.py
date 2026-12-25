"""Frozen M20 gradebook wire shapes (`frontend/packages/contracts/src/assessment.ts`)."""

from collections.abc import Iterable
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal, Self

from pydantic import (
    AfterValidator,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StringConstraints,
    field_validator,
    model_validator,
)

from nexus.core.schemas import Contract
from nexus.modules.m15.schemas import Id, Name, Record


def _number(value: object) -> object:
    # NUMERIC columns come back as Decimal and JSON whole numbers as int; both are contract numbers.
    # Strings and booleans stay as they are, so the strict float rejects them.
    if isinstance(value, Decimal) or (isinstance(value, int) and not isinstance(value, bool)):
        return float(value)
    return value


Number = Annotated[StrictFloat, BeforeValidator(_number)]
Percent = Annotated[Number, Field(ge=0, le=100)]
SchemeKind = Literal["percent", "letter", "gpa", "descriptor", "competency"]
AssessmentKind = Literal["test", "assignment", "project", "practical", "oral", "observation"]
AssessmentStatus = Literal["draft", "open", "marking", "moderated", "published"]
RubricCode = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]


def halves(value: float | None) -> bool:
    return value is None or (value * 2).is_integer()


class GradeBand(Contract):
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8)]
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    min_percent: Percent
    max_percent: Percent
    grade_point: Annotated[Number, Field(ge=0, le=10)] | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.min_percent > self.max_percent:
            raise ValueError("maxPercent is below minPercent")
        if self.grade_point is not None and abs(self.grade_point * 10 - round(self.grade_point * 10)) > 1e-9:
            raise ValueError("gradePoint must be a multiple of 0.1")
        return self


def bands_cover(bands: Iterable[tuple[float, float]]) -> bool:
    previous = 0.0
    for low, high in sorted(bands):
        if low != previous:
            return False
        previous = high
    return previous == 100


class GradingSchemeOut(Record):
    institution_id: Id
    name: Name
    kind: SchemeKind
    bands: Annotated[list[GradeBand], Field(min_length=1, max_length=20)]
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not bands_cover((band.min_percent, band.max_percent) for band in self.bands):
            raise ValueError("Grade bands must cover 0 to 100 without gaps or overlaps")
        if self.updated_at < self.created_at:
            raise ValueError("updatedAt is before createdAt")
        return self


class AssessmentOut(Record):
    subject_offering_id: Id
    name: Name
    kind: AssessmentKind
    max_marks: Annotated[Number, Field(ge=1, le=1000)]
    weight_percent: Percent
    rubric_id: Id | None
    due_on: date | None
    status: AssessmentStatus
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not halves(self.max_marks):
            raise ValueError("maxMarks must be a multiple of 0.5")
        if self.updated_at < self.created_at:
            raise ValueError("updatedAt is before createdAt")
        return self


class RubricLevel(Contract):
    score: Annotated[StrictInt, Field(ge=0, le=10)]
    descriptor: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class RubricCriterion(Contract):
    code: RubricCode
    label: Name
    levels: Annotated[list[RubricLevel], Field(min_length=2, max_length=6)]


class RubricOut(Record):
    name: Name
    criteria: Annotated[list[RubricCriterion], Field(min_length=1, max_length=20)]


class MarkFields(Contract):
    marks: Annotated[Number, Field(ge=0)] | None
    absent: StrictBool
    rubric_scores: dict[RubricCode, StrictInt] | None
    remark: Annotated[str, Field(max_length=500)] | None


class MarkEntryIn(MarkFields):
    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)

    @field_validator("marks")
    @classmethod
    def half_marks(cls, value: float | None) -> float | None:
        if not halves(value):
            raise ValueError("marks must be a multiple of 0.5")
        return value

    def rule_path(self) -> str | None:
        return "marks" if self.absent and self.marks is not None else None


class MarkEntryOut(MarkFields, Record):
    assessment_id: Id
    learner_id: Id
    entered_by_staff_profile_id: Id
    entered_at: datetime
    device_id: Id | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.absent and self.marks is not None:
            raise ValueError("marks must be null for an absent learner")
        if not halves(self.marks):
            raise ValueError("marks must be a multiple of 0.5")
        return self


class GradingSchemeIn(Contract):
    institution_id: Id
    name: Name
    kind: SchemeKind
    bands: Annotated[list[GradeBand], Field(min_length=1, max_length=20)]


def scheme_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    bands = raw["bands"]
    if not bands_cover((band["minPercent"], band["maxPercent"]) for band in bands):
        found.append(("bands", "Grade bands must cover 0 to 100 without gaps or overlaps"))
    codes = [band["code"].strip().lower() for band in bands]
    for at, code in enumerate(codes):
        if code in codes[:at]:
            found.append((f"bands.{at}.code", "Grade codes must differ"))
    return found


def _two_decimals(value: float) -> float:
    if abs(value * 100 - round(value * 100)) > 1e-6:
        raise ValueError("Use at most two decimals")
    return value


Weight = Annotated[Percent, AfterValidator(_two_decimals)]


class AssessmentIn(Contract):
    subject_offering_id: Id
    name: Name
    kind: AssessmentKind
    max_marks: Annotated[Number, Field(ge=1, le=1000)]
    weight_percent: Weight
    rubric_id: Id | None
    due_on: date | None

    @field_validator("max_marks")
    @classmethod
    def half_marks(cls, value: float) -> float:
        if not halves(value):
            raise ValueError("maxMarks must be a multiple of 0.5")
        return value


class AssessmentStatusIn(Contract):
    status: AssessmentStatus


class AssessmentWeight(Contract):
    assessment_id: Id
    weight_percent: Weight


class WeightsIn(Contract):
    #: Grades appear only with a scheme.
    grading_scheme_id: Id | None
    weights: Annotated[list[AssessmentWeight], Field(min_length=1, max_length=100)]


class WeightsSaveIn(WeightsIn):
    #: How many learners the preview showed as changed.
    changed: Annotated[StrictInt, Field(ge=0)]


def weight_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    ids = [item["assessmentId"] for item in raw["weights"]]
    return [] if len(set(ids)) == len(ids) else [("weights", "Give each assessment once")]


class ResultOut(Contract):
    """`percent` is null when nothing counts yet; `incomplete` when a paper has neither a mark nor an absence."""

    percent: Percent | None
    grade: str | None
    incomplete: StrictBool


class WeightsRow(Contract):
    learner_id: Id
    roll_number: str | None
    before: ResultOut
    after: ResultOut


class WeightsOut(Contract):
    rows: list[WeightsRow]
    changed: Annotated[StrictInt, Field(ge=0)]


class PaperIn(Contract):
    kind: Literal["blank", "marks", "result"]
    output: Literal["print", "xlsx"]
    class_group_id: Id
    #: Set iff `kind` is `blank`.
    assessment_id: Id | None
    #: Set iff `kind` is `marks`.
    subject_offering_id: Id | None
    grading_scheme_id: Id | None

    @model_validator(mode="after")
    def fields_of_kind(self) -> Self:
        if (self.assessment_id is not None) != (self.kind == "blank"):
            raise ValueError("assessmentId belongs to a blank sheet")
        if (self.subject_offering_id is not None) != (self.kind == "marks"):
            raise ValueError("subjectOfferingId belongs to a marksheet")
        if self.kind == "blank" and self.grading_scheme_id is not None:
            raise ValueError("a blank sheet has no grades")
        return self


class PaperAssessmentOut(Contract):
    id: Id
    name: str
    max_marks: Annotated[float, BeforeValidator(_number)]
    weight_percent: Percent
    due_on: date | None


class PaperSubjectOut(Contract):
    subject_offering_id: Id
    name: str


class PaperCellOut(Contract):
    #: `not_enrolled`: due before the learner joined the class.
    state: Literal["marked", "absent", "unmarked", "not_enrolled"]
    marks: float | None


class PaperRowOut(Contract):
    learner_id: Id
    name: str
    learner_number: str
    roll_number: str | None
    #: One per assessment on a marksheet, else empty.
    cells: list[PaperCellOut]
    #: One per subject, empty on a blank sheet.
    results: list[ResultOut]


class PaperOut(Contract):
    class_name: str
    #: Assessments on the paper whose marks can still change.
    open_assessments: Annotated[int, Field(ge=0)]
    assessments: list[PaperAssessmentOut]
    subjects: list[PaperSubjectOut]
    rows: list[PaperRowOut]

    @model_validator(mode="after")
    def columns_match(self) -> Self:
        for row in self.rows:
            if len(row.cells) not in (0, len(self.assessments)) or len(row.results) not in (0, len(self.subjects)):
                raise ValueError("cells match the assessments and results the subjects")
        return self
