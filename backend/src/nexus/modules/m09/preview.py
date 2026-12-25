"""Owner-scoped imports. Do not persist or log source rows."""

import hashlib
import re
from datetime import UTC, date, datetime

from sqlalchemy.exc import StatementError

from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m09.files import parse
from nexus.modules.m09.models import ColumnMapping, ImportJob, ImportRowIssue
from nexus.modules.m09.schemas import MappedColumn, PreviewIn, PreviewOut
from nexus.modules.m15.writes import conflict

FIELDS: dict[str, list[str]] = {
    "learner": ["learnerNumber", "legalName", "dateOfBirth", "admissionDate", "phone?", "email?", "classCode?"],
    "guardian": ["learnerNumber", "legalName", "phone", "email?"],
    "staff": ["staffEmail", "employeeNumber", "employmentType", "startDate"],
    "enrolment": ["classCode", "className", "programCode", "academicYear", "capacity?"],
    "fee_balance": ["invoiceNumber", "learnerNumber", "feeHeadCode", "amountMinor", "currency", "dueOn"],
    "mark": ["learnerNumber", "subjectCode", "score"],
}
RULES = {
    "phone": r"\+[1-9][0-9]{6,14}",
    "email": r"[^@\s]+@[^@\s]+\.[^@\s]+",
    "staffEmail": r"[^@\s]+@[^@\s]+\.[^@\s]+",
    "employeeNumber": r"[A-Z0-9][A-Z0-9-]{0,31}",
    "employmentType": r"permanent|fixed_term|part_time|visiting|contract",
    "capacity": r"[1-9][0-9]{0,3}",
    "currency": r"[A-Z]{3}",
    "amountMinor": r"[1-9][0-9]{0,14}",
    "invoiceNumber": r".{1,40}",
    "score": r"[0-9]{1,6}(?:\.[0-9]{1,3})?",
    "learnerNumber": r".{1,40}",
}


def problem(entity: str, values: dict[str, str], seen: set[tuple[str, ...]]) -> tuple[str, str] | None:
    for field in FIELDS[entity]:
        name = field.rstrip("?")
        value = values.get(name, "")
        if not value:
            if field.endswith("?"):
                continue
            return name, "required"
        if not re.fullmatch(RULES.get(name, r".{1,120}"), value) or not value.isprintable():
            return name, "invalid"
        if name == "capacity" and int(value) > 2000:
            return name, "invalid"
        if name in {"dateOfBirth", "admissionDate", "startDate", "dueOn"}:
            try:
                day = date.fromisoformat(value)
                if (
                    day.isoformat() != value
                    or day.year < 1900
                    or (name == "dateOfBirth" and day > datetime.now(UTC).date())
                ):
                    return name, "invalid"
            except ValueError:
                return name, "invalid"
    if entity == "learner" and values["admissionDate"] < values["dateOfBirth"]:
        return "admissionDate", "invalid"
    keys = {
        "guardian": ["learnerNumber", "legalName", "phone"],
        "mark": ["learnerNumber", "subjectCode"],
        "staff": ["employeeNumber"],
        "fee_balance": ["invoiceNumber"],
        "enrolment": ["classCode", "academicYear"],
    }.get(entity, ["learnerNumber"])
    key = tuple(values[k].lower() for k in keys)
    if key in seen:
        return keys[0], "duplicate"
    seen.add(key)
    return None


def mapped(entity: str, headers: list[str], targets: list[str | None]) -> list[MappedColumn]:
    names = [n for n in targets if n is not None]
    fields = FIELDS[entity]
    if (
        len(headers) != len(targets)
        or len(set(names)) != len(names)
        or any(n not in {f.rstrip("?") for f in fields} for n in names)
        or any(f not in names for f in fields if not f.endswith("?"))
    ):
        raise ApiError(400, "invalid_request", "Check required columns.")
    return [MappedColumn(source_header=h, target=n, transform="trim") for h, n in zip(headers, targets, strict=True)]


def cells(columns: list[MappedColumn], row: list[str]) -> dict[str, str]:
    return {c.target: v.strip() for c, v in zip(columns, row, strict=True) if c.target}


async def preview(auth: Authorized, profile: str, identity: str, data: PreviewIn) -> PreviewOut:
    db = auth.ctx.db
    job = await db.get(ImportJob, identity, with_for_update=True)
    if not job or job.created_by_staff_profile_id != profile:
        raise not_found()
    if job.status != "uploaded":
        raise conflict("status", "Job already checked")
    headers, rows = parse(data.content, job.source_format)
    if data.targets is None:
        return PreviewOut(headers=headers, total_rows=len(rows), error_rows=None)
    if data.headers != headers:
        raise conflict("headers", "File changed")
    columns = mapped(job.entity, headers, data.targets)
    db.add(
        ColumnMapping(job_id=job.id, tenant_id=job.tenant_id, columns=[c.model_dump(by_alias=True) for c in columns])
    )
    seen: set[tuple[str, ...]] = set()
    errors = 0
    for index, row in enumerate(rows, 2):
        issue = problem(job.entity, cells(columns, row), seen)
        if issue:
            field, code = issue
            errors += 1
            db.add(
                ImportRowIssue(
                    id=new_id("iss"),
                    tenant_id=job.tenant_id,
                    job_id=job.id,
                    row_number=index,
                    column=field,
                    severity="error",
                    code=code,
                    message_key="m09.check." + code,
                )
            )
    job.preview_digest = hashlib.sha256(data.content.encode()).hexdigest()
    job.status = "dry_run_ready"
    job.updated_at = datetime.now(UTC)
    job.total_rows, job.error_rows, job.valid_rows = len(rows), errors, len(rows) - errors
    try:
        await db.flush()
    except StatementError:
        raise ApiError(500, "internal", "Could not prepare the preview.") from None
    await audit(auth, "m09.importJob.checked", "importJob", job.id, ["columns", "totalRows", "errorRows", "validRows"])
    return PreviewOut(headers=headers, total_rows=len(rows), error_rows=errors)
