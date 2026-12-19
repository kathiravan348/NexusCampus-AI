"""M65 request and response contracts."""

from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator
from pydantic.alias_generators import to_camel

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, Day, RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field


class SquadMember(WriteInput):
    learner_id: RecordId
    position: Annotated[str, BeforeValidator(_trimmed(30))] | None
    captain: bool


class SportTeamOut(Contract):
    id: str
    tenant_id: str
    sport: str
    name: str
    age_group: str | None
    gender: str
    active: bool
    coach_staff_profile_ids: list[str]
    squad: list[SquadMember]


class SportFixtureOut(Contract):
    id: str
    tenant_id: str
    team_id: str
    opponent_kind: str
    opponent_name: str
    house_id: str | None
    starts_at: datetime
    venue: str
    home_away: str
    event_id: str | None
    status: str
    our_score: int | None
    their_score: int | None
    outcome: str | None
    created_at: datetime
    updated_at: datetime


class MatchContributionOut(Contract):
    id: str
    tenant_id: str
    fixture_id: str
    learner_id: str
    kind: str
    value: int
    minute: int | None


class TrainingSessionOut(Contract):
    id: str
    tenant_id: str
    team_id: str
    starts_at: datetime
    duration_minutes: int
    focus: str
    coach_staff_profile_id: str


class TrainingAttendanceOut(Contract):
    id: str
    tenant_id: str
    session_id: str
    learner_id: str
    status: str
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str
    at: datetime


class FitnessRecordOut(Contract):
    id: str
    tenant_id: str
    learner_id: str
    test_name: str
    value: float
    unit: str
    tested_on: date
    notes: str | None
    recorded_by_staff_profile_id: str
    created_at: datetime


Sport = Annotated[str, BeforeValidator(_trimmed(40))]
Name = Annotated[str, BeforeValidator(_trimmed(200))]
AgeGroup = Annotated[str, BeforeValidator(_trimmed(20))]
Gender = Literal["boys", "girls", "mixed", "open"]
Coaches = Annotated[list[RecordId], Field(min_length=1, max_length=4)]
Venue = Annotated[str, BeforeValidator(_trimmed(100))]
Score = Annotated[int, Field(ge=0, le=999)]


class TeamIn(WriteInput):
    sport: Sport
    name: Name
    age_group: AgeGroup | None
    gender: Gender
    coach_staff_profile_ids: Coaches
    active: bool

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.coach_staff_profile_ids)) != len(self.coach_staff_profile_ids):
            raise invalid_field("coachStaffProfileIds")
        return self


class TeamPatch(WriteInput):
    sport: Sport | None = None
    name: Name | None = None
    age_group: AgeGroup | None = None
    gender: Gender | None = None
    coach_staff_profile_ids: Coaches | None = None
    active: bool | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("")
        for name in self.model_fields_set - {"age_group"}:
            if getattr(self, name) is None:
                raise invalid_field(to_camel(name))
        if self.coach_staff_profile_ids is not None and len(set(self.coach_staff_profile_ids)) != len(
            self.coach_staff_profile_ids
        ):
            raise invalid_field("coachStaffProfileIds")
        return self


class SquadIn(WriteInput):
    squad: Annotated[list[SquadMember], Field(max_length=60)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (
            len({member.learner_id for member in self.squad}) != len(self.squad)
            or sum(member.captain for member in self.squad) > 1
        ):
            raise invalid_field("squad")
        return self


class FixtureIn(WriteInput):
    team_id: RecordId
    opponent_kind: Literal["school", "house", "club"]
    opponent_name: Name
    house_id: RecordId | None
    starts_at: UtcInstant
    venue: Venue
    home_away: Literal["home", "away", "neutral"]
    event_id: RecordId | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.opponent_kind == "house") != (self.house_id is not None):
            raise invalid_field("houseId")
        return self


class FixturePatch(WriteInput):
    starts_at: UtcInstant | None = None
    venue: Venue | None = None
    status: Literal["scheduled", "postponed", "cancelled"] | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("")
        for name in self.model_fields_set:
            if getattr(self, name) is None:
                raise invalid_field(to_camel(name))
        return self


class ResultIn(WriteInput):
    our_score: Score
    their_score: Score


class ContributionIn(WriteInput):
    learner_id: RecordId
    kind: Literal["goal", "point", "assist", "wicket", "run", "award", "other"]
    value: Annotated[int, Field(ge=1, le=500)]
    minute: Annotated[int, Field(ge=0, le=200)] | None


class SessionIn(WriteInput):
    team_id: RecordId
    starts_at: UtcInstant
    duration_minutes: Annotated[int, Field(ge=15, le=300)]
    focus: Annotated[str, BeforeValidator(_trimmed(200))]


class AttendanceIn(WriteInput):
    session_id: RecordId
    learner_id: RecordId
    status: Literal["present", "absent", "excused", "injured"]
    client_id: ClientId
    device_id: RecordId
    at: UtcInstant


class FitnessIn(WriteInput):
    learner_id: RecordId
    test_name: Annotated[str, BeforeValidator(_trimmed(60))]
    value: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    unit: Literal["seconds", "metres", "count", "kg", "cm", "level"]
    tested_on: Day
    notes: Annotated[str, BeforeValidator(_trimmed(500))] | None
