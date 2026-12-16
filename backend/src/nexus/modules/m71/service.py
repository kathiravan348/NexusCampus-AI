"""M71 research lookups and visibility on top of the active tenant's RLS context (NEX-454, NEX-488)."""

from sqlalchemy import Select, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m71.models import ResearchGrant, ResearchProject, ResearchPublication

RESEARCH_READ = "m71.research.read"
RESEARCH_MANAGE = "m71.research.manage"
ETHICS_DECIDE = "m71.ethics.decide"
READER_PUBLICATION_STATUSES = ("accepted", "published")
READER_PROJECT_STATUSES = ("active", "completed")


def can_manage(auth: Authorized) -> bool:
    return auth.grants.has(RESEARCH_MANAGE)


def visible_projects(auth: Authorized) -> Select[ResearchProject]:
    """Readers see active and completed projects; managers see all (the mock's `visibleProjects`)."""
    statement = select(ResearchProject)
    if not can_manage(auth):
        statement = statement.where(ResearchProject.status.in_(READER_PROJECT_STATUSES))
    return statement


def visible_grants(auth: Authorized) -> Select[ResearchGrant]:
    """Grants of visible projects; readers never see `drafting` grants."""
    statement = select(ResearchGrant)
    if not can_manage(auth):
        visible = visible_projects(auth).with_only_columns(ResearchProject.id).scalar_subquery()
        statement = statement.where(ResearchGrant.project_id.in_(visible), ResearchGrant.status != "drafting")
    return statement


def visible_publications(auth: Authorized) -> Select[ResearchPublication]:
    """Readers see accepted and published records of visible projects or without a project."""
    statement = select(ResearchPublication)
    if not can_manage(auth):
        visible = visible_projects(auth).with_only_columns(ResearchProject.id).scalar_subquery()
        statement = statement.where(
            or_(ResearchPublication.project_id.is_(None), ResearchPublication.project_id.in_(visible)),
            ResearchPublication.status.in_(READER_PUBLICATION_STATUSES),
        )
    return statement


async def project(auth: Authorized, project_id: str) -> ResearchProject:
    row = await auth.ctx.db.scalar(visible_projects(auth).where(ResearchProject.id == project_id))
    if row is None:
        raise not_found()
    return row


async def grant(auth: Authorized, grant_id: str) -> ResearchGrant:
    row = await auth.ctx.db.scalar(select(ResearchGrant).where(ResearchGrant.id == grant_id))
    if row is None:
        raise not_found()
    return row


async def any_project(auth: Authorized, project_id: str) -> ResearchProject:
    """A project of the tenant whatever its status (the ethics filter)."""
    row = await auth.ctx.db.scalar(select(ResearchProject).where(ResearchProject.id == project_id))
    if row is None:
        raise not_found()
    return row
