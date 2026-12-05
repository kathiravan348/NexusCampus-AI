"""M44 survey reads and offline responses."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import Select, case, func, select
from starlette.datastructures import Headers
from starlette.routing import Match
from starlette.types import ASGIApp, Receive, Scope, Send

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m41.service import found
from nexus.modules.m44 import service
from nexus.modules.m44.models import Survey, SurveyAnsweredMarker, ThemeSummary
from nexus.modules.m44.schemas import (
    QuestionResultOut,
    SurveyOut,
    SurveyResponseIn,
    SurveyResponseOut,
    SurveysAnsweredOut,
    ThemeSummaryOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m44 surveys"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M44"), scope="function")]
ResultsReader = Annotated[Authorized, Depends(require(service.RESULTS, "M44"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]


class SurveyIdempotency:
    """Keep response bodies and anonymous caller identities out of the shared replay cache."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] == "POST"
            and any(route.matches(scope)[0] == Match.FULL for route in router.routes)
        ):
            scope = {
                **scope,
                "headers": [(name, value) for name, value in scope["headers"] if name != b"idempotency-key"],
                "state": {**scope.get("state", {}), "m44_request_key": Headers(scope=scope).get("idempotency-key")},
            }
        await self.app(scope, receive, send)


async def _page[Row, Out: Contract](
    auth: Authorized, paging: PageQuery, stmt: Select[Row], out: type[Out]
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(paging.page_size).offset(paging.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, paging)


def _visible_surveys(auth: Authorized) -> Select[Survey]:
    stmt = select(Survey).where(Survey.tenant_id == auth.ctx.tenant.tenant_id)
    if auth.grants.has(service.MANAGE):
        return stmt
    own_audience = (
        select(RoleProfile.id)
        .where(
            RoleProfile.tenant_id == Survey.tenant_id,
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == case(service.AUDIENCES, value=Survey.audience),
        )
        .exists()
    )
    return stmt.where(Survey.status.in_(("open", "closed")), own_audience)


@router.get("/surveys")
async def surveys(auth: Reader, page: Paging) -> Page[SurveyOut]:
    return await _page(auth, page, _visible_surveys(auth).order_by(Survey.id), SurveyOut)


@router.get("/surveys/answered")
async def answered(auth: Reader) -> SurveysAnsweredOut:
    rows = await auth.ctx.db.scalars(
        select(SurveyAnsweredMarker.survey_id)
        .where(
            SurveyAnsweredMarker.tenant_id == auth.ctx.tenant.tenant_id,
            SurveyAnsweredMarker.person_id == auth.ctx.person_id,
        )
        .order_by(SurveyAnsweredMarker.survey_id)
        .limit(500)
    )
    return SurveysAnsweredOut(survey_ids=list(rows))


@router.get("/surveys/{survey_id}")
async def survey(auth: Reader, survey_id: str) -> SurveyOut:
    row = await found(auth.ctx.db, _visible_surveys(auth).where(Survey.id == survey_id))
    return SurveyOut.model_validate(row, from_attributes=True)


@router.get("/surveys/{survey_id}/results")
async def results(auth: ResultsReader, survey_id: str, page: Paging) -> Page[QuestionResultOut]:
    return await service.results(auth, survey_id, page)


@router.get("/surveys/{survey_id}/themes")
async def themes(auth: ResultsReader, survey_id: str, page: Paging) -> Page[ThemeSummaryOut]:
    survey = await service.survey_for_results(auth, survey_id)
    stmt = (
        select(ThemeSummary)
        .where(
            ThemeSummary.tenant_id == survey.tenant_id,
            ThemeSummary.survey_id == survey.id,
            ThemeSummary.based_on_responses >= survey.min_responses_to_show,
        )
        .order_by(ThemeSummary.id)
    )
    return await _page(auth, page, stmt, ThemeSummaryOut)


@router.post(
    "/surveys/{survey_id}/responses",
    status_code=201,
    responses={200: {"model": SurveyResponseOut}},
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": SurveyResponseIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def respond(
    auth: Reader, survey_id: str, request: Request, response: Response, cipher: Cipher
) -> SurveyResponseOut:
    out, created = await service.respond(
        auth, survey_id, request.url.path, request.state.m44_request_key, await request.body(), cipher
    )
    if not created:
        response.status_code = 200
    return out
