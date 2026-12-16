"""Read-only M72 routes: frameworks, criteria, evidence links and self-study reports (NEX-455)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m72 import service
from nexus.modules.m72.models import (
    AccreditationCriterion,
    AccreditationEvidenceLink,
    AccreditationFramework,
    AccreditationSelfStudyReport,
)
from nexus.modules.m72.schemas import (
    AccreditationCriterionOut,
    AccreditationEvidenceLinkOut,
    AccreditationFrameworkOut,
    AccreditationSelfStudyReportOut,
)

router = APIRouter(prefix="/api/v1", tags=["m72"])
Entitled = Annotated[Authorized, Depends(require(None, "M72"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.ACCREDITATION_READ) or service.can_manage(auth)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]
Paging = Annotated[PageQuery, Depends(page_query)]
FrameworkFilter = Annotated[str | None, Query(alias="frameworkId")]
CriterionFilter = Annotated[str | None, Query(alias="criterionId")]


@router.get("/accreditation-frameworks")
async def frameworks(auth: Read, page: Paging) -> Page[AccreditationFrameworkOut]:
    statement = service.visible_frameworks(auth).order_by(AccreditationFramework.id)
    return await read_page(auth, statement, AccreditationFrameworkOut, page)


@router.get("/accreditation-criteria")
async def criteria(auth: Read, page: Paging, framework_id: FrameworkFilter = None) -> Page[AccreditationCriterionOut]:
    statement = service.visible_criteria(auth).order_by(
        AccreditationCriterion.framework_id, AccreditationCriterion.sort_order, AccreditationCriterion.id
    )
    if matched := (framework_id or "").strip():
        await service.framework(auth, matched)
        statement = statement.where(AccreditationCriterion.framework_id == matched)
    return await read_page(auth, statement, AccreditationCriterionOut, page)


@router.get("/accreditation-evidence-links")
async def evidence_links(
    auth: Read, page: Paging, criterion_id: CriterionFilter = None
) -> Page[AccreditationEvidenceLinkOut]:
    statement = service.visible_links(auth).order_by(AccreditationEvidenceLink.id)
    if matched := (criterion_id or "").strip():
        await service.criterion(auth, matched)
        statement = statement.where(AccreditationEvidenceLink.criterion_id == matched)
    return await read_page(auth, statement, AccreditationEvidenceLinkOut, page)


@router.get("/accreditation-self-study-reports")
async def reports(
    auth: Read, page: Paging, framework_id: FrameworkFilter = None
) -> Page[AccreditationSelfStudyReportOut]:
    statement = service.visible_reports(auth).order_by(AccreditationSelfStudyReport.id)
    if matched := (framework_id or "").strip():
        await service.framework(auth, matched)
        statement = statement.where(AccreditationSelfStudyReport.framework_id == matched)
    return await read_page(auth, statement, AccreditationSelfStudyReportOut, page)
