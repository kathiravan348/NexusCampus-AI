"""OneRoster 1.2 rostering, as provider (M75, E-8, D293): read only, for API clients.

A client signs in as for the public API (`/api/v1/oauth/token`) and needs the rights of what it reads. Our records keep
their own ids as `sourcedId`: a subject is a course, a subject offering is a class. Grades are not offered here, because
the right to read marks can never be handed to a client (D270).
"""

import re
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy import Select, func, select

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, require
from nexus.modules.m75 import oneroster_shapes as shapes

router = APIRouter(prefix=f"/api/v1{shapes.PATH}", tags=["m75 oneroster"], include_in_schema=False)
ONEROSTER_RIGHTS = {"m01.institution.read", "m02.user.read", "m13.learner.read", "m15.structure.read"}
_SCOPE = "https://purl.imsglobal.org/spec/or/v1p2/scope/"
ONEROSTER_SCOPES = (f"{_SCOPE}roster.readonly", f"{_SCOPE}roster-core.readonly")
Orgs = Annotated[Authorized, Depends(require("m01.institution.read", "M01"), scope="function")]
Structure = Annotated[Authorized, Depends(require("m15.structure.read", "M15"), scope="function")]
Users = Annotated[Authorized, Depends(require("m02.user.read", "M02"), scope="function")]
Learners = Annotated[Authorized, Depends(require("m13.learner.read", "M13"), scope="function")]
Limit = Annotated[int, Query(ge=1, le=1000)]
Offset = Annotated[int, Query(ge=0)]
Filter = Annotated[str | None, Query(max_length=300)]
_FILTER = re.compile(r"(sourcedId|dateLastModified)(>=|<=|=|>|<)'([^'\x00]{1,200})'")
_OPERATORS: dict[str, Callable[[Any, Any], Any]] = {
    "=": lambda a, b: a == b,
    ">": lambda a, b: a > b,
    ">=": lambda a, b: a >= b,
    "<": lambda a, b: a < b,
    "<=": lambda a, b: a <= b,
}


def _bad(path: str) -> ApiError:
    return ApiError(400, "invalid_request", f"The value of {path} is not supported.")


def _clients_only(auth: Authorized) -> None:
    if auth.ctx.tenant.client is None:
        raise ApiError(403, "forbidden", "OneRoster is for API clients.")


async def _list(
    auth: Authorized,
    request: Request,
    query: Select[Any] | Any,
    shape: Callable[[Any], dict[str, Any]],
    name: str,
    paging: tuple[int, int, str | None],
) -> JSONResponse:
    """`query` gives `id`, `updated_at` and what `shape` needs. Sorted by id, so pages never overlap."""
    _clients_only(auth)
    limit, offset, wanted = paging
    rows = query.subquery()
    statement = select(rows)
    if wanted is not None:
        found = _FILTER.fullmatch(wanted.strip())
        if found is None:
            raise _bad("filter")
        field, sign, value = found.groups()
        if field == "sourcedId":
            statement = statement.where(_OPERATORS[sign](rows.c.id, value))
        else:
            try:
                moment = datetime.fromisoformat(value)
            except ValueError:
                raise _bad("filter") from None
            moment = moment if moment.tzinfo else moment.replace(tzinfo=UTC)
            statement = statement.where(_OPERATORS[sign](rows.c.updated_at, moment))
    db = auth.ctx.db
    total = await db.scalar(select(func.count()).select_from(statement.subquery())) or 0
    page = await db.execute(statement.order_by(rows.c.id).limit(limit).offset(offset))
    headers = {"X-Total-Count": str(total)}
    if offset + limit < total:
        following = request.url.include_query_params(limit=limit, offset=offset + limit)
        headers["Link"] = f'<{following.path}?{following.query}>; rel="next"'
    return JSONResponse({name: [shape(row) for row in page]}, headers=headers)


async def _one(auth: Authorized, query: Any, shape: Callable[[Any], dict[str, Any]], name: str, row_id: str) -> Any:
    _clients_only(auth)
    rows = query.subquery()
    row = (await auth.ctx.db.execute(select(rows).where(rows.c.id == row_id))).first()
    if row is None:
        raise ApiError(404, "not_found", "Not found.")
    return {name: shape(row)}


def _paging(limit: Limit = 100, offset: Offset = 0, filter: Filter = None) -> tuple[int, int, str | None]:
    return limit, offset, filter


Paging = Annotated[tuple[int, int, str | None], Depends(_paging)]


@router.get("/orgs")
@router.get("/schools")
async def orgs(auth: Orgs, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.ORGS, shapes.org_out, "orgs", paging)


@router.get("/orgs/{row_id}")
@router.get("/schools/{row_id}")
async def org(auth: Orgs, row_id: str) -> Any:
    return await _one(auth, shapes.ORGS, shapes.org_out, "org", row_id)


@router.get("/academicSessions")
async def sessions(auth: Orgs, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.SESSIONS, shapes.session_out, "academicSessions", paging)


@router.get("/academicSessions/{row_id}")
async def session(auth: Orgs, row_id: str) -> Any:
    return await _one(auth, shapes.SESSIONS, shapes.session_out, "academicSession", row_id)


@router.get("/courses")
async def courses(auth: Structure, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.COURSES, shapes.course_out, "courses", paging)


@router.get("/courses/{row_id}")
async def course(auth: Structure, row_id: str) -> Any:
    return await _one(auth, shapes.COURSES, shapes.course_out, "course", row_id)


@router.get("/classes")
async def classes(auth: Structure, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.CLASSES, shapes.class_out, "classes", paging)


@router.get("/classes/{row_id}")
async def one_class(auth: Structure, row_id: str) -> Any:
    return await _one(auth, shapes.CLASSES, shapes.class_out, "class", row_id)


@router.get("/users")
async def users(auth: Users, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.users_query("staff", "learner"), shapes.user_out, "users", paging)


@router.get("/teachers")
async def teachers(auth: Users, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.users_query("staff"), shapes.user_out, "users", paging)


@router.get("/students")
async def students(auth: Users, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.users_query("learner"), shapes.user_out, "users", paging)


@router.get("/users/{row_id}")
async def user(auth: Users, row_id: str) -> Any:
    return await _one(auth, shapes.users_query("staff", "learner"), shapes.user_out, "user", row_id)


@router.get("/enrollments")
async def enrolments(auth: Learners, request: Request, paging: Paging) -> JSONResponse:
    return await _list(auth, request, shapes.enrolments_query(), shapes.enrolment_out, "enrollments", paging)


@router.get("/enrollments/{row_id}")
async def enrolment(auth: Learners, row_id: str) -> Any:
    return await _one(auth, shapes.enrolments_query(), shapes.enrolment_out, "enrollment", row_id)
