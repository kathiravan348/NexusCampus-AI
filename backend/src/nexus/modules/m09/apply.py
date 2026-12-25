"""Preflight in a rolled-back savepoint. Commit only the exact reviewed set."""

import hashlib
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy.exc import MultipleResultsFound, NoResultFound, StatementError

from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m09.files import parse
from nexus.modules.m09.models import ColumnMapping, ImportJob, ImportRowIssue
from nexus.modules.m09.preview import cells, problem
from nexus.modules.m09.records import RIGHTS, save_row
from nexus.modules.m09.schemas import ApplyIn, ApplyOut, ImportRowIssueOut, MappedColumn
from nexus.modules.m15.writes import conflict


async def attempt(
    auth: Authorized, profile: RoleProfile, job: ImportJob, values: dict[str, str], cipher: FieldCipher, index: int
) -> str | None:
    try:
        async with auth.ctx.db.begin_nested():
            await save_row(auth, profile, job.entity, values, cipher, f"{job.id}-{index}")
    except (MultipleResultsFound, NoResultFound):
        return "reference"
    except ValidationError:
        return "invalid"
    except ApiError as exc:
        if exc.status not in (400, 404, 409, 422):
            raise
        return "duplicate" if exc.status == 409 else "reference"
    return None


async def apply_job(auth: Authorized, owner: str, identity: str, data: ApplyIn, cipher: FieldCipher) -> ApplyOut:
    db = auth.ctx.db
    job = await db.get(ImportJob, identity, with_for_update=True)
    if not job or job.created_by_staff_profile_id != owner:
        raise not_found()
    right = RIGHTS.get(job.entity)
    if (
        not right
        or job.status != "dry_run_ready"
        or job.preview_digest != hashlib.sha256(data.content.encode()).hexdigest()
    ):
        raise conflict("status", "Check the original file and job")
    profile = await db.get_one(RoleProfile, owner)
    institution = await db.get_one(Institution, profile.institution_id)
    today = datetime.now(ZoneInfo(institution.time_zone)).date()
    if (
        profile.effective_from > today
        or (profile.effective_to and profile.effective_to < today)
        or not auth.grants.has(right)
        or not await allowed_at(auth, "m09.import.manage", institution.id, profile.campus_id)
    ):
        raise ApiError(403, "forbidden", "Import not allowed")
    await ensure_module_enabled(db, job.tenant_id, right[:3].upper())
    mapping = await db.get_one(ColumnMapping, identity)
    columns = [MappedColumn.model_validate(c) for c in mapping.columns]
    _, rows = parse(data.content, job.source_format)
    result = ApplyOut(accepted=[], issues=[], rejected=[])
    seen: set[tuple[str, ...]] = set()
    try:
        async with db.begin_nested() as batch:
            for index, row in enumerate(rows, 2):
                values = cells(columns, row)
                issue = problem(job.entity, values, seen)
                if issue:
                    field, code = issue
                else:
                    reason = await attempt(auth, profile, job, values, cipher, index)
                    if not reason:
                        result.accepted.append(index)
                        continue
                    field, code = next(iter(values)), reason
                item = ImportRowIssueOut(
                    row_number=index,
                    column=field if issue else None,
                    severity="error",
                    code=code,
                    message_key="m09.check." + code,
                )
                result.issues.append(item)
                if data.accept is None:
                    result.rejected.append(values)
                elif not issue:
                    db.add(
                        ImportRowIssue(id=new_id("iss"), tenant_id=job.tenant_id, job_id=job.id, **item.model_dump())
                    )
            if data.accept is None:
                await batch.rollback()
            elif data.accept != result.accepted:
                raise conflict("accept", "Check the rows again")
            else:
                job.status = "completed"
                job.valid_rows = len(result.accepted)
                job.error_rows = len(result.issues)
                job.updated_at = job.rollback_until = datetime.now(UTC)
        action = "applied" if data.accept else "verified"
        await audit(auth, "m09.importJob." + action, "importJob", identity, ["validRows", "errorRows"])
    except StatementError:
        raise ApiError(500, "internal", "Import unavailable") from None
    return result
