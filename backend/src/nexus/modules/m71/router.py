"""Read-only M71 routes: projects, grants, budget lines (NEX-454), publications and ethics approvals (NEX-488)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m71 import service
from nexus.modules.m71.models import (
    ResearchBudgetLine,
    ResearchEthicsApproval,
    ResearchGrant,
    ResearchProject,
    ResearchPublication,
)
from nexus.modules.m71.schemas import (
    ResearchBudgetLineOut,
    ResearchEthicsApprovalOut,
    ResearchGrantOut,
    ResearchProjectOut,
    ResearchPublicationOut,
)

router = APIRouter(prefix="/api/v1", tags=["m71"])
Entitled = Annotated[Authorized, Depends(require(None, "M71"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.RESEARCH_MANAGE, "M71"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.RESEARCH_READ) or service.can_manage(auth)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]


def _ethics_reader(auth: Entitled) -> Authorized:
    if not (service.can_manage(auth) or auth.grants.has(service.ETHICS_DECIDE)):
        raise forbidden()
    return auth


EthicsRead = Annotated[Authorized, Depends(_ethics_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]
ProjectFilter = Annotated[str | None, Query(alias="projectId")]
GrantFilter = Annotated[str | None, Query(alias="grantId")]


@router.get("/research-projects")
async def projects(auth: Read, page: Paging) -> Page[ResearchProjectOut]:
    statement = service.visible_projects(auth).order_by(ResearchProject.id)
    return await read_page(auth, statement, ResearchProjectOut, page)


@router.get("/research-projects/{project_id}")
async def project(auth: Read, project_id: str) -> ResearchProjectOut:
    return ResearchProjectOut.model_validate(await service.project(auth, project_id), from_attributes=True)


@router.get("/research-grants")
async def grants(auth: Read, page: Paging, project_id: ProjectFilter = None) -> Page[ResearchGrantOut]:
    statement = service.visible_grants(auth).order_by(ResearchGrant.id)
    if matched := (project_id or "").strip():
        await service.project(auth, matched)
        statement = statement.where(ResearchGrant.project_id == matched)
    return await read_page(auth, statement, ResearchGrantOut, page)


@router.get("/research-budget-lines")
async def budget_lines(auth: Manage, page: Paging, grant_id: GrantFilter = None) -> Page[ResearchBudgetLineOut]:
    lines = select(ResearchBudgetLine).order_by(ResearchBudgetLine.id)
    if matched := (grant_id or "").strip():
        await service.grant(auth, matched)
        lines = lines.where(ResearchBudgetLine.grant_id == matched)
    return await read_page(auth, lines, ResearchBudgetLineOut, page)


@router.get("/research-publications")
async def publications(auth: Read, page: Paging, project_id: ProjectFilter = None) -> Page[ResearchPublicationOut]:
    statement = service.visible_publications(auth).order_by(ResearchPublication.id)
    if matched := (project_id or "").strip():
        await service.project(auth, matched)
        statement = statement.where(ResearchPublication.project_id == matched)
    return await read_page(auth, statement, ResearchPublicationOut, page)


@router.get("/research-ethics-approvals")
async def ethics_approvals(
    auth: EthicsRead, page: Paging, project_id: ProjectFilter = None
) -> Page[ResearchEthicsApprovalOut]:
    statement = select(ResearchEthicsApproval).order_by(ResearchEthicsApproval.id)
    if matched := (project_id or "").strip():
        await service.any_project(auth, matched)
        statement = statement.where(ResearchEthicsApproval.project_id == matched)
    return await read_page(auth, statement, ResearchEthicsApprovalOut, page)
