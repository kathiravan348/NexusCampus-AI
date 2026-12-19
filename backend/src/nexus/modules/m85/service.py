"""Emergency read scope and sealed log conversion."""

from sqlalchemy import select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.service import not_found
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m85.models import CrisisLogEntry, EmergencyAiDraft, EmergencyEvent
from nexus.modules.m85.schemas import CrisisLogEntryOut

READ = "m85.emergency.read"
MANAGE = "m85.emergency.manage"
SEND = "m85.broadcast.send"
MUSTER = "m85.muster.record"
AUDIENCES = {"staff": "staff", "guardian": "guardians", "learner": "learners"}


async def own_row[Row: (EmergencyEvent, EmergencyAiDraft)](
    auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    statement = select(model).where(model.id == row_id)
    if lock:
        statement = statement.with_for_update()
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def crisis_out(row: CrisisLogEntry, cipher: FieldCipher) -> CrisisLogEntryOut:
    try:
        plain = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), "crisis_log_entries.text", row.text)
    except (FieldUnreadable, KeyDestroyed, ValueError):
        raise ApiError(500, "internal", "Could not read the crisis record.") from None
    plain = plain.strip(JS_WHITESPACE)
    if not plain or len(plain.encode("utf-16-le")) > 2000:
        raise ApiError(500, "internal", "Could not read the crisis record.")
    values = {name: getattr(row, name) for name in CrisisLogEntryOut.model_fields if name != "text"}
    return CrisisLogEntryOut.model_validate({**values, "text": plain})
