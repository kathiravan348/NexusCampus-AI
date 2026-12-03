"""M42 higher-ed reads and staff decisions."""

from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, Query, Request
from starlette.types import ASGIApp, Receive, Scope, Send

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m42 import service
from nexus.modules.m42.models import (
    DegreeAudit,
    ElectiveRegistration,
    PathAdvice,
    ProgramRequirement,
    RegistrationWindow,
    Thesis,
)
from nexus.modules.m42.schemas import (
    DegreeAuditOut,
    ElectiveRegistrationOut,
    PathAdviceOut,
    ProgramRequirementOut,
    RegistrationDecisionIn,
    RegistrationWindowOut,
    ThesisOut,
)

router = APIRouter(prefix="/api/v1", tags=["m42 higher-ed academics"])
RegistrationReader = Annotated[Authorized, Depends(require(service.REGISTRATION_READ, "M42"), scope="function")]
AuditReader = Annotated[Authorized, Depends(require(service.AUDIT_READ, "M42"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
WindowId = Annotated[str | None, Query(alias="windowId")]
_WRITES = {("elective-registrations", "decision"), ("path-advice", "review")}
_KEY_HEADER = b"idempotency-key"


class RegistrarIdempotency:
    """Pass M42 keys to the registrar transaction, which replays the current stored row."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] == "POST":
            parts = scope["path"].split("/")
            if len(parts) == 6 and parts[:3] == ["", "api", "v1"] and (parts[3], parts[5]) in _WRITES:
                key = next((value for name, value in scope["headers"] if name.lower() == _KEY_HEADER), None)
                scope = {
                    **scope,
                    "headers": [(name, value) for name, value in scope["headers"] if name.lower() != _KEY_HEADER],
                    "state": {**scope.get("state", {}), "m42_request_key": key.decode("latin-1") if key else None},
                }
        await self.app(scope, receive, send)


def with_registrar_idempotency(app: FastAPI) -> APIRouter:
    app.add_middleware(RegistrarIdempotency)
    return router


def _request_key(request: Request) -> str | None:
    key = getattr(request.state, "m42_request_key", None)
    return key if isinstance(key, str) else request.headers.get("Idempotency-Key")


@router.get("/program-requirements")
async def program_requirements(auth: RegistrationReader, page: Paging) -> Page[ProgramRequirementOut]:
    return await service.page(auth, page, ProgramRequirement, ProgramRequirementOut)


@router.get("/registration-windows")
async def registration_windows(auth: RegistrationReader, page: Paging) -> Page[RegistrationWindowOut]:
    return await service.page(auth, page, RegistrationWindow, RegistrationWindowOut)


@router.get("/elective-registrations")
async def elective_registrations(
    auth: RegistrationReader, page: Paging, learner_id: LearnerId = None, window_id: WindowId = None
) -> Page[ElectiveRegistrationOut]:
    by_window = await service.window_filter(auth, window_id)
    by_learner = await service.learner_filter(auth, ElectiveRegistration.learner_id, learner_id)
    return await service.page(auth, page, ElectiveRegistration, ElectiveRegistrationOut, *by_window, *by_learner)


@router.get("/degree-audits")
async def degree_audits(auth: AuditReader, page: Paging, learner_id: LearnerId = None) -> Page[DegreeAuditOut]:
    filters = await service.learner_filter(auth, DegreeAudit.learner_id, learner_id)
    return await service.page(auth, page, DegreeAudit, DegreeAuditOut, *filters)


@router.get("/theses")
async def theses(auth: AuditReader, page: Paging, learner_id: LearnerId = None) -> Page[ThesisOut]:
    filters = await service.learner_filter(auth, Thesis.learner_id, learner_id)
    return await service.page(auth, page, Thesis, ThesisOut, *filters)


@router.get("/path-advice")
async def path_advice(auth: AuditReader, page: Paging, learner_id: LearnerId = None) -> Page[PathAdviceOut]:
    filters = await service.learner_filter(auth, PathAdvice.learner_id, learner_id)
    if not auth.grants.has(service.DECIDE):
        filters = (*filters, PathAdvice.status == "reviewed")
    return await service.page(auth, page, PathAdvice, PathAdviceOut, *filters)


@router.post(
    "/elective-registrations/{registration_id}/decision",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": RegistrationDecisionIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def decide_registration(
    auth: RegistrationReader, registration_id: str, request: Request
) -> ElectiveRegistrationOut:
    writer = await service.writer(auth)
    row = await service.decide_registration(
        writer, registration_id, _request_key(request), await request.body()
    )
    return ElectiveRegistrationOut.model_validate(row, from_attributes=True)


@router.post("/path-advice/{advice_id}/review")
async def review_advice(auth: AuditReader, advice_id: str, request: Request) -> PathAdviceOut:
    row = await service.review_advice(await service.writer(auth), advice_id, _request_key(request))
    return PathAdviceOut.model_validate(row, from_attributes=True)
