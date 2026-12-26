"""M60 visitor photo and badge routes (D126, D280)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Request, Response
from pydantic import Field

from nexus.core.uploads import Expected
from nexus.modules.m60 import photos, places, service
from nexus.modules.m60.models import VisitorPass
from nexus.modules.m60.router import VisitorRead
from nexus.modules.m60.schemas import VisitorBadgeOut, VisitorPassOut
from nexus.modules.m60.write_router import Cipher, Manager, WriteInput, _claim, _parse
from nexus.modules.m61.schemas import FetchOut, UploadOut

router = APIRouter(prefix="/api/v1", tags=["m60"])


class VisitorPhotoUploadIn(WriteInput):
    content_type: Literal["image/jpeg", "image/png"]
    size_bytes: Annotated[int, Field(ge=1, le=5 * 1024 * 1024)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


@router.post("/visitor-passes/{pass_id}/photos/uploads", status_code=201)
async def start_photo(writer: Manager, request: Request, pass_id: str) -> UploadOut:
    visitor = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    data = _parse(VisitorPhotoUploadIn, await request.body())
    return await photos.initiate(writer, visitor, Expected(**data.model_dump()), request)


@router.post("/visitor-passes/{pass_id}/photos/{file_id}/complete")
async def complete_photo(
    writer: Manager, request: Request, cipher: Cipher, pass_id: str, file_id: str
) -> VisitorPassOut:
    visitor = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    await photos.complete(writer, visitor, file_id, request)
    return await service.pass_out(visitor, cipher)


@router.post("/visitor-passes/{pass_id}/photo/remove")
async def remove_photo(writer: Manager, request: Request, cipher: Cipher, pass_id: str) -> VisitorPassOut:
    visitor = await writer.lock(VisitorPass, pass_id)
    await _claim(writer, request)
    await photos.remove(writer, visitor, request)
    return await service.pass_out(visitor, cipher)


@router.get("/visitor-passes/{pass_id}/photo")
async def open_photo(auth: VisitorRead, request: Request, response: Response, pass_id: str) -> FetchOut:
    visitor = await places.visitor_pass(auth, pass_id, service.VISITOR_READ)
    response.headers["Cache-Control"] = "no-store"
    return await photos.link(auth, visitor, request)


@router.get("/visitor-passes/{pass_id}/badge")
async def open_badge(auth: VisitorRead, response: Response, pass_id: str) -> VisitorBadgeOut:
    visitor = await places.visitor_pass(auth, pass_id, service.VISITOR_READ)
    response.headers["Cache-Control"] = "no-store"
    return await photos.badge(auth, visitor)
