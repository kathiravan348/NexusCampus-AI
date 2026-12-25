"""M62 scoped reads, sealing and metadata audit."""

import json
from typing import cast

from pydantic import ValidationError
from sqlalchemy import Table, func, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.models import Base
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m15.places import learners_at
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m61.service import audit as audit
from nexus.modules.m61.service import now as now
from nexus.modules.m61.service import tenant_date as tenant_date
from nexus.modules.m62.models import (
    BehaviourIncident,
    BehaviourIncidentLearner,
    BehaviourPoint,
    CounsellingSession,
    RiskSignal,
    RiskSignalSetting,
    SafeguardingCase,
    SafeguardingChronologyEntry,
)
from nexus.modules.m62.places import reaches
from nexus.modules.m62.schemas import SettingOut

READ = "m62.behaviour.read"
RECORD = "m62.behaviour.record"
COUNSELLING = "m62.counselling.manage"
SAFEGUARDING = "m62.safeguarding.manage"
AUDIT_READ = "m62.wellbeing.read"

SEALED = {
    ("behaviour_points", "note"): 300,
    ("behaviour_incidents", "place"): 100,
    ("behaviour_incidents", "narrative"): 2000,
    ("behaviour_incidents", "action_taken"): 500,
    ("counselling_sessions", "notes"): 4000,
    ("safeguarding_chronology_entries", "text"): 4000,
    ("risk_signals", "reasons"): 300,
}


async def own_row[
    Row: (
        BehaviourPoint,
        BehaviourIncident,
        CounsellingSession,
        SafeguardingCase,
        RiskSignal,
        SafeguardingChronologyEntry,
    )
](auth: Authorized, model: type[Row], row_id: str, right: str, *, lock: bool = False) -> Row:
    """The record at a place of `right`; elsewhere `404`."""
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(
        model.id == row_id, model.tenant_id == auth.ctx.tenant.tenant_id, reaches(auth, model, right)
    )
    if lock:
        stmt = stmt.with_for_update()
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def setting_lock(auth: Authorized) -> None:
    scope = f"m62:setting:{auth.ctx.tenant.tenant_id}"
    await auth.ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))


async def setting_row(auth: Authorized, *, lock: bool = False) -> RiskSignalSetting | None:
    stmt = select(RiskSignalSetting).where(RiskSignalSetting.tenant_id == auth.ctx.tenant.tenant_id)
    if lock:
        stmt = stmt.with_for_update()
    return await auth.ctx.db.scalar(stmt)


async def setting(auth: Authorized) -> SettingOut:
    row = await setting_row(auth)
    if row is None:
        return SettingOut(
            tenant_id=auth.ctx.tenant.tenant_id,
            enabled=False,
            pia_file_id=None,
            changed_by_staff_profile_id=None,
            changed_at=None,
        )
    return SettingOut.model_validate(row, from_attributes=True)


async def reveal[Out: Contract](
    auth: Authorized, row: Base, schema: type[Out], cipher: FieldCipher, *, right: str = READ
) -> Out:
    """`right` decides which learners of an incident are named."""
    values = {name: getattr(row, name) for name in schema.model_fields if name != "learner_ids"}
    table = cast(Table, row.__table__).name
    if isinstance(row, BehaviourIncident):
        values["learner_ids"] = list(
            await auth.ctx.db.scalars(
                select(BehaviourIncidentLearner.learner_id)
                .where(
                    BehaviourIncidentLearner.incident_id == row.id,
                    BehaviourIncidentLearner.learner_id.in_(learners_at(auth, right)),
                )
                .order_by(BehaviourIncidentLearner.position)
            )
        )
    try:
        for (owner, name), limit in SEALED.items():
            if owner != table or values[name] is None:
                continue
            plain = await cipher.decrypt(key_name(values["tenant_id"], "field_health"), f"{table}.{name}", values[name])
            if name == "reasons":
                reasons = json.loads(plain)
                if not isinstance(reasons, list) or not 1 <= len(reasons) <= 5:
                    raise ValueError("Invalid sealed reasons")
                texts = reasons
                values[name] = reasons
            else:
                texts = [plain]
                values[name] = plain
            for item in texts:
                if (
                    not isinstance(item, str)
                    or not item
                    or item.strip(JS_WHITESPACE) != item
                    or len(item.encode("utf-16-le")) > limit * 2
                ):
                    raise ValueError("Invalid sealed field")
        return schema.model_validate(values)
    except (FieldUnreadable, KeyDestroyed, ValueError, ValidationError):
        raise ApiError(500, "internal", "Could not read the wellbeing record.") from None


async def seal_values(data: Contract, tenant_id: str, table: str, cipher: FieldCipher) -> dict[str, object]:
    values: dict[str, object] = data.model_dump(exclude_unset=True)
    for owner, name in SEALED:
        if table == owner and isinstance(value := values.get(name), str):
            try:
                values[name] = await cipher.encrypt(key_name(tenant_id, "field_health"), f"{table}.{name}", value)
            except KeyDestroyed:
                raise conflict() from None
    return values
