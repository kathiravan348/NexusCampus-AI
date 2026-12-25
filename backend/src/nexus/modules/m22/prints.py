"""Report cards and transcripts on paper or in Excel (NEX-813), as `m22Prints.ts`.

Staff read cards and learners at the place of the class. A family gets its own published cards only.
"""

from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import ClassGroup, Subject
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.service import family_learner_ids
from nexus.modules.m22.cards import cards_at
from nexus.modules.m22.models import ReportCard
from nexus.modules.m22.schemas import PrintCardOut, PrintLineOut, ReportCardPrintIn, ReportCardPrintOut
from nexus.modules.m22.service import REPORTS_READ, card_view, not_found

NAMES = "m13.learner.read"


async def card_print(auth: Authorized, data: ReportCardPrintIn, cipher: FieldCipher) -> ReportCardPrintOut:
    db = auth.ctx.db
    family = await family_learner_ids(auth, read_permission=REPORTS_READ)
    transcript = data.card_ids is None
    query = select(ReportCard.id)
    if transcript:
        query = query.where(ReportCard.learner_id == data.learner_id, ReportCard.status == "published")
    else:
        query = query.where(ReportCard.id.in_(data.card_ids or []))
    if family is not None:
        query = query.where(ReportCard.learner_id.in_(family), ReportCard.status == "published")
    ids = list(await db.scalars(query))
    if not ids or (data.card_ids is not None and len(ids) != len(set(data.card_ids))):
        raise not_found()
    cards = await cards_at(auth, data.card_ids or ids, *(() if family is not None else (REPORTS_READ, NAMES)))
    if any(card.status not in ("approved", "published") for card in cards):
        raise conflict("cardIds", "Only approved and published report cards")

    years = {
        row.id: row
        for row in await db.scalars(
            select(AcademicCalendar).where(AcademicCalendar.id.in_({card.academic_year_id for card in cards}))
        )
    }
    groups = {
        row.id: row.name
        for row in await db.execute(
            select(ClassGroup.id, ClassGroup.name).where(ClassGroup.id.in_({card.class_group_id for card in cards}))
        )
    }
    subjects = {
        row.id: row.name
        for row in await db.execute(
            select(Subject.id, Subject.name).where(
                Subject.id.in_({line["subjectId"] for card in cards for line in card.lines})
            )
        )
    }
    name = func.coalesce(Person.preferred_name, Person.legal_name).label("name")
    learners = {
        row.id: row
        for row in await db.execute(
            select(Learner.id, Learner.learner_number, name)
            .join(Person, Person.id == Learner.person_id)
            .where(Learner.id.in_({card.learner_id for card in cards}))
        )
    }

    def period(card: ReportCard) -> tuple[str, str | None]:
        """First day, for the order of a transcript, and the name; the whole year comes last."""
        year = years[card.academic_year_id]
        found = next((row for row in year.periods if row["id"] == card.period_id), None)
        return (str(year.ends_on), None) if found is None else (found["startsOn"], found["name"])

    if transcript:
        cards.sort(key=lambda card: (years[card.academic_year_id].starts_on, period(card)[0], card.id))
    out = []
    for card in cards:
        view = await card_view(card, cipher)
        learner = learners[card.learner_id]
        out.append(
            PrintCardOut(
                id=card.id,
                learner_name=learner.name,
                learner_number=learner.learner_number,
                class_name=groups.get(card.class_group_id or ""),
                academic_year=years[card.academic_year_id].academic_year,
                period_name=period(card)[1],
                status="published" if card.status == "published" else "approved",
                published_at=card.published_at,
                lines=[
                    PrintLineOut(
                        subject_name=subjects.get(line.subject_id, line.subject_id),
                        grade=line.grade,
                        marks_percent=line.marks_percent,
                        remark=None if transcript else line.remark,
                    )
                    for line in view.lines
                ],
                overall_remark=None if transcript else view.overall_remark,
            )
        )
    done = "printed" if data.output == "print" else "exported"
    if transcript:
        await audit(auth, f"m22.transcript.{done}", "learner", cards[0].learner_id, ["reportCards"])
    else:
        for card in cards:
            await audit(auth, f"m22.reportCard.{done}", "reportCard", card.id, ["lines", "remark", "overallRemark"])
    return ReportCardPrintOut(cards=out)
