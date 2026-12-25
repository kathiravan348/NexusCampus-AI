"""Steps and remarks of report cards (NEX-813, D322), as `m22Cards.ts`.

A card belongs to the place of its class; an older card without a class belongs to the place of its learner.
"""

import json
from collections.abc import Sequence

from sqlalchemy import func, select, text, update

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m22.models import ReportCard
from nexus.modules.m22.schemas import RemarksIn, ReportCardOut, ReportCardsMadeOut, ReportCardsStatusIn
from nexus.modules.m22.service import REPORTS_PUBLISH, card_view, field_key, not_found

LINE_REMARKS, OVERALL = "report_cards.line_remarks", "report_cards.overall_remark"
PREVIOUS = {"draft": "approved", "approved": "draft", "published": "approved", "withdrawn": "published"}


async def lock(auth: Authorized) -> None:
    """Report cards of a tenant are made and moved one request at a time, so no learner gets two."""
    key = {"key": auth.ctx.tenant.tenant_id}
    await auth.ctx.db.execute(text("SELECT pg_advisory_xact_lock(hashtext('m22:' || :key))"), key)


async def cards_at(auth: Authorized, card_ids: Sequence[str], *rights: str) -> list[ReportCard]:
    """These cards in the given order; not found when one is missing or at a place without the rights."""
    db = auth.ctx.db
    found = {row.id: row for row in await db.scalars(select(ReportCard).where(ReportCard.id.in_(card_ids)))}
    if len(found) != len(set(card_ids)):
        raise not_found()
    cards = [found[card_id] for card_id in dict.fromkeys(card_ids)]
    groups = {row.class_group_id for row in cards if row.class_group_id is not None}
    learners = {row.learner_id for row in cards if row.class_group_id is None}
    places = {
        (row.institution_id, row.campus_id)
        for model, ids in ((ClassGroup, groups), (Learner, learners))
        for row in await db.execute(select(model.institution_id, model.campus_id).where(model.id.in_(ids)))
    }
    for institution_id, campus_id in places:
        for right in rights:
            if not await allowed_at(auth, right, institution_id, campus_id):
                raise not_found()
    return cards


async def move(auth: Authorized, data: ReportCardsStatusIn) -> ReportCardsMadeOut:
    """Moves all of them or none. Publishing a card supersedes the published card of the same learner and term."""
    db = auth.ctx.db
    await active_staff(auth)
    await lock(auth)
    cards = await cards_at(auth, data.card_ids, REPORTS_PUBLISH)
    if any(card.status != PREVIOUS[data.status] for card in cards):
        raise conflict("status", "Invalid transition")
    later = func.greatest(func.now(), ReportCard.updated_at)
    for card in cards:
        if data.status == "published":
            old = await db.scalar(
                select(ReportCard.id).where(
                    ReportCard.learner_id == card.learner_id,
                    ReportCard.academic_year_id == card.academic_year_id,
                    ReportCard.period_id.is_not_distinct_from(card.period_id),
                    ReportCard.status == "published",
                )
            )
            if old is not None:
                gone = {"status": "superseded", "published_at": None, "updated_at": later}
                await db.execute(update(ReportCard).where(ReportCard.id == old).values(gone))
                await audit(auth, "m22.reportCard.superseded", "reportCard", old, ["status"])
        when = func.now() if data.status == "published" else None
        values = {"status": data.status, "published_at": when, "updated_at": later}
        await db.execute(update(ReportCard).where(ReportCard.id == card.id).values(values))
        await audit(auth, "m22.reportCard.statusChanged", "reportCard", card.id, ["status"])
    return ReportCardsMadeOut(made=len(cards))


async def seal_remarks(auth: Authorized, cipher: FieldCipher, remarks: Sequence[str | None]) -> str | None:
    """Remarks in the order of the lines, encrypted together."""
    if not any(remarks):
        return None
    return await cipher.encrypt(field_key(auth.ctx.tenant.tenant_id), LINE_REMARKS, json.dumps(list(remarks)))


async def save_remarks(auth: Authorized, card_id: str, data: RemarksIn, cipher: FieldCipher) -> ReportCardOut:
    db = auth.ctx.db
    await active_staff(auth)
    await lock(auth)
    (card,) = await cards_at(auth, [card_id], REPORTS_PUBLISH)
    if card.status != "draft":
        raise conflict("status", "Only a draft can change")
    given = {row.subject_id: row.remark or None for row in data.lines}
    if len(given) != len(data.lines) or not given.keys() <= {line["subjectId"] for line in card.lines}:
        raise invalid("lines", "Each subject of the card once")
    overall = data.overall_remark or None
    values = {
        "line_remarks": await seal_remarks(auth, cipher, [given.get(line["subjectId"]) for line in card.lines]),
        "overall_remark": overall and await cipher.encrypt(field_key(auth.ctx.tenant.tenant_id), OVERALL, overall),
        "updated_at": func.greatest(func.now(), ReportCard.updated_at),
    }
    await db.execute(update(ReportCard).where(ReportCard.id == card.id).values(values))
    await db.refresh(card)
    await audit(auth, "m22.reportCard.remarksChanged", "reportCard", card.id, ["remark", "overallRemark"])
    return await card_view(card, cipher)


async def move_one(auth: Authorized, card_id: str, status: str, cipher: FieldCipher) -> ReportCardOut:
    await move(auth, ReportCardsStatusIn.model_validate({"cardIds": [card_id], "status": status}))
    card = await auth.ctx.db.get(ReportCard, card_id)
    if card is None:
        raise ApiError(500, "internal", "Invalid stored record.")
    await auth.ctx.db.refresh(card)
    return await card_view(card, cipher)
