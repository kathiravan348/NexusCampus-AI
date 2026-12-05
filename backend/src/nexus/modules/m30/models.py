"""SQLAlchemy mappings for migrations 0042_courses and 0068_seal_courses_assignments (M30, NEX-281, NEX-339)."""

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column


def _ids(column: str, limit: int) -> CheckConstraint:
    return CheckConstraint(f"m29_ids_valid({column}, {limit})", name=f"{column}_valid")


def _profile(column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"])


def _sealed(column: str) -> CheckConstraint:
    return CheckConstraint(
        f"{column} IS NULL OR {column} ~ '^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'",
        name=f"{column}_encrypted",
    )


class CourseRow:
    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class CourseSpace(CourseRow, Base):
    __tablename__ = "course_spaces"
    __table_args__ = (
        ForeignKeyConstraint(["institution_id", "tenant_id"], ["institutions.id", "institutions.tenant_id"]),
        ForeignKeyConstraint(
            ["subject_offering_id", "tenant_id"], ["subject_offerings.id", "subject_offerings.tenant_id"]
        ),
        ForeignKeyConstraint(
            ["academic_year_id", "tenant_id"], ["academic_calendars.id", "academic_calendars.tenant_id"]
        ),
        UniqueConstraint("id", "tenant_id", name="uq_course_spaces_ref_tenant"),
        CheckConstraint("kind IN ('class', 'course', 'community')", name="kind_valid"),
        CheckConstraint("status IN ('draft', 'published', 'archived')", name="status_valid"),
        CheckConstraint("(kind = 'class') = (subject_offering_id IS NOT NULL)", name="offering_valid"),
        CheckConstraint("kind <> 'class' OR academic_year_id IS NOT NULL", name="year_valid"),
        CheckConstraint("NOT self_enrol OR kind = 'course'", name="self_enrol_valid"),
        CheckConstraint("ends_on >= starts_on", name="dates_valid"),
        CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name="code_valid"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("length(summary) <= 2000", name="summary_valid"),
        CheckConstraint("cardinality(staff_profile_ids) >= 1", name="staff_present"),
        _ids("staff_profile_ids", 20),
        _ids("class_group_ids", 20),
        CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    subject_offering_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str | None] = mapped_column(Text())
    academic_year_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    staff_profile_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    class_group_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    status: Mapped[str] = mapped_column(String(16))
    starts_on: Mapped[date | None] = mapped_column(Date())
    ends_on: Mapped[date | None] = mapped_column(Date())
    self_enrol: Mapped[bool] = mapped_column(Boolean())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class CourseModule(CourseRow, Base):
    __tablename__ = "course_modules"
    __table_args__ = (
        ForeignKeyConstraint(["course_space_id", "tenant_id"], ["course_spaces.id", "course_spaces.tenant_id"]),
        UniqueConstraint("id", "tenant_id", name="uq_course_modules_ref_tenant"),
        UniqueConstraint("course_space_id", "order", name="uq_course_modules_space_order"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint('"order" >= 1', name="order_positive"),
        CheckConstraint("NOT (id = ANY(prerequisite_module_ids))", name="not_own_prerequisite"),
        _ids("prerequisite_module_ids", 10),
        _ids("outcome_ids", 20),
    )
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    order: Mapped[int] = mapped_column(Integer())
    unlock_on: Mapped[date | None] = mapped_column(Date())
    prerequisite_module_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))


class CourseItem(CourseRow, Base):
    __tablename__ = "course_items"
    __table_args__ = (
        ForeignKeyConstraint(["module_id", "tenant_id"], ["course_modules.id", "course_modules.tenant_id"]),
        CheckConstraint(
            "kind IN ('page', 'file', 'link', 'content', 'assignment', 'test', 'live_session', 'discussion')",
            name="kind_valid",
        ),
        CheckConstraint("completion IN ('none', 'view', 'submit', 'pass')", name="completion_valid"),
        CheckConstraint(
            "(kind IN ('content', 'assignment', 'test', 'live_session', 'discussion')) = (ref_id IS NOT NULL)",
            name="ref_valid",
        ),
        CheckConstraint("(kind = 'link') = (url IS NOT NULL)", name="url_valid"),
        CheckConstraint("url ~ '^https://'", name="url_https"),
        CheckConstraint(
            "(completion <> 'submit' OR kind = 'assignment') "
            "AND (completion <> 'pass' OR kind IN ('test', 'content', 'assignment'))",
            name="completion_kind_valid",
        ),
        CheckConstraint("(completion = 'pass') = (pass_mark_bps IS NOT NULL)", name="pass_mark_valid"),
        CheckConstraint("pass_mark_bps BETWEEN 1 AND 10000", name="pass_mark_range"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint('"order" >= 1', name="order_positive"),
        Index("ix_course_items_module", "module_id"),
    )
    module_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(200))
    order: Mapped[int] = mapped_column(Integer())
    ref_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    url: Mapped[str | None] = mapped_column(Text())
    required: Mapped[bool] = mapped_column(Boolean())
    completion: Mapped[str] = mapped_column(String(8))
    pass_mark_bps: Mapped[int | None] = mapped_column(Integer())
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    published: Mapped[bool] = mapped_column(Boolean())


class CourseProgress(Base):
    __tablename__ = "course_progress"
    __table_args__ = (
        PrimaryKeyConstraint("course_space_id", "learner_id", name="pk_course_progress"),
        ForeignKeyConstraint(["course_space_id", "tenant_id"], ["course_spaces.id", "course_spaces.tenant_id"]),
        ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        CheckConstraint("percent_bps BETWEEN 0 AND 10000", name="percent_valid"),
        _ids("completed_item_ids", 1000),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    completed_item_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    percent_bps: Mapped[int] = mapped_column(Integer())
    last_activity_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DiscussionThread(CourseRow, Base):
    __tablename__ = "discussion_threads"
    __table_args__ = (
        ForeignKeyConstraint(["course_space_id", "tenant_id"], ["course_spaces.id", "course_spaces.tenant_id"]),
        _profile("author_profile_id"),
        UniqueConstraint("id", "tenant_id", name="uq_discussion_threads_ref_tenant"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="title_valid"),
        CheckConstraint("post_count >= 0", name="post_count_valid"),
        Index("ix_discussion_threads_space", "course_space_id"),
    )
    course_space_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    title: Mapped[str] = mapped_column(String(200))
    author_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    pinned: Mapped[bool] = mapped_column(Boolean())
    locked: Mapped[bool] = mapped_column(Boolean())
    post_count: Mapped[int] = mapped_column(Integer())
    last_post_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


class DiscussionPost(CourseRow, Base):
    __tablename__ = "discussion_posts"
    __table_args__ = (
        ForeignKeyConstraint(["thread_id", "tenant_id"], ["discussion_threads.id", "discussion_threads.tenant_id"]),
        ForeignKeyConstraint(["parent_post_id", "tenant_id"], ["discussion_posts.id", "discussion_posts.tenant_id"]),
        _profile("author_profile_id"),
        _profile("hidden_by_profile_id"),
        UniqueConstraint("id", "tenant_id", name="uq_discussion_posts_ref_tenant"),
        # Offline replay after the 24 h idempotency window: the client's key is kept per author.
        UniqueConstraint("author_profile_id", "client_id", name="uq_discussion_posts_author_client"),
        CheckConstraint("parent_post_id <> id", name="parent_not_self"),
        CheckConstraint("hidden = (hidden_by_profile_id IS NOT NULL)", name="hidden_by_valid"),
        CheckConstraint("edited_at >= created_at", name="edited_at_valid"),
        _sealed("body"),
        CheckConstraint("length(client_id) BETWEEN 1 AND 128", name="client_id_valid"),
        Index("ix_discussion_posts_thread", "thread_id", "created_at"),
    )
    thread_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    parent_post_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    author_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    body: Mapped[str] = mapped_column(Text())
    hidden: Mapped[bool] = mapped_column(Boolean())
    hidden_by_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    client_id: Mapped[str | None] = mapped_column(String(128))
