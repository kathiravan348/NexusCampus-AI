"""Health read scope, encryption and audit."""

from datetime import UTC, date, datetime
from typing import cast
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import Table, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.models import Base
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m61.models import Allergy, ClinicVisit, HealthFile, HealthIncident, MedicationOrder
from nexus.modules.m61.places import reaches

READ = "m61.health.read"
RECORD = "m61.health.record"
ADMINISTER = "m61.medication.administer"

SEALED = {
    ("clinic_visits", "complaint"): 300,
    ("clinic_visits", "assessment"): 2000,
    ("medication_orders", "name"): 120,
    ("medication_orders", "dose"): 60,
    ("medication_orders", "instructions"): 500,
    ("medication_orders", "stored_at"): 60,
    ("medication_administrations", "note"): 300,
    ("immunisations", "vaccine"): 80,
    ("allergies", "allergen"): 80,
    ("allergies", "reaction"): 300,
    ("health_incidents", "place"): 100,
    ("health_incidents", "description"): 2000,
}


def now() -> datetime:
    return datetime.now(UTC)


async def tenant_date(auth: Authorized, instant: datetime) -> date:
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise forbidden()
    return instant.astimezone(ZoneInfo(zone)).date()


async def own_row[Row: (ClinicVisit, Allergy, HealthFile, HealthIncident, MedicationOrder)](
    auth: Authorized, model: type[Row], row_id: str, *rights: str, lock: bool = False
) -> Row:
    """The record at a place of one of `rights`; elsewhere `404`."""
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(
        model.id == row_id, model.tenant_id == auth.ctx.tenant.tenant_id, reaches(auth, model, *rights)
    )
    if lock:
        stmt = stmt.with_for_update()
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def audit(auth: Authorized, action: str, target: str, row_id: str | None, *fields: str) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=action,
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type=target,
            target_id=row_id,
            changes=changes(*fields),
        ),
    )


async def reveal[Out: Contract](row: Base, schema: type[Out], cipher: FieldCipher) -> Out:
    values = {name: getattr(row, name) for name in schema.model_fields}
    table = cast(Table, row.__table__).name
    try:
        for (owner, name), limit in SEALED.items():
            if owner == table and values[name] is not None:
                plain = await cipher.decrypt(
                    key_name(values["tenant_id"], "field_health"), f"{table}.{name}", values[name]
                )
                if not plain or plain.strip(JS_WHITESPACE) != plain or len(plain.encode("utf-16-le")) > limit * 2:
                    raise ValueError("Invalid sealed field")
                values[name] = plain
        return schema.model_validate(values)
    except (FieldUnreadable, KeyDestroyed, ValueError, ValidationError):
        raise ApiError(500, "internal", "Could not read the health record.") from None


async def seal_values(data: Contract, tenant_id: str, table: str, cipher: FieldCipher) -> dict[str, object]:
    values: dict[str, object] = data.model_dump()
    for owner, name in SEALED:
        if table == owner and isinstance(value := values.get(name), str):
            try:
                values[name] = await cipher.encrypt(key_name(tenant_id, "field_health"), f"{table}.{name}", value)
            except KeyDestroyed:
                raise conflict() from None
    return values
