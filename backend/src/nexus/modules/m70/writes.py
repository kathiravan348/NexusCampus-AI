"""M70 alumni and event changes."""

import json
from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.core.schemas import Contract
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import WriteInput, _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m69.writes import fields, transition
from nexus.modules.m70 import service
from nexus.modules.m70.models import Alumnus, Event
from nexus.modules.m70.schemas import (
    AlumnusIn,
    AlumnusOut,
    AlumnusPatch,
    AlumnusStatusIn,
    ConsentIn,
    EventIn,
    EventOut,
    EventPatch,
    EventStatusIn,
)


def apply_patch(row: object, body: WriteInput) -> None:
    for name, value in body.model_dump(exclude_unset=True).items():
        setattr(row, name, value)


def updated_at(created_at: datetime) -> datetime:
    now = datetime.now(UTC)
    if now < created_at:
        raise invalid_field("updatedAt")
    return now


def merged[Input: WriteInput](schema: type[Input], old: Contract, body: WriteInput) -> Input:
    data = old.model_dump(mode="json", by_alias=True, include=set(schema.model_fields))
    data.update(body.model_dump(mode="json", by_alias=True, exclude_unset=True))
    return _parse(schema, json.dumps(data).encode())


async def created(writer: Writer, target: str, row_id: str, schema: type[Contract]) -> None:
    await writer.audit(target, row_id, *(to_camel(name) for name in schema.model_fields))


async def add_alumnus(writer: Writer, body: AlumnusIn) -> AlumnusOut:
    auth = writer.auth
    if body.person_id is not None:
        await service.row_of(auth, Person, body.person_id)
    if body.learner_id is not None:
        await service.row_of(auth, Learner, body.learner_id)
        if await auth.ctx.db.scalar(select(Alumnus.id).where(Alumnus.learner_id == body.learner_id)):
            raise conflict()
    now = datetime.now(UTC)
    row = Alumnus(
        id=f"alumnus-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        consent_to_contact=False,
        consent_at=None,
        status="active",
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await created(writer, "alumnus", row.id, AlumnusOut)
    return service.alumnus_out(row)


async def patch_alumnus(writer: Writer, row: Alumnus, body: AlumnusPatch) -> AlumnusOut:
    merged(AlumnusIn, AlumnusOut.model_validate(row, from_attributes=True), body)
    apply_patch(row, body)
    row.updated_at = updated_at(row.created_at)
    await writer.audit("alumnus", row.id, *fields(body))
    return service.alumnus_out(row)


async def consent(writer: Writer, row: Alumnus, body: ConsentIn) -> AlumnusOut:
    if body.consent_to_contact and row.status != "active":
        raise conflict()
    row.updated_at = updated_at(row.created_at)
    row.consent_to_contact = body.consent_to_contact
    row.consent_at = row.updated_at if body.consent_to_contact else None
    await writer.audit("alumnus", row.id, "consentToContact", "consentAt")
    return service.alumnus_out(row)


async def alumnus_status(writer: Writer, row: Alumnus, body: AlumnusStatusIn) -> AlumnusOut:
    if row.status == "deceased" or row.status == body.status:
        raise conflict()
    row.status = body.status
    row.consent_to_contact = False
    row.consent_at = None
    row.updated_at = updated_at(row.created_at)
    await writer.audit("alumnus", row.id, "status", "consentToContact", "consentAt")
    return service.alumnus_out(row)


async def add_event(writer: Writer, body: EventIn) -> EventOut:
    row = Event(
        id=f"alumni-event-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        status="draft",
        created_at=datetime.now(UTC),
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await created(writer, "alumniEvent", row.id, EventOut)
    return EventOut.model_validate(row, from_attributes=True)


async def patch_event(writer: Writer, row: Event, body: EventPatch) -> EventOut:
    merged(EventIn, EventOut.model_validate(row, from_attributes=True), body)
    apply_patch(row, body)
    await writer.audit("alumniEvent", row.id, *fields(body))
    return EventOut.model_validate(row, from_attributes=True)


async def event_status(writer: Writer, row: Event, body: EventStatusIn) -> EventOut:
    transition(
        row.status,
        body.status,
        {"draft": ("published", "cancelled"), "published": ("completed", "cancelled")},
        unchanged=False,
    )
    row.status = body.status
    await writer.audit("alumniEvent", row.id, "status")
    return EventOut.model_validate(row, from_attributes=True)
