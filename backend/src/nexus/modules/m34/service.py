"""M34 proctoring reads and staff decisions as `m34.ts` (NEX-285).

Flags are signals for a person to review (A-4): a decision records who decided and when, and never changes the attempt
or its score. Reads are tenant-wide, as the mock. Note text is personal data: never echoed in errors or audit (V-7).
"""

from datetime import UTC, datetime

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import func, or_, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.school_day import day_at
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m30.service import not_found, page_of
from nexus.modules.m33.models import OnlineTest
from nexus.modules.m34.models import ProctoringFlag, ProctoringSession, ProctoringSettings, RecordingSegment
from nexus.modules.m34.schemas import (
    FlagReviewIn,
    IdentityDecisionIn,
    ProctoringFlagOut,
    ProctoringSessionOut,
    ProctoringSettingsOut,
    RecordingSegmentOut,
)

MANAGE = "m34.proctoring.manage"
REVIEW = "m34.flag.review"
FLAG_REASON = "proctoring_flags.reason"
FLAG_NOTE = "proctoring_flags.review_note"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "This record has already been decided.")


def require_review(auth: Authorized) -> None:
    """The mock's `REVIEW` routes: `m34.flag.review` **or** `m34.proctoring.manage`."""
    if not (auth.grants.has(REVIEW) or auth.grants.has(MANAGE)):
        raise _forbidden()


def require_key(key: str | None) -> str:
    if key is None:
        details = [ApiErrorDetail(path="Idempotency-Key", message="Required")]
        raise ApiError(400, "invalid_request", "The request is not valid.", details)
    return key


def parse[In: BaseModel](schema: type[In], body: bytes, model_path: str) -> In:
    """`422` with field paths only (never the submitted values); a non-object body or unknown key reports `body`, and a
    whole-object rule reports `model_path`, as the mock (`issue.path.join(".") || "body"`)."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"}:
                paths.append("body")
            elif not loc:
                paths.append(model_path)
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        details = [ApiErrorDetail(path=path, message="Invalid proctoring decision field") for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None


async def _active_staff(auth: Authorized) -> str:
    """The caller's active staff profile today, else `403` (the mock's `activeStaffProfile`)."""
    today = day_at(RoleProfile.institution_id)
    profile = await auth.ctx.db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    if profile is None:
        raise _forbidden()
    return profile


async def _test_id(auth: Authorized, test_id: str) -> str:
    found = await auth.ctx.db.scalar(select(OnlineTest.id).where(OnlineTest.id == test_id))
    if found is None:
        raise not_found()
    return found


async def _session(auth: Authorized, session_id: str, lock: bool = False) -> ProctoringSession:
    statement = select(ProctoringSession).where(ProctoringSession.id == session_id)
    row = await auth.ctx.db.scalar(statement.with_for_update() if lock else statement)
    if row is None:
        raise not_found()
    return row


async def _audit(
    auth: Authorized, action: str, target: tuple[str, str], *fields: str, sensitive: tuple[str, ...]
) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target[0],
        target_id=target[1],
        changes=changes(*fields, sensitive=sensitive),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def settings(auth: Authorized, test_id: str) -> ProctoringSettingsOut:
    found = await _test_id(auth, test_id)
    row = await auth.ctx.db.scalar(select(ProctoringSettings).where(ProctoringSettings.test_id == found))
    if row is None:
        raise not_found()
    return ProctoringSettingsOut.model_validate(row, from_attributes=True)


async def sessions(auth: Authorized, page: PageQuery, test_id: str | None) -> Page[ProctoringSessionOut]:
    require_review(auth)
    statement = select(ProctoringSession).order_by(ProctoringSession.id)
    if test_id is not None:
        statement = statement.where(ProctoringSession.test_id == await _test_id(auth, test_id))
    return await page_of(auth, statement, ProctoringSessionOut, page)


async def _unseal_flag(row: ProctoringFlag, cipher: FieldCipher) -> ProctoringFlagOut:
    values = {column: getattr(row, column) for column in ProctoringFlagOut.model_fields}
    key = key_name(row.tenant_id, "tenant_data")
    try:
        values["reason"] = await cipher.decrypt(key, FLAG_REASON, row.reason)
        if row.review_note is not None:
            values["review_note"] = await cipher.decrypt(key, FLAG_NOTE, row.review_note)
        return ProctoringFlagOut.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the proctoring flag.") from None


async def _seal_note(auth: Authorized, cipher: FieldCipher, note: str | None) -> str | None:
    if note is None:
        return None
    try:
        return await cipher.encrypt(key_name(auth.ctx.tenant.tenant_id, "tenant_data"), FLAG_NOTE, note)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the proctoring flag.") from None


async def _sensitive_read(auth: Authorized, session_id: str) -> None:
    event = AuditInput(
        action="m34.flag.sensitiveRead",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="proctoringSession",
        target_id=session_id,
        changes=(),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def flags(auth: Authorized, session_id: str, page: PageQuery, cipher: FieldCipher) -> Page[ProctoringFlagOut]:
    require_review(auth)
    found = await _session(auth, session_id)
    statement = select(ProctoringFlag).where(ProctoringFlag.session_id == found.id).order_by(ProctoringFlag.id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    items = [await _unseal_flag(row, cipher) for row in rows]
    if items:
        await _sensitive_read(auth, found.id)
    return Page.of(items, int(total), page)


async def recordings(auth: Authorized, session_id: str, page: PageQuery) -> Page[RecordingSegmentOut]:
    require_review(auth)
    found = await _session(auth, session_id)
    statement = select(RecordingSegment).where(RecordingSegment.session_id == found.id).order_by(RecordingSegment.id)
    return await page_of(auth, statement, RecordingSegmentOut, page)


async def review_flag(
    auth: Authorized, flag_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> ProctoringFlagOut:
    require_review(auth)
    key = require_key(key)
    flag = await auth.ctx.db.scalar(select(ProctoringFlag).where(ProctoringFlag.id == flag_id).with_for_update())
    if flag is None:
        raise not_found()
    staff_id = await _active_staff(auth)
    if flag.decision_key == key and flag.reviewed_by_staff_profile_id == staff_id:  # replay after the 24 h key window
        return await _unseal_flag(flag, cipher)
    if flag.review != "pending":
        raise _conflict()
    data = parse(FlagReviewIn, body, model_path="note")
    flag.review, flag.review_note = data.review, await _seal_note(auth, cipher, data.note)
    # Never before the event (DB check): a flag stamped by a device whose clock runs ahead must not fail with a 500.
    flag.reviewed_by_staff_profile_id, flag.reviewed_at = staff_id, max(datetime.now(UTC), flag.occurred_at)
    flag.decision_key = key
    await auth.ctx.db.flush()
    await _audit(auth, "m34.flag.reviewed", ("proctoringFlag", flag.id), "review", "note", sensitive=("note",))
    return await _unseal_flag(flag, cipher)


async def decide_identity(auth: Authorized, session_id: str, key: str | None, body: bytes) -> ProctoringSessionOut:
    key = require_key(key)
    session = await _session(auth, session_id, lock=True)
    staff_id = await _active_staff(auth)
    if session.identity_key == key and session.identity_checked_by_staff_profile_id == staff_id:
        return ProctoringSessionOut.model_validate(session, from_attributes=True)
    mode = await auth.ctx.db.scalar(
        select(ProctoringSettings.identity_check).where(ProctoringSettings.test_id == session.test_id)
    )
    if mode is None or mode == "none" or session.identity_result != "pending":
        raise _conflict()
    data = parse(IdentityDecisionIn, body, model_path="body")
    session.identity_result = data.result
    session.identity_checked_by_staff_profile_id, session.identity_checked_at = staff_id, datetime.now(UTC)
    session.identity_key = key
    await auth.ctx.db.flush()
    await _audit(auth, "m34.identity.decided", ("proctoringSession", session.id), "result", sensitive=())
    return ProctoringSessionOut.model_validate(session, from_attributes=True)
