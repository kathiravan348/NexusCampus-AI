"""Human-only M14 writes. Return only the saved record ID."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Response

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized, require
from nexus.modules.m14 import paper, schemas, writes
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m14 families"])
Manager = Annotated[Authorized, Depends(require(writes.MANAGE, "M14", people_only=True), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Raw = Annotated[Any, Body()]


@router.post("/family-print")
async def prepare(auth: Manager, body: Raw, response: Response) -> schemas.PaperOut:
    response.headers["Cache-Control"] = "private, no-store"
    return await paper.prepare(auth, parse_body(schemas.PaperIn, body))


@router.post("/households", status_code=201)
async def add_household(auth: Manager, body: Raw) -> dict[str, str]:
    data = parse_body(schemas.HouseholdIn, body)
    return {"id": await writes.household(auth, data)}


@router.put("/households/{identity}")
async def update_household(auth: Manager, body: Raw, identity: str) -> dict[str, str]:
    data = parse_body(schemas.HouseholdIn, body)
    return {"id": await writes.household(auth, data, identity)}


@router.post("/guardian-relationships", status_code=201)
async def add_guardian(auth: Manager, body: Raw, cipher: Cipher) -> dict[str, str]:
    data = parse_body(schemas.GuardianIn, body)
    return {"id": await writes.guardian(auth, data, cipher)}


@router.put("/guardian-relationships/{identity}")
async def update_guardian(auth: Manager, body: Raw, identity: str, cipher: Cipher) -> dict[str, str]:
    data = parse_body(schemas.GuardianEdit, body)
    return {"id": await writes.guardian(auth, data, cipher, identity)}


@router.post("/guardian-relationships/{identity}/lift-restriction")
async def add_lift(auth: Manager, body: Raw, identity: str, cipher: Cipher) -> dict[str, str]:
    data = parse_body(schemas.LiftIn, body)
    return {"id": await writes.lift(auth, identity, data, cipher)}


@router.post("/authorised-pickups", status_code=201)
async def add_pickup(auth: Manager, body: Raw) -> dict[str, str]:
    data = parse_body(schemas.PickupIn, body)
    return {"id": await writes.pickup(auth, data)}


@router.put("/authorised-pickups/{identity}")
async def update_end_pickup(auth: Manager, body: Raw, identity: str) -> dict[str, str]:
    data = parse_body(schemas.PickupEnd, body)
    return {"id": await writes.end_pickup(auth, identity, data)}
