"""M15 academic structure endpoints."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import ValidationError
from sqlalchemy import select

from nexus.core.bodies import parse_body
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.core.search import Ids, given
from nexus.modules.m15 import classes
from nexus.modules.m15.models import ClassGroup, Program, Subject, SubjectOffering, YearLevel
from nexus.modules.m15.schemas import (
    ClassGroupIn,
    ClassGroupOut,
    GroupCopyIn,
    GroupCopyOut,
    Input,
    OfferingsIn,
    OfferingsOut,
    OfferingUpdateIn,
    ProgramIn,
    ProgramOut,
    StructureIn,
    StructureOut,
    SubjectIn,
    SubjectOfferingOut,
    SubjectOut,
    TeacherOut,
    YearLevelOut,
)
from nexus.modules.m15.service import create_group, read_page, year_exists
from nexus.modules.m15.writes import add_structure, save_program, save_subject

router = APIRouter(prefix="/api/v1", tags=["m15 academic structure"])
Reader = Annotated[Authorized, Depends(require("m15.structure.read", "M15"), scope="function")]
Manager = Annotated[Authorized, Depends(require("m15.structure.manage", "M15"), scope="function")]
#: Staff names are for people in the app, not for API clients (D291).
Person = Annotated[Authorized, Depends(require("m15.structure.manage", "M15", people_only=True), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


class OfferingFilter(Contract):
    ids: Ids | None = None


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
    auth: Reader,
    page: Paging,
    academic_year_id: Annotated[str | None, Query(alias="academicYearId")] = None,
    class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None,
    ids: Annotated[str | None, Query()] = None,
) -> Page[SubjectOfferingOut]:
    query = select(SubjectOffering).order_by(SubjectOffering.id)
    wanted = parse_body(OfferingFilter, given({"ids": ids}, lists=("ids",))).ids
    if wanted is not None:
        query = query.where(SubjectOffering.id.in_(wanted))
    if academic_year_id is not None:
        if not await year_exists(auth.ctx.db, academic_year_id):
            raise ApiError(404, "not_found", "Not found.")
        query = query.where(SubjectOffering.academic_year_id == academic_year_id)
    if class_group_id is not None:
        if await auth.ctx.db.scalar(select(ClassGroup.id).where(ClassGroup.id == class_group_id)) is None:
            raise ApiError(404, "not_found", "Not found.")
        query = query.where(SubjectOffering.class_group_id == class_group_id)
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


@router.put("/class-groups/{group_id}", openapi_extra=_documents(ClassGroupIn))
async def put_class_group(auth: Manager, group_id: str, request: Request) -> ClassGroupOut:
    return await classes.update_group(auth, group_id, await _body(ClassGroupIn, request))


@router.post("/class-groups/copy", status_code=201, openapi_extra=_documents(GroupCopyIn))
async def copy_class_groups(auth: Manager, request: Request) -> GroupCopyOut:
    return await classes.copy_groups(auth, await _body(GroupCopyIn, request))


@router.get("/teachers")
async def teachers(auth: Person, page: Paging) -> Page[TeacherOut]:
    return await classes.teacher_page(auth, page)


@router.post("/subject-offerings", status_code=201, openapi_extra=_documents(OfferingsIn))
async def post_offerings(auth: Manager, request: Request) -> OfferingsOut:
    return await classes.add_offerings(auth, await _body(OfferingsIn, request))


@router.put("/subject-offerings/{offering_id}", openapi_extra=_documents(OfferingUpdateIn))
async def put_offering(auth: Manager, offering_id: str, request: Request) -> SubjectOfferingOut:
    return await classes.update_offering(auth, offering_id, await _body(OfferingUpdateIn, request))


@router.delete("/subject-offerings/{offering_id}", status_code=204)
async def delete_offering(auth: Manager, offering_id: str) -> Response:
    await classes.remove_offering(auth, offering_id)
    return Response(status_code=204)
