"""Guarded M20 gradebook endpoints (order, errors and scope as `m20.ts`; marks replay via `Idempotency-Key`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query, Request, Response
from sqlalchemy import select

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.service import read_page
from nexus.modules.m17.schemas import RosterEntryOut
from nexus.modules.m20 import papers, setup, weights
from nexus.modules.m20.models import GradingScheme, Rubric
from nexus.modules.m20.schemas import (
    AssessmentIn,
    AssessmentOut,
    AssessmentStatusIn,
    GradingSchemeIn,
    GradingSchemeOut,
    MarkEntryIn,
    MarkEntryOut,
    PaperIn,
    PaperOut,
    RubricOut,
    WeightsIn,
    WeightsOut,
    WeightsSaveIn,
    scheme_problems,
    weight_problems,
)
from nexus.modules.m20.service import (
    ENTER,
    READ,
    assessment_of,
    assessment_page,
    mark_page,
    roster_of,
    save_mark,
    today,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m20 gradebook"])
Reader = Annotated[Authorized, Depends(require(READ, "M20"), scope="function")]
Member = Annotated[Authorized, Depends(require(None, "M20"), scope="function")]
Enterer = Annotated[Authorized, Depends(require(ENTER, "M20"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


@router.get("/grading-schemes")
async def grading_schemes(auth: Reader, page: Paging) -> Page[GradingSchemeOut]:
    query = select(GradingScheme).order_by(GradingScheme.list_order, GradingScheme.id)
    return await read_page(auth.ctx.db, query, GradingSchemeOut, page)


@router.get("/assessments")
async def assessments(
    auth: Reader, page: Paging, class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None
) -> Page[AssessmentOut]:
    return await assessment_page(auth, page, (class_group_id or "").strip() or None)


@router.get("/rubrics")
async def rubrics(auth: Reader, page: Paging) -> Page[RubricOut]:
    return await read_page(auth.ctx.db, select(Rubric).order_by(Rubric.list_order, Rubric.id), RubricOut, page)


@router.get("/assessments/{assessment_id}/roster")
async def roster(assessment_id: str, auth: Reader, page: Paging) -> Page[RosterEntryOut]:
    assessment = await assessment_of(auth, assessment_id)
    entries = await roster_of(auth, assessment.subject_offering_id, today())
    return Page.of(entries[page.offset : page.offset + page.page_size], len(entries), page)


@router.get("/assessments/{assessment_id}/marks")
async def marks(assessment_id: str, auth: Member, page: Paging, cipher: Cipher) -> Page[MarkEntryOut]:
    return await mark_page(auth, page, assessment_id, cipher)


@router.put(
    "/assessments/{assessment_id}/marks/{learner_id}",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": MarkEntryIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def put_mark(
    assessment_id: str, learner_id: str, auth: Enterer, request: Request, cipher: Cipher
) -> MarkEntryOut:
    # The mock's order: module → permission (guard) → active staff profile → assessment → open → body → roster →
    # maximum → rubric.
    return await save_mark(auth, assessment_id, learner_id, await request.body(), cipher)


Input = Annotated[Any, Body()]
Setup = Annotated[Authorized, Depends(require(ENTER, "M20", people_only=True), scope="function")]
Person = Annotated[Authorized, Depends(require(None, "M20", people_only=True), scope="function")]


async def _scheme_keeper(auth: Person) -> Authorized:
    # `require` takes rights of its own module only; this one belongs to M15.
    if not auth.grants.has(setup.HEAD):
        raise setup.forbidden()
    return auth


SchemeKeeper = Annotated[Authorized, Depends(_scheme_keeper, scope="function")]


@router.post("/grading-schemes", status_code=201)
async def post_grading_scheme(auth: SchemeKeeper, body: Input) -> GradingSchemeOut:
    return await setup.save_scheme(auth, parse_body(GradingSchemeIn, body, scheme_problems))


@router.put("/grading-schemes/{scheme_id}")
async def put_grading_scheme(auth: SchemeKeeper, scheme_id: str, body: Input) -> GradingSchemeOut:
    return await setup.save_scheme(auth, parse_body(GradingSchemeIn, body, scheme_problems), scheme_id)


@router.post("/assessments", status_code=201)
async def post_assessment(auth: Setup, body: Input) -> AssessmentOut:
    return await setup.save_assessment(auth, parse_body(AssessmentIn, body))


@router.put("/assessments/{assessment_id}")
async def put_assessment(auth: Setup, assessment_id: str, body: Input) -> AssessmentOut:
    return await setup.save_assessment(auth, parse_body(AssessmentIn, body), assessment_id)


@router.post("/assessments/{assessment_id}/status")
async def post_assessment_status(auth: Setup, assessment_id: str, body: Input) -> AssessmentOut:
    return await setup.move(auth, assessment_id, parse_body(AssessmentStatusIn, body))


@router.post("/subject-offerings/{offering_id}/weights/preview")
async def post_weights_preview(auth: Setup, offering_id: str, body: Input) -> WeightsOut:
    return await weights.preview(auth, offering_id, parse_body(WeightsIn, body, weight_problems))


@router.post("/subject-offerings/{offering_id}/weights")
async def post_weights(auth: Setup, offering_id: str, body: Input) -> WeightsOut:
    return await weights.save(auth, offering_id, parse_body(WeightsSaveIn, body, weight_problems))


PaperMaker = Annotated[Authorized, Depends(require(READ, "M20", people_only=True), scope="function")]


@router.post("/gradebook-papers")
async def post_gradebook_paper(auth: PaperMaker, body: Input, response: Response) -> PaperOut:
    response.headers["Cache-Control"] = "private, no-store"
    return await papers.paper(auth, parse_body(PaperIn, body))
