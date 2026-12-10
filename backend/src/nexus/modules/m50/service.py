"""Scope appraisal reads before revealing tenant-sealed fields (D177)."""

from collections.abc import Awaitable, Callable

from sqlalchemy import ColumnElement, Select, false, func, or_, select, true
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.models import StaffEmployment
from nexus.modules.m47.service import not_found
from nexus.modules.m48.service import exists
from nexus.modules.m49.service import own_staff
from nexus.modules.m50.models import AppraisalAiSuggestion, AppraisalReview, StaffObservation
from nexus.modules.m50.schemas import AppraisalAiSuggestionOut, AppraisalReviewOut, StaffObservationOut

READ = "m50.appraisal.read"
MANAGE = "m50.appraisal.manage"
PD = "m50.pd.read"


async def _owned_id(auth: Authorized, employment: bool) -> str | None:
    staff = await own_staff(auth)
    if not employment or staff is None:
        return staff
    owned = select(StaffEmployment.id).where(StaffEmployment.staff_profile_id == staff)
    return await auth.ctx.db.scalar(owned.order_by(StaffEmployment.id).limit(1))


async def staff_scope(
    auth: Authorized, column: InstrumentedAttribute[str], requested: str | None, *, employment: bool = False
) -> ColumnElement[bool]:
    if auth.grants.has(MANAGE):
        if requested is None:
            return true()
        if employment:
            await exists(auth, StaffEmployment, requested)
        elif (
            await auth.ctx.db.scalar(
                select(RoleProfile.id).where(RoleProfile.id == requested, RoleProfile.kind == "staff")
            )
            is None
        ):
            raise not_found()
        return column == requested
    own = await _owned_id(auth, employment)
    if requested is not None and requested != own:
        raise not_found()
    return false() if own is None else column == own


async def observation_scope(auth: Authorized) -> ColumnElement[bool]:
    if auth.grants.has(MANAGE):
        return true()
    staff = await own_staff(auth)
    if staff is None:
        return false()
    return or_(
        StaffObservation.observer_staff_profile_id == staff,
        (StaffObservation.observed_staff_profile_id == staff) & (StaffObservation.status != "draft"),
    )


async def _reveal(cipher: FieldCipher, tenant_id: str, field: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
    except (FieldUnreadable, KeyDestroyed):
        return None


async def observation_out(row: StaffObservation, cipher: FieldCipher) -> StaffObservationOut:
    values = {name: getattr(row, name) for name in StaffObservationOut.model_fields if name != "comments"}
    # Validate the public fields first so invalid ratings cannot include comments in a validation error.
    out = StaffObservationOut.model_validate({**values, "comments": None})
    comments = await _reveal(cipher, row.tenant_id, "staff_observations.comments", row.comments)
    return out.model_copy(update={"comments": comments})


async def review_out(row: AppraisalReview, cipher: FieldCipher) -> AppraisalReviewOut:
    values = {
        name: getattr(row, name)
        for name in AppraisalReviewOut.model_fields
        if name not in ("self_comments", "manager_comments")
    }
    out = AppraisalReviewOut.model_validate({**values, "self_comments": None, "manager_comments": None})
    self_comments = await _reveal(cipher, row.tenant_id, "appraisal_reviews.self_comments", row.self_comments)
    manager_comments = await _reveal(cipher, row.tenant_id, "appraisal_reviews.manager_comments", row.manager_comments)
    return out.model_copy(update={"self_comments": self_comments, "manager_comments": manager_comments})


async def suggestion_out(row: AppraisalAiSuggestion, cipher: FieldCipher) -> AppraisalAiSuggestionOut:
    values = {name: getattr(row, name) for name in AppraisalAiSuggestionOut.model_fields if name != "text"}
    out = AppraisalAiSuggestionOut.model_validate({**values, "text": None})
    text = await _reveal(cipher, row.tenant_id, "appraisal_ai_suggestions.text", row.text)
    return out.model_copy(update={"text": text})


async def sealed_page[Row, Out: Contract](
    auth: Authorized,
    statement: Select[Row],
    page: PageQuery,
    cipher: FieldCipher,
    convert: Callable[[Row, FieldCipher], Awaitable[Out]],
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([await convert(row, cipher) for row in rows], total, page)
