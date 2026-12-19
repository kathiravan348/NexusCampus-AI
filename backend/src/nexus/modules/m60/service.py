"""M60 visitors & gate reads: permissions, filter validation and post-scope decryption (NEX-607)."""

from __future__ import annotations

import re
from datetime import date, datetime

from sqlalchemy import select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import _today, not_found
from nexus.modules.m60.models import GateLogEntry, GateRestriction, VisitorPass
from nexus.modules.m60.schemas import GateLogEntryOut, GateRestrictionOut, VisitorPassOut

VISITOR_READ = "m60.visitor.read"
VISITOR_MANAGE = "m60.visitor.manage"
GATE_RECORD = "m60.gate.record"
PICKUP_VERIFY = "m60.pickup.verify"

JS_WHITESPACE = (
    "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007"
    "\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)

_UTC_DT = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$",
    re.ASCII,
)
_PASS_STATUSES = frozenset({"pre_registered", "checked_in", "checked_out", "cancelled", "denied"})
_SUBJECT_KINDS = frozenset({"visitor", "staff", "learner", "vehicle"})


def invalid_query(path: str, message: str) -> ApiError:
    return ApiError(422, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message=message)])


def parse_enum(value: str | None, key: str, allowed: frozenset[str]) -> str | None:
    if value is None:
        return None
    if value not in allowed:
        raise invalid_query(key, "Unknown value")
    return value


def parse_status(value: str | None) -> str | None:
    return parse_enum(value, "status", _PASS_STATUSES)


def parse_subject_kind(value: str | None) -> str | None:
    return parse_enum(value, "subjectKind", _SUBJECT_KINDS)


def parse_window(from_raw: str | None, to_raw: str | None) -> tuple[datetime | None, datetime | None]:
    def read(key: str, raw: str | None) -> datetime | None:
        if raw is None:
            return None
        if not _UTC_DT.fullmatch(raw):
            raise invalid_query(key, "Must be a UTC date-time, e.g. 2026-12-01T00:00:00Z")
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            raise invalid_query(key, "Must be a UTC date-time, e.g. 2026-12-01T00:00:00Z") from None

    start = read("from", from_raw)
    end = read("to", to_raw)
    if start is not None and end is not None and start > end:
        raise invalid_query("to", "must not be before from")
    return start, end


def parse_active(value: str | None) -> bool:
    if value is None or value == "false":
        return False
    if value == "true":
        return True
    raise invalid_query("active", "Must be true or false")


async def require_campus(auth: Authorized, campus_id: str | None) -> str | None:
    if campus_id is None:
        return None
    if "\x00" in campus_id:
        raise not_found()
    found = await auth.ctx.db.scalar(
        select(Campus.id).where(Campus.tenant_id == auth.ctx.tenant.tenant_id, Campus.id == campus_id)
    )
    if found is None:
        raise not_found()
    return found


async def require_gate(auth: Authorized, gate_id: str | None) -> str | None:
    if gate_id is None:
        return None
    if "\x00" in gate_id:
        raise not_found()
    found = await auth.ctx.db.scalar(
        select(GateLogEntry.gate_id)
        .where(GateLogEntry.tenant_id == auth.ctx.tenant.tenant_id, GateLogEntry.gate_id == gate_id)
        .limit(1)
    )
    if found is None:
        raise not_found()
    return found


async def require_learner(auth: Authorized, learner_id: str | None) -> str | None:
    if learner_id is None:
        return None
    if "\x00" in learner_id:
        raise not_found()
    found = await auth.ctx.db.scalar(
        select(Learner.id).where(Learner.tenant_id == auth.ctx.tenant.tenant_id, Learner.id == learner_id)
    )
    if found is None:
        raise not_found()
    return found


async def _reveal_optional(cipher: FieldCipher, tenant_id: str, field: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        plain = await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
    except (FieldUnreadable, KeyDestroyed, ValueError):
        return None
    cleaned = plain.strip(JS_WHITESPACE)
    return cleaned if cleaned and len(cleaned.encode("utf-16-le")) <= 600 else None


async def _reveal_required(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str:
    try:
        plain = await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
    except (FieldUnreadable, KeyDestroyed, ValueError):
        raise ApiError(500, "internal", "Could not read the restriction record.") from None
    cleaned = plain.strip(JS_WHITESPACE)
    if not cleaned or len(cleaned.encode("utf-16-le")) > 1000:
        raise ApiError(500, "internal", "Could not read the restriction record.")
    return cleaned


async def pass_out(row: VisitorPass, cipher: FieldCipher) -> VisitorPassOut:
    values = {name: getattr(row, name) for name in VisitorPassOut.model_fields if name != "denied_reason"}
    reason = await _reveal_optional(cipher, row.tenant_id, "visitor_passes.denied_reason", row.denied_reason)
    return VisitorPassOut.model_validate({**values, "denied_reason": reason})


def gate_entry_out(row: GateLogEntry) -> GateLogEntryOut:
    return GateLogEntryOut.model_validate(row, from_attributes=True)


async def restriction_out(row: GateRestriction, cipher: FieldCipher) -> GateRestrictionOut:
    values = {name: getattr(row, name) for name in GateRestrictionOut.model_fields if name != "note"}
    note = await _reveal_required(cipher, row.tenant_id, "gate_restrictions.note", row.note)
    return GateRestrictionOut.model_validate({**values, "note": note})


async def tenant_today(auth: Authorized) -> date:
    return await _today(auth)
