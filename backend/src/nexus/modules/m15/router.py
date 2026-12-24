"""M15 academic structure endpoints."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import ValidationError
from sqlalchemy import select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.models import ClassGroup, Program, Subject, SubjectOffering, YearLevel
from nexus.modules.m15.schemas import (
    ClassGroupIn,
    ClassGroupOut,
    Input,
    ProgramIn,
    ProgramOut,
    StructureIn,
    StructureOut,
    SubjectIn,
    SubjectOfferingOut,
    SubjectOut,
    YearLevelOut,
)
from nexus.modules.m15.service import create_group, read_page, year_exists
from nexus.modules.m15.writes import add_structure, save_program, save_subject

router = APIRouter(prefix="/api/v1", tags=["m15 academic structure"])
Reader = Annotated[Authorized, Depends(require("m15.structure.read", "M15"), scope="function")]
Manager = Annotated[Authorized, Depends(require("m15.structure.manage", "M15"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/programs")
async def programs(auth: Reader, page: Paging) -> Page[ProgramOut]:
    return await read_page(auth.ctx.db, select(Program).order_by(Program.id), ProgramOut, page)


@router.get("/year-levels")
async def year_levels(auth: Reader, page: Paging) -> Page[YearLevelOut]:
    return await read_page(auth.ctx.db, select(YearLevel).order_by(YearLevel.id), YearLevelOut, page)


@router.get("/class-groups")
async def class_groups(auth: Reader, page: Paging) -> Page[ClassGroupOut]:
    return await read_page(auth.ctx.db, select(ClassGroup).order_by(ClassGroup.id), ClassGroupOut, page)


@router.get("/subjects")
async def subjects(auth: Reader, page: Paging) -> Page[SubjectOut]:
    return await read_page(auth.ctx.db, select(Subject).order_by(Subject.id), SubjectOut, page)


@router.get("/subject-offerings")
async def subject_offerings(
    auth: Reader, page: Paging, academic_year_id: Annotated[str | None, Query(alias="academicYearId")] = None
) -> Page[SubjectOfferingOut]:
    query = select(SubjectOffering).order_by(SubjectOffering.id)
    if academic_year_id is not None:
        if not await year_exists(auth.ctx.db, academic_year_id):
            raise ApiError(404, "not_found", "Not found.")
        query = query.where(SubjectOffering.academic_year_id == academic_year_id)
    return await read_page(auth.ctx.db, query, SubjectOfferingOut, page)


async def _body[In: Input](schema: type[In], request: Request) -> In:
    """Read after the guard, so malformed JSON cannot mask a disabled module or missing permission."""
    try:
        return schema.model_validate_json(await request.body())
    except ValidationError as exc:
        details = []
        for issue in exc.errors(include_input=False):
            extra = issue["type"] == "extra_forbidden"
            path = ".".join(map(str, issue["loc"][:-1] if extra else issue["loc"]))
            inner = issue.get("ctx", {}).get("path")  # a rule over several fields names its own
            details.append(
                ApiErrorDetail(
                    path=".".join(part for part in (path, inner) if part),
                    message="Invalid JSON body" if issue["type"] == "json_invalid" else issue["msg"],
                )
            )
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None


def _documents(schema: type[Input]) -> dict[str, Any]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.post("/class-groups", status_code=201, openapi_extra=_documents(ClassGroupIn))
async def post_class_group(auth: Manager, request: Request) -> ClassGroupOut:
    return await create_group(auth, await _body(ClassGroupIn, request))


@router.post("/programs", status_code=201, openapi_extra=_documents(ProgramIn))
async def post_program(auth: Manager, request: Request) -> ProgramOut:
    return await save_program(auth, await _body(ProgramIn, request))


@router.put("/programs/{program_id}", openapi_extra=_documents(ProgramIn))
async def put_program(auth: Manager, program_id: str, request: Request) -> ProgramOut:
    return await save_program(auth, await _body(ProgramIn, request), program_id)


@router.post("/subjects", status_code=201, openapi_extra=_documents(SubjectIn))
async def post_subject(auth: Manager, request: Request) -> SubjectOut:
    return await save_subject(auth, await _body(SubjectIn, request))


@router.put("/subjects/{subject_id}", openapi_extra=_documents(SubjectIn))
async def put_subject(auth: Manager, subject_id: str, request: Request) -> SubjectOut:
    return await save_subject(auth, await _body(SubjectIn, request), subject_id)


@router.post("/academic-structure", status_code=201, openapi_extra=_documents(StructureIn))
async def post_structure(auth: Manager, request: Request) -> StructureOut:
    return await add_structure(auth, await _body(StructureIn, request))
