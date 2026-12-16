"""M72 accreditation lookups and visibility on top of the active tenant's RLS context (NEX-455)."""

from typing import Any

from sqlalchemy import ScalarSelect, Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m72.models import (
    AccreditationCriterion,
    AccreditationEvidenceLink,
    AccreditationFramework,
    AccreditationSelfStudyReport,
)

ACCREDITATION_READ = "m72.accreditation.read"
ACCREDITATION_MANAGE = "m72.accreditation.manage"


def can_manage(auth: Authorized) -> bool:
    return auth.grants.has(ACCREDITATION_MANAGE)


def visible_frameworks(auth: Authorized) -> Select[AccreditationFramework]:
    """Global and own-tenant frameworks (RLS); readers never see drafts (the mock's `visibleFrameworks`)."""
    statement = select(AccreditationFramework)
    if not can_manage(auth):
        statement = statement.where(AccreditationFramework.status != "draft")
    return statement


def _framework_ids(auth: Authorized) -> ScalarSelect[Any]:
    return visible_frameworks(auth).with_only_columns(AccreditationFramework.id).scalar_subquery()


def visible_criteria(auth: Authorized) -> Select[AccreditationCriterion]:
    return select(AccreditationCriterion).where(AccreditationCriterion.framework_id.in_(_framework_ids(auth)))


def visible_links(auth: Authorized) -> Select[AccreditationEvidenceLink]:
    """Links of visible criteria; readers see accepted links only."""
    criteria = visible_criteria(auth).with_only_columns(AccreditationCriterion.id).scalar_subquery()
    statement = select(AccreditationEvidenceLink).where(AccreditationEvidenceLink.criterion_id.in_(criteria))
    if not can_manage(auth):
        statement = statement.where(AccreditationEvidenceLink.status == "accepted")
    return statement


def visible_reports(auth: Authorized) -> Select[AccreditationSelfStudyReport]:
    """Reports of visible frameworks; readers see approved and submitted reports only."""
    statement = select(AccreditationSelfStudyReport).where(
        AccreditationSelfStudyReport.framework_id.in_(_framework_ids(auth))
    )
    if not can_manage(auth):
        statement = statement.where(AccreditationSelfStudyReport.status.in_(("approved", "submitted")))
    return statement


async def framework(auth: Authorized, framework_id: str) -> AccreditationFramework:
    statement = visible_frameworks(auth).where(AccreditationFramework.id == framework_id)
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def criterion(auth: Authorized, criterion_id: str) -> AccreditationCriterion:
    row = await auth.ctx.db.scalar(visible_criteria(auth).where(AccreditationCriterion.id == criterion_id))
    if row is None:
        raise not_found()
    return row
