"""M46 endpoints: engagement, risk scores and interventions, and the three staff writes (shapes, access and errors as
`m46.ts`, NEX-290). No route calls a model; families and learners hold no M46 permission (A-3)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m46 import service
from nexus.modules.m46.schemas import (
    EngagementSnapshotOut,
    InterventionCreateIn,
    InterventionOut,
    InterventionUpdateIn,
    RiskReviewIn,
    RiskScoreOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m46 early warning"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M46"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]


def _body(schema: type[RiskReviewIn] | type[InterventionCreateIn] | type[InterventionUpdateIn]) -> dict[str, Any]:
    return {
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": schema.model_json_schema(by_alias=True)}},
        }
    }


@router.get("/engagement")
async def engagement(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[EngagementSnapshotOut]:
    return await service.engagement(auth, page, learner_id)


@router.get("/risk-scores")
async def risk_scores(
    auth: Reader,
    page: Paging,
    cipher: Cipher,
    learner_id: LearnerId = None,
    level: Annotated[str | None, Query()] = None,
) -> Page[RiskScoreOut]:
    return await service.risk_scores(auth, page, learner_id, level, cipher)


@router.get("/risk-scores/{score_id}")
async def risk_score(auth: Reader, score_id: str, cipher: Cipher) -> RiskScoreOut:
    return await service.risk_score(auth, score_id, cipher)


@router.get("/interventions")
async def interventions(
    auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None
) -> Page[InterventionOut]:
    return await service.interventions(auth, page, learner_id, cipher)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required: the guard replays it inside the key window, the stored key after it.
@router.post("/risk-scores/{score_id}/review", openapi_extra=_body(RiskReviewIn))
async def review_score(auth: Reader, score_id: str, request: Request, cipher: Cipher) -> RiskScoreOut:
    key = request.headers.get("Idempotency-Key")
    return await service.review_score(auth, score_id, key, await request.body(), cipher)


@router.post("/interventions", status_code=201, openapi_extra=_body(InterventionCreateIn))
async def create_intervention(auth: Reader, request: Request, response: Response, cipher: Cipher) -> InterventionOut:
    key = request.headers.get("Idempotency-Key")
    out, created = await service.create_intervention(auth, key, await request.body(), cipher)
    if not created:
        response.status_code = 200
    return out


@router.patch("/interventions/{intervention_id}", openapi_extra=_body(InterventionUpdateIn))
async def update_intervention(auth: Reader, intervention_id: str, request: Request, cipher: Cipher) -> InterventionOut:
    key = request.headers.get("Idempotency-Key")
    return await service.update_intervention(auth, intervention_id, key, await request.body(), cipher)
