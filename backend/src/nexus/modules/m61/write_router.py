"""M61 write and signed-file routes with ordered authorization."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, own_active_staff
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61 import care_writes, files, service, writes
from nexus.modules.m61.models import Allergy, ClinicVisit, HealthFile, MedicationOrder
from nexus.modules.m61.schemas import (
    AllergyIn,
    AllergyOut,
    AllergyUpdateIn,
    ClinicVisitOut,
    DoseIn,
    FetchOut,
    HealthFileOut,
    HealthFileUploadIn,
    HealthIncidentOut,
    ImmunisationIn,
    ImmunisationOut,
    IncidentIn,
    MedicationAdministrationOut,
    MedicationOrderEndIn,
    MedicationOrderIn,
    MedicationOrderOut,
    UploadOut,
    VisitCloseIn,
    VisitOpenIn,
)
from nexus.modules.m85.write_router import _parse

router = APIRouter(prefix="/api/v1", tags=["m61"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(*permissions: str, required: bool = False) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permissions[0] if len(permissions) == 1 else None, "M61")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                permission = next((p for p in permissions if auth.grants.has(p)), None)
                if permission is None:
                    raise forbidden()
                staff = await own_active_staff(auth)
                key = request.headers.get(idempotency.HEADER, "").strip()
                if required and not key:
                    raise invalid_field("Idempotency-Key")
                yield writes.Writer(auth, staff, permission)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the health record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Recorder = Annotated[writes.Writer, Depends(_guard(service.RECORD), scope="function")]
Care = Annotated[writes.Writer, Depends(_guard(service.RECORD, required=True), scope="function")]
DoseRecorder = Annotated[writes.Writer, Depends(_guard(service.ADMINISTER, service.RECORD), scope="function")]
LinkReader = Annotated[writes.Writer, Depends(_guard(service.READ, service.RECORD), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        return
    if len(key) > 128 or any(not 32 <= ord(char) <= 126 for char in key):
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M61", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    scoped_key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, scoped_key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M61")


@router.post("/clinic-visits", status_code=201)
async def open_visit(writer: Recorder, request: Request, response: Response) -> ClinicVisitOut:
    cipher = request.app.state.field_cipher
    row, created = await writes.open_visit(writer, _parse(VisitOpenIn, await request.body()), cipher)
    if not created:
        response.status_code = 200
    return await service.reveal(row, ClinicVisitOut, cipher)


@router.post("/clinic-visits/{row_id}/close")
async def close_visit(writer: Recorder, request: Request, row_id: str) -> ClinicVisitOut:
    row = await service.own_row(writer.auth, ClinicVisit, row_id, service.RECORD, lock=True)
    await _claim(writer, request)
    if row.left_at is not None:
        raise conflict()
    cipher = request.app.state.field_cipher
    await writes.close_visit(writer, row, _parse(VisitCloseIn, await request.body()), cipher)
    return await service.reveal(row, ClinicVisitOut, cipher)


@router.post("/medication-administrations", status_code=201)
async def dose(writer: DoseRecorder, request: Request, response: Response) -> MedicationAdministrationOut:
    cipher = request.app.state.field_cipher
    row, created = await writes.record_dose(writer, _parse(DoseIn, await request.body()), cipher)
    if not created:
        response.status_code = 200
    return await service.reveal(row, MedicationAdministrationOut, cipher)


@router.post("/medication-orders", status_code=201)
async def add_medication_order(writer: Care, request: Request) -> MedicationOrderOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await care_writes.add_medication_order(
        writer, _parse(MedicationOrderIn, await request.body()), cipher, request.app.state.settings
    )
    return await service.reveal(row, MedicationOrderOut, cipher)


@router.post("/medication-orders/{row_id}/end")
async def end_medication_order(writer: Care, request: Request, row_id: str) -> MedicationOrderOut:
    row = await service.own_row(writer.auth, MedicationOrder, row_id, service.RECORD, lock=True)
    await _claim(writer, request)
    await care_writes.end_medication_order(writer, row, _parse(MedicationOrderEndIn, await request.body()))
    return await service.reveal(row, MedicationOrderOut, request.app.state.field_cipher)


@router.post("/allergies", status_code=201)
async def add_allergy(writer: Care, request: Request) -> AllergyOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await care_writes.add_allergy(
        writer, _parse(AllergyIn, await request.body()), cipher, request.app.state.settings
    )
    return await service.reveal(row, AllergyOut, cipher)


@router.patch("/allergies/{row_id}")
async def update_allergy(writer: Care, request: Request, row_id: str) -> AllergyOut:
    row = await service.own_row(writer.auth, Allergy, row_id, service.RECORD, lock=True)
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    await care_writes.update_allergy(
        writer, row, _parse(AllergyUpdateIn, await request.body()), cipher, request.app.state.settings
    )
    return await service.reveal(row, AllergyOut, cipher)


@router.post("/immunisations", status_code=201)
async def immunisation(writer: Care, request: Request) -> ImmunisationOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await care_writes.add_immunisation(
        writer, _parse(ImmunisationIn, await request.body()), cipher, request.app.state.settings
    )
    return await service.reveal(row, ImmunisationOut, cipher)


@router.post("/health-incidents", status_code=201)
async def incident(writer: Care, request: Request) -> HealthIncidentOut:
    await _claim(writer, request)
    cipher = request.app.state.field_cipher
    row = await care_writes.report_incident(writer, _parse(IncidentIn, await request.body()), cipher)
    return await service.reveal(row, HealthIncidentOut, cipher)


@router.post("/health-files/uploads", status_code=201)
async def upload(writer: Care, request: Request) -> UploadOut:
    await _claim(writer, request)
    return await files.initiate(writer, _parse(HealthFileUploadIn, await request.body()), request)


@router.post("/health-files/{row_id}/complete")
async def complete(writer: Recorder, request: Request, row_id: str) -> HealthFileOut:
    row = await service.own_row(writer.auth, HealthFile, row_id, service.RECORD, lock=True)
    return await files.complete(writer, row, request)


@router.get("/health-files/{row_id}/file")
async def fetch(writer: LinkReader, request: Request, response: Response, row_id: str) -> FetchOut:
    row = await service.own_row(writer.auth, HealthFile, row_id, service.READ, service.RECORD)
    return await files.link(writer, row, request, response)
