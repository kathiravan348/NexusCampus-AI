"""P14 public trust centre (NEX-765, NEX-689; D240, D269): what the public reads, kept by platform staff.

Reads need `ctl.trust.read`, changes `ctl.trust.manage`. `GET /public/trust` and a public report need no sign-in and
hold nothing about a customer. A published update is never changed: the database refuses it too.
"""

import logging
import secrets
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import Table, delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncConnection

from nexus.control.public_trust_tables import certificates, components, incidents, report_files, sub_processors
from nexus.control.resources import engine_of, not_found
from nexus.control.viewer import Viewer, require
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.public_trust import (
    Certification,
    CertificationIn,
    ComponentStateIn,
    IncidentIn,
    IncidentUpdate,
    IncidentUpdateIn,
    PublicTrust,
    ServiceComponent,
    ServiceStatus,
    StatusIncident,
    SubProcessor,
)
from nexus.core.schemas import Contract

log = logging.getLogger("nexus.control")
router = APIRouter(prefix="/control/api/v1", tags=["P14 public trust"])
Reader = Annotated[Viewer, Depends(require("ctl.trust.read"))]
Manager = Annotated[Viewer, Depends(require("ctl.trust.manage"))]
Paging = Annotated[PageQuery, Depends(page_query)]


def _wrong(path: str) -> ApiError:
    return ApiError(400, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message="Invalid")])


def _out[Out: Contract](schema: type[Out], row: Any) -> Out:
    return schema.model_validate({key: value for key, value in row.items() if key in schema.model_fields})


async def _all[Out: Contract](conn: AsyncConnection, schema: type[Out], table: Table, *order: Any) -> list[Out]:
    rows = await conn.execute(select(table).order_by(*order))
    return [_out(schema, row) for row in rows.mappings()]


async def _status(conn: AsyncConnection) -> ServiceStatus:
    parts = await _all(conn, ServiceComponent, components, components.c.position, components.c.code)
    if not parts:
        raise not_found()
    return ServiceStatus.of(parts, datetime.now(UTC).replace(microsecond=0))


async def _page[Out: Contract](
    request: Request, schema: type[Out], table: Table, pages: PageQuery, *order: Any
) -> Page[Out]:
    async with engine_of(request).connect() as conn:
        total = (await conn.execute(select(func.count()).select_from(table))).scalar_one()
        rows = await conn.execute(select(table).order_by(*order).limit(pages.page_size).offset(pages.offset))
        return Page.of([_out(schema, row) for row in rows.mappings()], total, pages)


NEWEST = (incidents.c.started_at.desc(), incidents.c.id)


@router.get("/public-trust/status")
async def status(request: Request, viewer: Reader) -> ServiceStatus:
    async with engine_of(request).connect() as conn:
        return await _status(conn)


@router.get("/public-trust/incidents")
async def list_incidents(request: Request, viewer: Reader, pages: Paging) -> Page[StatusIncident]:
    return await _page(request, StatusIncident, incidents, pages, *NEWEST)


@router.get("/public-trust/certificates")
async def list_certificates(request: Request, viewer: Reader, pages: Paging) -> Page[Certification]:
    return await _page(request, Certification, certificates, pages, certificates.c.position, certificates.c.id)


@router.patch("/public-trust/components/{code}")
async def set_state(request: Request, viewer: Manager, code: str, body: ComponentStateIn) -> ServiceStatus:
    async with engine_of(request).begin() as conn:
        found = await conn.execute(update(components).where(components.c.code == code).values(status=body.status))
        if found.rowcount == 0:
            raise not_found()
        answer = await _status(conn)
    log.info("public status component=%s state=%s staff=%s", code, body.status, viewer.staff_id)
    return answer


@router.post("/public-trust/incidents", status_code=201)
async def add_incident(request: Request, viewer: Manager, body: IncidentIn) -> StatusIncident:
    now = datetime.now(UTC).replace(microsecond=0)
    first = IncidentUpdate(at=now, status="investigating", message=body.message)
    row = StatusIncident(
        id=f"trust-incident-{secrets.token_hex(8)}",
        title=body.title,
        impact=body.impact,
        component_codes=body.component_codes,
        status="investigating",
        started_at=now,
        resolved_at=None,
        updates=[first],
    )
    async with engine_of(request).begin() as conn:
        known = set(await conn.scalars(select(components.c.code)))
        if not set(body.component_codes) <= known:
            raise _wrong("componentCodes")
        updates = [first.model_dump(mode="json", by_alias=True)]
        await conn.execute(incidents.insert().values({**row.model_dump(), "updates": updates}))
    log.info("public incident added id=%s staff=%s", row.id, viewer.staff_id)
    return row


@router.post("/public-trust/incidents/{incident_id}/updates", status_code=201)
async def add_update(request: Request, viewer: Manager, incident_id: str, body: IncidentUpdateIn) -> StatusIncident:
    """What was published stays: an update is only ever added, and a resolved incident is closed."""
    async with engine_of(request).begin() as conn:
        found = await conn.execute(select(incidents).where(incidents.c.id == incident_id).with_for_update())
        old = found.mappings().first()
        if old is None:
            raise not_found()
        if old["status"] == "resolved" or len(old["updates"]) >= 100:
            raise ApiError(409, "conflict", "This incident is closed.")
        now = datetime.now(UTC).replace(microsecond=0)
        entry = IncidentUpdate(at=now, status=body.status, message=body.message)
        changed = {
            "status": body.status,
            "resolved_at": now if body.status == "resolved" else None,
            "updates": [*old["updates"], entry.model_dump(mode="json", by_alias=True)],
        }
        await conn.execute(update(incidents).where(incidents.c.id == incident_id).values(changed))
        row = _out(StatusIncident, {**old, **changed})
    log.info("public incident update id=%s state=%s staff=%s", incident_id, body.status, viewer.staff_id)
    return row


def _certificate(body: CertificationIn, row_id: str, file_id: str | None) -> Certification:
    draft = Certification.model_construct(**body.model_dump(), id=row_id, report_file_id=file_id)
    if (path := draft.problem()) is not None:
        raise _wrong(path)
    return draft


@router.post("/public-trust/certificates", status_code=201)
async def add_certificate(request: Request, viewer: Manager, body: CertificationIn) -> Certification:
    row = _certificate(body, f"trust-cert-{secrets.token_hex(8)}", None)
    async with engine_of(request).begin() as conn:
        await conn.execute(certificates.insert().values(row.model_dump()))
    log.info("public certificate added id=%s staff=%s", row.id, viewer.staff_id)
    return row


@router.patch("/public-trust/certificates/{row_id}")
async def change_certificate(request: Request, viewer: Manager, row_id: str, body: CertificationIn) -> Certification:
    async with engine_of(request).begin() as conn:
        found = await conn.execute(
            select(certificates.c.report_file_id).where(certificates.c.id == row_id).with_for_update()
        )
        old = found.first()
        if old is None:
            raise not_found()
        row = _certificate(body, row_id, None if body.report_access == "none" else old.report_file_id)
        if row.report_file_id is None:
            await conn.execute(delete(report_files).where(report_files.c.certificate_id == row_id))
        await conn.execute(update(certificates).where(certificates.c.id == row_id).values(row.model_dump()))
    log.info("public certificate changed id=%s staff=%s", row_id, viewer.staff_id)
    return row


@router.get("/public/trust")
async def public_trust(request: Request, response: Response) -> PublicTrust:
    """No sign-in. Installations copy this; it says nothing about who asks or who our customers are."""
    async with engine_of(request).connect() as conn:
        recent = await conn.execute(select(incidents).order_by(*NEWEST).limit(200))
        answer = PublicTrust(
            status=await _status(conn),
            incidents=[_out(StatusIncident, row) for row in recent.mappings()],
            certifications=await _all(conn, Certification, certificates, certificates.c.position, certificates.c.id),
            sub_processors=await _all(
                conn, SubProcessor, sub_processors, sub_processors.c.position, sub_processors.c.id
            ),
        )
    response.headers["Cache-Control"] = "public, max-age=30"
    return answer


@router.get("/public/trust/reports/{file_id}")
async def public_report(request: Request, file_id: str) -> Response:
    """A report marked public, while its certificate is valid. Every other one looks missing (D269)."""
    async with engine_of(request).connect() as conn:
        found = await conn.execute(select(certificates).where(certificates.c.report_file_id == file_id))
        row = found.mappings().first()
        if row is None or not _out(Certification, row).is_open_to_all(datetime.now(UTC).date()):
            raise not_found()
        content = await conn.scalar(select(report_files.c.content).where(report_files.c.id == file_id))
    if content is None:
        raise not_found()
    headers = {"Content-Disposition": 'attachment; filename="report.pdf"', "X-Content-Type-Options": "nosniff"}
    return Response(bytes(content), media_type="application/pdf", headers=headers)


def seed_rows(conn: Any, data: dict[str, Any]) -> int:
    """Upserts the demo trust centre."""
    status = data.get("public_status") or {"components": []}
    parts: list[tuple[Table, type[Contract], list[dict[str, Any]]]] = [
        (components, ServiceComponent, status["components"]),
        (incidents, StatusIncident, data.get("public_incidents", [])),
        (certificates, Certification, data.get("public_certificates", [])),
        (sub_processors, SubProcessor, data.get("public_sub_processors", [])),
    ]
    count = 0
    for table, schema, rows in parts:
        for at, raw in enumerate(rows):
            row = schema.model_validate(raw).model_dump()
            if table is incidents:
                row["updates"] = raw["updates"]
            else:
                row["position"] = at
            key = next(iter(table.primary_key.columns)).name
            stmt = pg_insert(table).values(row)
            # A published update is never changed, so incidents that are there stay as they are.
            changes = {name: value for name, value in row.items() if name != key}
            conn.execute(
                stmt.on_conflict_do_nothing()
                if table is incidents
                else stmt.on_conflict_do_update(index_elements=[key], set_=changes)
            )
            count += 1
    return count
