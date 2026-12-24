"""Writes of programs, year levels and subjects (NEX-789). The caller owns the transaction."""

from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m15.models import Program, Subject, YearLevel
from nexus.modules.m15.schemas import (
    NewSubjectIn,
    ProgramIn,
    ProgramOut,
    StructureIn,
    StructureOut,
    SubjectIn,
    SubjectOut,
)
from nexus.modules.m15.service import MANAGE, invalid


def conflict(path: str, message: str) -> ApiError:
    return ApiError(409, "conflict", message, [ApiErrorDetail(path=path, message=message)])


async def _lock_institution(auth: Authorized, institution_id: str) -> None:
    """One structure write at a time per institution, so a code that was free is still free when it is saved."""
    if not await allowed_at(auth, MANAGE, institution_id, None):
        raise invalid("institutionId", "Institution does not belong to your place")
    found = await auth.ctx.db.execute(
        text("SELECT 1 FROM institutions WHERE id = :id FOR UPDATE"), {"id": institution_id}
    )
    if found.scalar_one_or_none() is None:
        raise invalid("institutionId", "Institution does not belong to this tenant")


async def _free_codes(
    db: AsyncSession,
    model: type[Program] | type[Subject],
    institution_id: str,
    codes: Sequence[tuple[str, str]],
    own_id: str = "",
) -> None:
    """`codes` holds the field path and the wanted code of each row."""
    rows = await db.scalars(select(model.code).where(model.institution_id == institution_id, model.id != own_id))
    taken = {code.lower() for code in rows}
    for path, code in codes:
        if code.lower() in taken:
            raise conflict(path, "This code already exists in the institution")


async def audit(auth: Authorized, action: str, target_type: str, target_id: str, fields: Sequence[str]) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=action,
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type=target_type,
            target_id=target_id,
            changes=changes(*fields),
        ),
    )


async def _save_levels(auth: Authorized, program_id: str, data: ProgramIn) -> None:
    db, levels = auth.ctx.db, data.levels
    rows = await db.scalars(select(YearLevel).where(YearLevel.program_id == program_id).with_for_update())
    known = {row.id: row for row in rows}
    kept: set[str] = set()
    for index, level in enumerate(levels):
        if level.id is not None and (level.id not in known or level.id in kept):
            raise invalid(f"levels.{index}.id", "Year level does not belong to this program")
        if level.id is not None:
            kept.add(level.id)
    if known.keys() - kept - set(data.removed_level_ids):
        raise conflict("removedLevelIds", "The program has a year level that this list does not have")
    try:
        async with db.begin_nested():
            for row_id in known.keys() - kept:
                await db.delete(known[row_id])
            await db.flush()
    except IntegrityError:
        raise conflict("levels", "A year level that is in use cannot be removed") from None
    # Codes and places are unique in a program: free them all first, so two levels can swap.
    for index, row_id in enumerate(sorted(kept)):
        known[row_id].order, known[row_id].code = 1000 + index, f"moving.{index}"
    await db.flush()
    for index, level in enumerate(levels, start=1):
        if level.id is not None:
            row = known[level.id]
            row.code, row.name, row.order = level.code, level.name, index
        else:
            db.add(
                YearLevel(
                    id=new_id("yrl"),
                    tenant_id=auth.ctx.tenant.tenant_id,
                    program_id=program_id,
                    code=level.code,
                    name=level.name,
                    order=index,
                )
            )
    await db.flush()


async def save_program(auth: Authorized, data: ProgramIn, program_id: str | None = None) -> ProgramOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    row = None
    if program_id is not None:
        row = await db.scalar(select(Program).where(Program.id == program_id))
        if row is None or not await allowed_at(auth, MANAGE, row.institution_id, None):
            raise ApiError(404, "not_found", "Not found.")
        if row.institution_id != data.institution_id:
            raise invalid("institutionId", "A program stays in its institution")
    await _lock_institution(auth, data.institution_id)
    await _free_codes(db, Program, data.institution_id, [("code", data.code)], program_id or "")
    fields = data.model_dump(exclude={"levels", "removed_level_ids", "institution_id"})
    if row is None:
        row = Program(
            id=new_id("prg"),
            tenant_id=auth.ctx.tenant.tenant_id,
            institution_id=data.institution_id,
            created_at=now,
            updated_at=now,
            **fields,
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
        row.updated_at = max(now, row.created_at)
    await db.flush()
    await _save_levels(auth, row.id, data)
    action = "m15.program.created" if program_id is None else "m15.program.updated"
    hidden = {"institution_id", "removed_level_ids"}
    await audit(auth, action, "program", row.id, list(data.model_dump(by_alias=True, exclude=hidden)))
    return ProgramOut.model_validate(row, from_attributes=True)


def _credits(data: NewSubjectIn) -> Decimal | None:
    return None if data.credits is None else Decimal(str(data.credits))


async def save_subject(auth: Authorized, data: SubjectIn, subject_id: str | None = None) -> SubjectOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    row = None
    if subject_id is not None:
        row = await db.scalar(select(Subject).where(Subject.id == subject_id))
        if row is None or not await allowed_at(auth, MANAGE, row.institution_id, None):
            raise ApiError(404, "not_found", "Not found.")
        if row.institution_id != data.institution_id:
            raise invalid("institutionId", "A subject stays in its institution")
    await _lock_institution(auth, data.institution_id)
    await _free_codes(db, Subject, data.institution_id, [("code", data.code)], subject_id or "")
    fields = {**data.model_dump(exclude={"institution_id"}), "credits": _credits(data)}
    if row is None:
        row = Subject(
            id=new_id("sub"),
            tenant_id=auth.ctx.tenant.tenant_id,
            institution_id=data.institution_id,
            created_at=now,
            updated_at=now,
            **fields,
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
        row.updated_at = max(now, row.created_at)
    await db.flush()
    action = "m15.subject.created" if subject_id is None else "m15.subject.updated"
    await audit(auth, action, "subject", row.id, list(data.model_dump(by_alias=True, exclude={"institution_id"})))
    return SubjectOut.model_validate(row, from_attributes=True)


async def add_structure(auth: Authorized, data: StructureIn) -> StructureOut:
    """All programs and subjects, or none of them."""
    db, now, tenant = auth.ctx.db, datetime.now(UTC), auth.ctx.tenant.tenant_id
    await _lock_institution(auth, data.institution_id)
    wanted = [(f"programs.{i}.code", program.code) for i, program in enumerate(data.programs)]
    await _free_codes(db, Program, data.institution_id, wanted)
    wanted = [(f"subjects.{i}.code", subject.code) for i, subject in enumerate(data.subjects)]
    await _free_codes(db, Subject, data.institution_id, wanted)
    base = {"tenant_id": tenant, "institution_id": data.institution_id, "active": True}
    stamps = {"created_at": now, "updated_at": now}
    programs = [
        Program(id=new_id("prg"), **base, **stamps, **program.model_dump(exclude={"levels"}))
        for program in data.programs
    ]
    subjects = [
        Subject(id=new_id("sub"), **base, **stamps, **{**subject.model_dump(), "credits": _credits(subject)})
        for subject in data.subjects
    ]
    db.add_all([*programs, *subjects])
    await db.flush()
    db.add_all(
        YearLevel(id=new_id("yrl"), tenant_id=tenant, program_id=row.id, order=order, **level.model_dump())
        for row, program in zip(programs, data.programs, strict=True)
        for order, level in enumerate(program.levels, start=1)
    )
    await db.flush()
    await audit(auth, "m15.structure.created", "institution", data.institution_id, ["programs", "subjects"])
    return StructureOut(
        programs=[ProgramOut.model_validate(row, from_attributes=True) for row in programs],
        subjects=[SubjectOut.model_validate(row, from_attributes=True) for row in subjects],
    )
