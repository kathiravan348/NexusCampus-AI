"""M69 tenant reads and protected fields."""

from sqlalchemy import select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import Subject
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m54.service import values
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m67.service import reveal_reasons
from nexus.modules.m67.service import staff_actor as staff_actor
from nexus.modules.m69.models import Agreement, Checklist, Enrolment, InternationalFile, Profile, Transfer, Visa
from nexus.modules.m69.schemas import ChecklistOut, TransferOut, VisaOut

READ = "m69.international.read"
MANAGE = "m69.international.manage"
DECIDE = "m69.transfer.decide"


async def row_of[Row: (Agreement, Checklist, Enrolment, InternationalFile, Profile, Transfer, Visa, Learner, Subject)](
    auth: Authorized, model: type[Row], row_id: str
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    row = await auth.ctx.db.scalar(select(model).where(model.id == row_id))
    if row is None:
        raise not_found()
    return row


async def reveal(cipher: FieldCipher, tenant: str, field: str, sealed: str | None) -> str | None:
    if sealed is None:
        return None
    try:
        value = await cipher.decrypt(key_name(tenant, "field_health"), field, sealed)
        if not value or value.strip(JS_WHITESPACE) != value or len(value.encode("utf-16-le")) > 600:
            raise ValueError("Invalid sealed field")
        return value
    except (KeyDestroyed, FieldUnreadable, ValueError):
        raise ApiError(500, "internal", "Could not read the international record.") from None


async def seal(cipher: FieldCipher, tenant: str, field: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.encrypt(key_name(tenant, "field_health"), field, value)
    except KeyDestroyed:
        raise conflict() from None


async def visa_out(row: Visa, cipher: FieldCipher) -> VisaOut:
    return VisaOut.model_validate(
        {
            **values(row, VisaOut, "conditions"),
            "conditions": await reveal(cipher, row.tenant_id, "visa_records.conditions", row.conditions),
        }
    )


async def transfer_out(row: Transfer, cipher: FieldCipher) -> TransferOut:
    return TransferOut.model_validate(
        {
            **values(row, TransferOut, "reason"),
            "reason": await reveal(cipher, row.tenant_id, "credit_transfers.reason", row.reason),
        }
    )


async def checklist_out(row: Checklist, cipher: FieldCipher) -> ChecklistOut:
    return ChecklistOut.model_validate(
        {
            **values(row, ChecklistOut, "reasons", "ai_generated"),
            "ai_generated": True,
            "reasons": await reveal_reasons(cipher, row.tenant_id, "mobility_checklists.reasons", row.reasons),
        }
    )
