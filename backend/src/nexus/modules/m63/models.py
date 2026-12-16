"""Tenant-owned service desk records. Sensitive text columns hold ciphertext."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

CATALOGUE_CATEGORIES = ("academic", "finance", "it", "facilities", "hr", "welfare", "other")
AUDIENCES = ("learner", "guardian", "staff", "public")
REQUEST_KINDS = ("request", "complaint", "grievance")
PRIORITIES = ("low", "normal", "high", "urgent")
STATUSES = ("open", "in_progress", "waiting", "resolved", "closed", "withdrawn")
EVENT_KINDS = ("comment", "status_change", "assignment", "escalation")
VISIBILITIES = ("requester", "internal")
SUGGESTION_KINDS = ("triage", "answer_draft")
DECISIONS = ("pending", "accepted", "edited", "rejected")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _ref(column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _enum(column: str, values: tuple[str, ...]) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} IN {values}", name=f"{column}_valid")


def _present(column: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"({column} IS NOT NULL) = ({condition})", name=f"{column}_present")


def _sealed(column: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} ~ '^v1:'", name=f"{column}_sealed")


class ServiceRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True), server_default=sa.text("now()"))


class ServiceCatalogueItem(ServiceRow, Base):
    __tablename__ = "service_catalogue_items"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_service_catalogue_items_ref_tenant"),
        _ref("institution_id", "institutions"),
        sa.CheckConstraint("code ~ '^[A-Z0-9-]{2,30}$'", name="code_valid"),
        sa.CheckConstraint(
            f"{_UTF16_LENGTH.format(column='name')} BETWEEN 1 AND 200 AND name = btrim(name, {_WHITESPACE})",
            name="name_valid",
        ),
        _enum("category", CATALOGUE_CATEGORIES),
        sa.CheckConstraint(
            f"cardinality(audience) >= 1 AND m63_distinct_ids(audience, 4) AND audience <@ ARRAY{list(AUDIENCES)}",
            name="audience_valid",
        ),
        sa.CheckConstraint(
            f"{_UTF16_LENGTH.format(column='owner_role_code')} BETWEEN 1 AND 100 "
            f"AND owner_role_code = btrim(owner_role_code, {_WHITESPACE})",
            name="owner_role_code_valid",
        ),
        sa.CheckConstraint("sla_first_response_hours BETWEEN 1 AND 720", name="first_response_valid"),
        sa.CheckConstraint("sla_resolve_hours BETWEEN sla_first_response_hours AND 2160", name="resolve_valid"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
    )

    institution_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    code: Mapped[str] = mapped_column(sa.String(30))
    name: Mapped[str] = mapped_column(sa.String(200))
    category: Mapped[str] = mapped_column(sa.String(10))
    audience: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    owner_role_code: Mapped[str] = mapped_column(sa.String(100))
    sla_first_response_hours: Mapped[int]
    sla_resolve_hours: Mapped[int]
    active: Mapped[bool]


class ServiceRequest(ServiceRow, Base):
    __tablename__ = "service_requests"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_service_requests_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "reference", name="uq_service_requests_tenant_reference"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_service_requests_tenant_client"),
        _ref("catalogue_item_id", "service_catalogue_items"),
        _ref("raised_by_person_id", "people"),
        _ref("assigned_to_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("reference ~ '^SR-[0-9]{4,10}$'", name="reference_valid"),
        _enum("kind", REQUEST_KINDS),
        _present("catalogue_item_id", "kind = 'request'"),
        sa.CheckConstraint("NOT anonymous OR kind = 'grievance'", name="anonymous_kind_valid"),
        sa.CheckConstraint("anonymous = (raised_by_person_id IS NULL)", name="anonymous_raiser_valid"),
        _sealed("subject"),
        _sealed("body"),
        sa.CheckConstraint("m63_distinct_ids(named_person_ids, 10)", name="named_people_valid"),
        sa.CheckConstraint("kind = 'grievance' OR cardinality(named_person_ids) = 0", name="named_kind_valid"),
        sa.CheckConstraint(
            "assigned_to_staff_profile_id IS NULL OR "
            "m63_staff_profile_allowed(tenant_id, assigned_to_staff_profile_id, named_person_ids)",
            name="assignee_not_named",
        ),
        _enum("priority", PRIORITIES),
        _enum("status", STATUSES),
        _present("resolved_at", "status IN ('resolved', 'closed')"),
        sa.CheckConstraint("first_responded_at >= created_at", name="first_responded_at_valid"),
        sa.CheckConstraint("resolved_at >= created_at", name="resolved_at_valid"),
        sa.CheckConstraint("m63_distinct_ids(attachment_file_ids, 5)", name="attachment_files_valid"),
        sa.CheckConstraint("updated_at >= created_at", name="updated_at_valid"),
        sa.Index("ix_service_requests_raiser", "tenant_id", "raised_by_person_id", "id"),
    )

    reference: Mapped[str] = mapped_column(sa.String(13))
    client_id: Mapped[UUID] = mapped_column(sa.Uuid)
    kind: Mapped[str] = mapped_column(sa.String(9))
    catalogue_item_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    raised_by_person_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    anonymous: Mapped[bool]
    subject: Mapped[str] = mapped_column(sa.Text)
    body: Mapped[str] = mapped_column(sa.Text)
    named_person_ids: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.String(ID_LENGTH)))
    assigned_to_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    priority: Mapped[str] = mapped_column(sa.String(6))
    status: Mapped[str] = mapped_column(sa.String(11))
    first_responded_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    due_by: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    sla_breached: Mapped[bool]
    attachment_file_ids: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))


class ServiceRequestEvent(StaffRow, Base):
    __tablename__ = "service_request_events"
    __table_args__ = (
        _ref("service_request_id", "service_requests"),
        _ref("actor_person_id", "people"),
        _enum("kind", EVENT_KINDS),
        _enum("visibility", VISIBILITIES),
        _sealed("text"),
        _enum("from_status", STATUSES),
        _enum("to_status", STATUSES),
        _present("from_status", "kind = 'status_change'"),
        _present("to_status", "kind = 'status_change'"),
        sa.Index("ix_service_request_events_request", "tenant_id", "service_request_id", "id"),
    )

    service_request_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(13))
    visibility: Mapped[str] = mapped_column(sa.String(9))
    text: Mapped[str | None] = mapped_column(sa.Text)
    from_status: Mapped[str | None] = mapped_column(sa.String(11))
    to_status: Mapped[str | None] = mapped_column(sa.String(11))
    actor_person_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))


class ServiceDeskAiSuggestion(StaffRow, Base):
    __tablename__ = "service_desk_ai_suggestions"
    __table_args__ = (
        _ref("service_request_id", "service_requests"),
        _ref("suggested_catalogue_item_id", "service_catalogue_items"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("m63_suggestion_allowed(tenant_id, service_request_id)", name="request_kind_valid"),
        _enum("kind", SUGGESTION_KINDS),
        sa.CheckConstraint("ai_generated", name="ai_generated_true"),
        _enum("suggested_priority", PRIORITIES),
        sa.CheckConstraint(
            "kind = 'triage' OR (suggested_catalogue_item_id IS NULL AND suggested_priority IS NULL)",
            name="triage_fields_valid",
        ),
        _present("draft_text", "kind = 'answer_draft'"),
        _sealed("draft_text"),
        sa.CheckConstraint("m63_reasons_valid(reasons)", name="reasons_valid"),
        _enum("decision", DECISIONS),
        _present("decided_by_staff_profile_id", "decision <> 'pending'"),
        sa.CheckConstraint(
            "decided_by_staff_profile_id IS NULL OR m63_staff_profile_allowed(tenant_id, decided_by_staff_profile_id)",
            name="decider_staff_profile_valid",
        ),
        _present("decided_at", "decision <> 'pending'"),
        sa.CheckConstraint("decided_at >= created_at", name="decided_at_valid"),
        sa.Index("ix_service_desk_ai_suggestions_request", "tenant_id", "service_request_id", "id"),
    )

    service_request_id: Mapped[str] = mapped_column(sa.String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(sa.String(12))
    ai_generated: Mapped[bool]
    suggested_catalogue_item_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    suggested_priority: Mapped[str | None] = mapped_column(sa.String(6))
    draft_text: Mapped[str | None] = mapped_column(sa.Text)
    reasons: Mapped[list[str]] = mapped_column(sa.ARRAY(sa.Text))
    decision: Mapped[str] = mapped_column(sa.String(8))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
