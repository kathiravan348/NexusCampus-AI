"""Scope aid applications before opening any sealed field.

Sealed under `tenant_data` (D185, D190): the application statement and decision note, means-test income, AI match
reasons, award end reasons, renewal-check notes and disbursement reversal reasons. A value that cannot be unsealed
reads as `null` (D177).
"""

import json
import re

from sqlalchemy import Select, or_, select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import GuardianLink
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m87.models import (
    AidApplication,
    AidAward,
    AidDisbursement,
    AidEligibilityMatch,
    AidMeansTest,
    AidProgramme,
    AidRenewalCheck,
    AidSponsor,
)
from nexus.modules.m87.schemas import (
    AidApplicationOut,
    AidAwardOut,
    AidDisbursementOut,
    AidEligibilityMatchOut,
    AidMeansTestOut,
    AidRenewalCheckOut,
)

READ = "m87.aid.read"
APPLY = "m87.application.submit"
MANAGE = "m87.aid.manage"
JS_WHITESPACE = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007"
    "\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)
_INCOME = re.compile(r"[0-9]{1,16}")
_MAX_MINOR_UNITS = 9007199254740991


def own_learners(auth: Authorized) -> Select[str]:
    tenant_id = auth.ctx.tenant.tenant_id
    person_id = auth.ctx.person_id
    linked_people = select(GuardianLink.learner_person_id).where(
        GuardianLink.tenant_id == tenant_id, GuardianLink.guardian_person_id == person_id
    )
    return select(Learner.id).where(
        Learner.tenant_id == tenant_id,
        or_(Learner.person_id == person_id, Learner.person_id.in_(linked_people)),
    )


def visible_applications(auth: Authorized) -> Select[AidApplication]:
    statement = select(AidApplication).where(AidApplication.tenant_id == auth.ctx.tenant.tenant_id)
    if not auth.grants.has(MANAGE):
        statement = statement.where(AidApplication.learner_id.in_(own_learners(auth)))
    return statement


async def visible_application(auth: Authorized, application_id: str) -> AidApplication:
    row = await auth.ctx.db.scalar(visible_applications(auth).where(AidApplication.id == application_id))
    if row is None:
        raise not_found()
    return row


async def _reveal(cipher: FieldCipher, tenant_id: str, field: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
    except (FieldUnreadable, KeyDestroyed, ValueError):
        return None


async def _note(cipher: FieldCipher, tenant_id: str, field: str, value: str | None, limit: int) -> str | None:
    """A sealed note as the contract allows it (1..`limit` UTF-16 units, trimmed), else `null`."""
    plain = await _reveal(cipher, tenant_id, field, value)
    note = plain.strip(JS_WHITESPACE) if plain is not None else None
    return note if note and len(note.encode("utf-16-le")) <= 2 * limit else None


async def application_out(row: AidApplication, cipher: FieldCipher) -> AidApplicationOut:
    skip = ("statement", "decision_note")
    values = {name: getattr(row, name) for name in AidApplicationOut.model_fields if name not in skip}
    plain = await _reveal(cipher, row.tenant_id, "aid_applications.statement", row.statement)
    statement = plain.strip(JS_WHITESPACE) if plain is not None else None
    if statement is not None and len(statement.encode("utf-16-le")) > 8000:
        statement = None
    note = await _note(cipher, row.tenant_id, "aid_applications.decision_note", row.decision_note, 500)
    return AidApplicationOut.model_validate({**values, "statement": statement, "decision_note": note})


async def award_out(row: AidAward, cipher: FieldCipher) -> AidAwardOut:
    values = {name: getattr(row, name) for name in AidAwardOut.model_fields if name != "end_reason"}
    reason = await _note(cipher, row.tenant_id, "aid_awards.end_reason", row.end_reason, 300)
    return AidAwardOut.model_validate({**values, "end_reason": reason})


async def renewal_check_out(row: AidRenewalCheck, cipher: FieldCipher) -> AidRenewalCheckOut:
    values = {name: getattr(row, name) for name in AidRenewalCheckOut.model_fields if name != "note"}
    note = await _note(cipher, row.tenant_id, "aid_renewal_checks.note", row.note, 500)
    return AidRenewalCheckOut.model_validate({**values, "note": note})


async def disbursement_out(row: AidDisbursement, cipher: FieldCipher) -> AidDisbursementOut:
    values = {name: getattr(row, name) for name in AidDisbursementOut.model_fields if name != "reversal_reason"}
    reason = await _note(cipher, row.tenant_id, "aid_disbursements.reversal_reason", row.reversal_reason, 300)
    return AidDisbursementOut.model_validate({**values, "reversal_reason": reason})


async def means_test_out(row: AidMeansTest, cipher: FieldCipher) -> AidMeansTestOut:
    values = {name: getattr(row, name) for name in AidMeansTestOut.model_fields if name != "annual_household_income"}
    plain = await _reveal(cipher, row.tenant_id, "aid_means_tests.annual_household_income", row.annual_household_income)
    income = int(plain) if plain is not None and _INCOME.fullmatch(plain) else None
    if income is not None and income > _MAX_MINOR_UNITS:
        income = None
    return AidMeansTestOut.model_validate({**values, "annual_household_income": income})


async def require_exists(
    auth: Authorized, model: type[AidSponsor] | type[AidProgramme] | type[AidAward], row_id: str
) -> None:
    found = await auth.ctx.db.scalar(
        select(model.id).where(model.tenant_id == auth.ctx.tenant.tenant_id, model.id == row_id)
    )
    if found is None:
        raise not_found()


def _parse_reasons(plain: str | None) -> list[str] | None:
    if plain is None:
        return None
    try:
        raw: object = json.loads(plain)
    except ValueError:
        return None
    if not isinstance(raw, list) or not (1 <= len(raw) <= 5):
        return None
    cleaned: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            return None
        trimmed = item.strip(JS_WHITESPACE)
        if not trimmed or len(trimmed.encode("utf-16-le")) > 600:
            return None
        cleaned.append(trimmed)
    return cleaned


async def eligibility_match_out(row: AidEligibilityMatch, cipher: FieldCipher) -> AidEligibilityMatchOut:
    values = {name: getattr(row, name) for name in AidEligibilityMatchOut.model_fields if name != "reasons"}
    plain = await _reveal(cipher, row.tenant_id, "aid_eligibility_matches.reasons", row.reasons)
    return AidEligibilityMatchOut.model_validate({**values, "reasons": _parse_reasons(plain)})
