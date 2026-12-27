"""Certificates and ID cards on paper (NEX-814), as `m23Prints.ts`.

A certificate shows the facts stored on its issue day. An ID card shows today's facts, and only those a card needs.
"""

from sqlalchemy import func, or_, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.school_day import day_at, school_day
from nexus.modules.m01.models import AcademicCalendar, Campus, Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m18.service import family_learner_ids
from nexus.modules.m22.document_schemas import (
    CertificateContent,
    DocumentPrintIn,
    DocumentPrintOut,
    IdCardOut,
    IdCardPrintIn,
    IdCardPrintOut,
)
from nexus.modules.m22.issue import CONTENT, LEARNER_READ
from nexus.modules.m22.models import IssuedDocument
from nexus.modules.m22.service import DOCUMENTS_ISSUE, DOCUMENTS_READ, field_key, not_found, stored
from nexus.modules.m47.models import Position, StaffEmployment
from nexus.modules.m47.service import READ as STAFF_READ

MOST = 100
NAME = func.coalesce(Person.preferred_name, Person.legal_name).label("name")


async def document_print(auth: Authorized, data: DocumentPrintIn, cipher: FieldCipher) -> DocumentPrintOut:
    db = auth.ctx.db
    family = await family_learner_ids(auth, read_permission=DOCUMENTS_READ)
    document = await db.get(IssuedDocument, data.document_id)
    if document is None:
        raise not_found()
    if family is not None:
        if document.learner_id not in family:
            raise not_found()
    elif document.learner_id is not None:
        learner = await db.get(Learner, document.learner_id)
        for right in (DOCUMENTS_READ, LEARNER_READ):
            if learner is None or not await allowed_at(auth, right, learner.institution_id, learner.campus_id):
                raise not_found()
    if document.revoked:
        raise conflict("documentId", "The document is revoked")
    if document.content is None:
        raise conflict("documentId", "The document was not made here")
    content = await cipher.decrypt(field_key(document.tenant_id), CONTENT, document.content)
    await audit(auth, "m23.issuedDocument.printed", "issuedDocument", document.id, ["content"])
    keys = ("id", "kind", "number", "issued_on", "verification_code")
    values = {key: getattr(document, key) for key in keys}
    return stored(DocumentPrintOut, {**values, "content": CertificateContent.model_validate_json(content)})


async def _learner_cards(auth: Authorized, ids: list[str]) -> list[tuple[str, str | None, IdCardOut]]:
    rows = await auth.ctx.db.execute(
        select(
            Learner.id,
            Learner.learner_number,
            Learner.institution_id,
            Learner.campus_id,
            Learner.left_on,
            NAME,
            ClassGroup.name.label("class_name"),
            AcademicCalendar.ends_on,
            Institution.name.label("institution_name"),
            Campus.name.label("campus_name"),
        )
        .join(Person, Person.id == Learner.person_id)
        .join(Institution, Institution.id == Learner.institution_id)
        .outerjoin(Campus, Campus.id == Learner.campus_id)
        .outerjoin(Enrolment, (Enrolment.learner_id == Learner.id) & (Enrolment.status == "active"))
        .outerjoin(ClassGroup, ClassGroup.id == Enrolment.class_group_id)
        .outerjoin(AcademicCalendar, AcademicCalendar.id == Enrolment.academic_year_id)
        .where(Learner.id.in_(ids))
        # The class of today comes before one that starts later.
        .order_by(
            Learner.id,
            Enrolment.effective_from > day_at(Learner.institution_id),
            Enrolment.effective_from.desc(),
        )
        .distinct(Learner.id)
    )
    return [
        (
            row.institution_id,
            row.campus_id,
            IdCardOut(
                id=row.id,
                name=row.name,
                number=row.learner_number,
                detail=row.class_name,
                institution_name=row.institution_name,
                campus_name=row.campus_name,
                valid_until=row.left_on or row.ends_on,
            ),
        )
        for row in rows
    ]


async def _class_learners(auth: Authorized, class_group_id: str) -> list[str]:
    """Learners who are in the class now, by roll number."""
    db = auth.ctx.db
    group = await db.get(ClassGroup, class_group_id)
    if group is None or not await allowed_at(auth, DOCUMENTS_ISSUE, group.institution_id, group.campus_id):
        raise not_found()
    rows = await db.scalars(
        select(Learner.id)
        .join(Enrolment, Enrolment.learner_id == Learner.id)
        .where(
            Enrolment.class_group_id == group.id,
            Enrolment.status == "active",
            Enrolment.effective_from <= day_at(Learner.institution_id),
            Learner.left_on.is_(None),
        )
        .order_by(func.length(Enrolment.roll_number), Enrolment.roll_number, Learner.learner_number)
        .limit(MOST + 1)
    )
    ids = list(dict.fromkeys(rows))
    if not 0 < len(ids) <= MOST:
        raise conflict("classGroupId", "A class with one to 100 learners")
    return ids


async def _staff_cards(auth: Authorized, ids: list[str]) -> list[tuple[str, str | None, IdCardOut]]:
    rows = await auth.ctx.db.execute(
        select(
            RoleProfile.id,
            RoleProfile.institution_id,
            RoleProfile.campus_id,
            NAME,
            StaffEmployment.employee_number,
            Position.title,
            Institution.name.label("institution_name"),
            Campus.name.label("campus_name"),
            func.least(RoleProfile.effective_to, StaffEmployment.end_date).label("until"),
        )
        .join(Person, Person.id == RoleProfile.person_id)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .outerjoin(Campus, Campus.id == RoleProfile.campus_id)
        .outerjoin(StaffEmployment, StaffEmployment.staff_profile_id == RoleProfile.id)
        .outerjoin(Position, Position.id == StaffEmployment.position_id)
        .where(
            RoleProfile.id.in_(ids),
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            or_(StaffEmployment.status.is_(None), StaffEmployment.status != "left"),
        )
    )
    return [
        (
            row.institution_id,
            row.campus_id,
            IdCardOut(
                id=row.id,
                name=row.name,
                number=row.employee_number,
                detail=row.title,
                institution_name=row.institution_name,
                campus_name=row.campus_name,
                valid_until=row.until,
            ),
        )
        for row in rows
    ]


async def id_cards(auth: Authorized, data: IdCardPrintIn) -> IdCardPrintOut:
    await active_staff(auth)
    ids = list(dict.fromkeys(data.ids or []))
    if data.class_group_id is not None:
        ids = await _class_learners(auth, data.class_group_id)
    learners = data.kind == "learner"
    rows = await (_learner_cards if learners else _staff_cards)(auth, ids)
    for institution_id, campus_id in {(row[0], row[1]) for row in rows}:
        for right in (DOCUMENTS_ISSUE, LEARNER_READ if learners else STAFF_READ):
            if not await allowed_at(auth, right, institution_id, campus_id):
                raise not_found()
    cards = {row[2].id: row[2] for row in rows}
    if len(cards) != len(ids):
        raise not_found()
    days = {place: await school_day(auth.ctx.db, place) for place in {row[0] for row in rows}}
    if any(row[2].valid_until is not None and row[2].valid_until < days[row[0]] for row in rows) or (
        learners and any(card.detail is None for card in cards.values())
    ):
        raise conflict("ids", "Only learners with a class and staff who work here now")
    for card_id in ids:
        await audit(
            auth, "m23.idCard.printed", "learner" if learners else "roleProfile", card_id, ["name", "number", "detail"]
        )
    return IdCardPrintOut(cards=[cards[card_id] for card_id in ids])
