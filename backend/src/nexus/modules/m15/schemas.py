"""Frozen M15 wire shapes from contracts/src/academics.ts."""

from datetime import datetime
from typing import Annotated, Any, Literal, Self

from pydantic import (
    AfterValidator,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
GroupKind = Literal["section", "batch", "cohort", "group"]
ProgramKind = Literal["early_years", "school_stage", "degree", "diploma", "certificate", "course", "batch_program"]
SubjectKind = Literal["core", "elective", "language", "activity", "lab", "project"]


def _json_integer(value: Any) -> Any:
    """JSON numbers such as 12.0 satisfy the contract's integer check."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


Years = Annotated[int, BeforeValidator(_json_integer), Field(strict=True, ge=1, le=10)]
Credits = Annotated[float, Field(strict=True, ge=0, le=60, multiple_of=0.5)]


class Record(Contract):
    id: Id
    tenant_id: Id


class Timestamps(Contract):
    created_at: datetime
    updated_at: datetime


class ProgramOut(Record, Timestamps):
    institution_id: Id
    code: Code
    name: Name
    kind: ProgramKind
    duration_years: Annotated[int, Field(ge=1, le=10)] | None
    active: bool


class YearLevelOut(Record):
    program_id: Id
    code: Code
    name: Name
    order: Annotated[int, Field(ge=1)]


class Input(Contract):
    model_config = ConfigDict(validate_by_alias=True, validate_by_name=False)


class GroupFields(Contract):
    campus_id: Id | None
    academic_year_id: Id
    program_id: Id
    year_level_id: Id | None
    kind: GroupKind
    code: Code
    name: Name
    capacity: Annotated[int, Field(strict=True, ge=1, le=2000)] | None
    homeroom_staff_profile_id: Id | None


class ClassGroupIn(GroupFields, Input):
    @field_validator("capacity", mode="before")
    @classmethod
    def json_integer(cls, value: object) -> object:
        return _json_integer(value)


class ClassGroupOut(GroupFields, Record, Timestamps):
    institution_id: Id


class SubjectOut(Record, Timestamps):
    institution_id: Id
    code: Code
    name: Name
    kind: SubjectKind
    credits: Annotated[float, Field(ge=0, le=60, multiple_of=0.5)] | None
    active: bool


class SubjectOfferingOut(Record, Timestamps):
    academic_year_id: Id
    period_id: Id | None
    class_group_id: Id
    subject_id: Id
    staff_profile_ids: Annotated[list[Id], Field(max_length=10)]
    weekly_periods: Annotated[int, Field(ge=0, le=60)] | None


class TeacherOut(Contract):
    staff_profile_id: Id
    name: Name
    institution_id: Id
    campus_id: Id | None


def _unique(ids: list[str]) -> list[str]:
    if len(set(ids)) != len(ids):
        raise PydanticCustomError("duplicate_id", "An ID is used twice")
    return ids


WeeklyPeriods = Annotated[int, BeforeValidator(_json_integer), Field(strict=True, ge=0, le=60)]


class OfferingFields(Input):
    period_id: Id | None
    staff_profile_ids: Annotated[list[Id], Field(max_length=10), AfterValidator(_unique)]
    weekly_periods: WeeklyPeriods | None


class OfferingIn(OfferingFields):
    subject_id: Id


class OfferingsIn(Input):
    class_group_id: Id
    offerings: Annotated[list[OfferingIn], Field(min_length=1, max_length=40)]


class OfferingUpdateIn(OfferingFields):
    pass


class OfferingsOut(Contract):
    subject_offerings: list[SubjectOfferingOut]


class GroupCopyIn(Input):
    """Copies class groups into another academic year, without learners and teachers."""

    academic_year_id: Id
    class_group_ids: Annotated[list[Id], Field(min_length=1, max_length=200), AfterValidator(_unique)]
    with_subjects: Annotated[bool, Field(strict=True)]


class GroupCopyOut(Contract):
    class_groups: list[ClassGroupOut]
    subject_offerings: list[SubjectOfferingOut]


def _unique_codes(rows: list[Any], path: str) -> None:
    """Refuses a code that an earlier row of the same list already has."""
    seen: set[str] = set()
    for index, row in enumerate(rows):
        if row.code.lower() in seen:
            raise PydanticCustomError("duplicate_code", "Code is used twice", {"path": f"{path}.{index}.code"})
        seen.add(row.code.lower())


class LevelIn(Input):
    id: Id | None
    code: Code
    name: Name


class NewLevelIn(Input):
    code: Code
    name: Name


class NewProgramIn(Input):
    code: Code
    name: Name
    kind: ProgramKind
    duration_years: Years | None
    levels: Annotated[list[NewLevelIn], Field(max_length=30)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        _unique_codes(self.levels, "levels")
        return self


class ProgramIn(Input):
    institution_id: Id
    code: Code
    name: Name
    kind: ProgramKind
    duration_years: Years | None
    active: Annotated[bool, Field(strict=True)]
    levels: Annotated[list[LevelIn], Field(max_length=30)]
    removed_level_ids: Annotated[list[Id], Field(max_length=30)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        _unique_codes(self.levels, "levels")
        return self


class NewSubjectIn(Input):
    code: Code
    name: Name
    kind: SubjectKind
    credits: Credits | None


class SubjectIn(NewSubjectIn):
    institution_id: Id
    active: Annotated[bool, Field(strict=True)]


class StructureIn(Input):
    institution_id: Id
    programs: Annotated[list[NewProgramIn], Field(max_length=20)]
    subjects: Annotated[list[NewSubjectIn], Field(max_length=100)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.programs and not self.subjects:
            raise PydanticCustomError("empty", "Nothing to add", {"path": "programs"})
        _unique_codes(self.programs, "programs")
        _unique_codes(self.subjects, "subjects")
        return self


class StructureOut(Contract):
    programs: list[ProgramOut]
    subjects: list[SubjectOut]
