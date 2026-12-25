"""Frozen M21 exam wire shapes (`frontend/packages/contracts/src/exams.ts`)."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self

from pydantic import Field, StrictBool, StringConstraints, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m15.schemas import Id, Name, Record
from nexus.modules.m16.schemas import TimeOfDay
from nexus.modules.m20.schemas import Number, halves

Marks = Annotated[Number, Field(ge=0)]


class ExamOut(Record):
    institution_id: Id
    academic_year_id: Id
    name: Name
    starts_on: date
    ends_on: date
    status: Literal["planned", "scheduled", "running", "results_pending", "published"]
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.ends_on < self.starts_on:
            raise ValueError("endsOn is before startsOn")
        if self.updated_at < self.created_at:
            raise ValueError("updatedAt is before createdAt")
        return self


class ExamPaperOut(Record):
    exam_id: Id
    subject_offering_id: Id
    date: date
    start: TimeOfDay
    end: TimeOfDay
    room_ids: Annotated[list[Id], Field(max_length=20)]
    max_marks: Annotated[Number, Field(ge=1, le=1000)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.end <= self.start:
            raise ValueError("end must be after start")
        if len(set(self.room_ids)) != len(self.room_ids):
            raise ValueError("roomIds has duplicates")
        if not halves(self.max_marks):
            raise ValueError("maxMarks must be a multiple of 0.5")
        return self


class SeatAssignmentOut(Record):
    exam_paper_id: Id
    learner_id: Id
    room_id: Id
    seat_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10)]


class HallTicketOut(Record):
    exam_id: Id
    learner_id: Id
    ticket_number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    issued_at: datetime
    revoked: StrictBool


class RevaluationRequestOut(Record):
    exam_paper_id: Id
    learner_id: Id
    reason: Annotated[str, Field(max_length=300)]
    status: Literal["requested", "in_review", "changed", "unchanged", "rejected"]
    old_marks: Marks
    new_marks: Marks | None
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.status == "changed") != (self.new_marks is not None):
            raise ValueError("newMarks is set exactly when status is changed")
        if not halves(self.old_marks) or not halves(self.new_marks):
            raise ValueError("marks must be multiples of 0.5")
        if self.updated_at < self.created_at:
            raise ValueError("updatedAt is before createdAt")
        return self


#: As `ExamPaperInputSchema` and the rest of the setup shapes in `exams.ts` (NEX-812).
ExamStatus = Literal["planned", "scheduled", "running", "results_pending", "published"]
Problem = Literal["rooms", "seats", "roomClash", "learnerClash"]


class ExamIn(Contract):
    institution_id: Id
    academic_year_id: Id
    name: Name
    starts_on: date
    ends_on: date


def exam_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    return [("endsOn", "endsOn is before startsOn")] if raw["endsOn"] < raw["startsOn"] else []


class ExamStatusIn(Contract):
    status: ExamStatus


class ExamPaperIn(Contract):
    subject_offering_id: Id
    date: date
    start: TimeOfDay
    end: TimeOfDay
    room_ids: Annotated[list[Id], Field(max_length=20)]
    max_marks: Annotated[Number, Field(ge=1, le=1000)]


def paper_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    found = []
    if raw["end"] <= raw["start"]:
        found.append(("end", "end must be after start"))
    if len(set(raw["roomIds"])) != len(raw["roomIds"]):
        found.append(("roomIds", "roomIds has duplicates"))
    if not halves(raw["maxMarks"]):
        found.append(("maxMarks", "maxMarks must be a multiple of 0.5"))
    return found


class PaperCheckOut(Contract):
    exam_paper_id: Id
    #: Rooms and invigilators are needed until then; null without extra time.
    late_end: TimeOfDay | None
    problems: list[Problem]


class ExamCheckOut(Contract):
    papers: list[PaperCheckOut]


class TicketsIssuedOut(Contract):
    issued: Annotated[int, Field(ge=0)]


class HallTicketIn(Contract):
    revoked: StrictBool


class ExamPrintIn(Contract):
    kind: Literal["tickets", "seating", "attendance"]
    output: Literal["print", "xlsx"]
    exam_id: Id
    #: Set iff `kind` is not `tickets`.
    exam_paper_id: Id | None

    @model_validator(mode="after")
    def fields_of_kind(self) -> Self:
        if (self.exam_paper_id is None) != (self.kind == "tickets"):
            raise ValueError("examPaperId belongs to a seating chart or an attendance sheet")
        return self


class PrintPaperOut(Contract):
    id: Id
    subject_name: str
    class_name: str
    date: date
    start: TimeOfDay
    end: TimeOfDay


class PrintSeatOut(Contract):
    exam_paper_id: Id
    #: Null while the learner has no seat.
    room_name: str | None
    seat_label: str | None


class PrintRowOut(Contract):
    learner_id: Id
    name: str
    learner_number: str
    #: Null without a valid ticket.
    ticket_number: str | None
    seats: list[PrintSeatOut]


class ExamPrintOut(Contract):
    exam_name: str
    papers: list[PrintPaperOut]
    rows: list[PrintRowOut]
