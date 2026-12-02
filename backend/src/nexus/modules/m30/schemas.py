"""Frozen M30 wire shapes from contracts/src/courses.ts (D96)."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Body = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
Bps = Annotated[int, Field(ge=0, le=10000)]


class Record(Contract):
    id: Id
    tenant_id: Id


class CourseSpaceOut(Record):
    institution_id: Id
    kind: Literal["class", "course", "community"]
    subject_offering_id: Id | None
    code: Code
    title: Title
    summary: str | None
    academic_year_id: Id | None
    staff_profile_ids: list[Id]
    class_group_ids: list[Id]
    status: Literal["draft", "published", "archived"]
    starts_on: date | None
    ends_on: date | None
    self_enrol: bool
    created_at: datetime
    updated_at: datetime


class CourseModuleOut(Record):
    course_space_id: Id
    title: Title
    order: Annotated[int, Field(ge=1)]
    unlock_on: date | None
    prerequisite_module_ids: list[Id]
    outcome_ids: list[Id]


class CourseItemOut(Record):
    module_id: Id
    kind: Literal["page", "file", "link", "content", "assignment", "test", "live_session", "discussion"]
    title: Title
    order: Annotated[int, Field(ge=1)]
    ref_id: Id | None
    url: str | None
    required: bool
    completion: Literal["none", "view", "submit", "pass"]
    pass_mark_bps: Annotated[int, Field(ge=1, le=10000)] | None
    due_at: datetime | None
    published: bool


class CourseProgressOut(Contract):
    tenant_id: Id
    course_space_id: Id
    learner_id: Id
    completed_item_ids: list[Id]
    percent_bps: Bps
    last_activity_at: datetime | None


class DiscussionThreadOut(Record):
    course_space_id: Id
    title: Title
    author_profile_id: Id
    pinned: bool
    locked: bool
    post_count: Annotated[int, Field(ge=0)]
    last_post_at: datetime | None
    created_at: datetime


class DiscussionPostIn(Contract):
    parent_post_id: Id | None
    body: Body


class DiscussionPostOut(Record):
    thread_id: Id
    parent_post_id: Id | None
    author_profile_id: Id
    body: Body
    hidden: bool
    hidden_by_profile_id: Id | None
    created_at: datetime
    edited_at: datetime | None
