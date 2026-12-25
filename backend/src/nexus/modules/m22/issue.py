"""Issuing certificates (NEX-814, D323), as `m23Issue.ts`. The facts are read here and stored with the document."""

import secrets
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, insert, select, text

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar, Campus, Institution
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.service import active_staff
from nexus.modules.m18.models import FeeInvoice, FeePayment, FeeRefund
from nexus.modules.m18.service import READ as FEES_READ
from nexus.modules.m22.document_schemas import TEMPLATE, Amount, CertificateContent, CertificateIn
from nexus.modules.m22.models import IssuedDocument
from nexus.modules.m22.schemas import IssuedDocumentOut
from nexus.modules.m22.service import DOCUMENTS_ISSUE, field_key, not_found, stored

CONTENT = "issued_documents.content"
LEARNER_READ = "m13.learner.read"
#: Letters and digits that are not mistaken for one another on paper.
ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def address_lines(address: dict[str, Any]) -> list[str]:
    town = " ".join(part for part in (address.get("city"), address.get("postalCode")) if part)
    return [line for line in (address.get("line1"), address.get("line2"), town, address.get("region")) if line]


async def _number(auth: Authorized, today: date) -> str:
    """The next number of the year; certificates of a tenant are issued one at a time."""
    db = auth.ctx.db
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('m23:' || :key))"), {"key": auth.ctx.tenant.tenant_id})
    prefix = f"CERT-{today.year}-"
    numbers = await db.scalars(
        select(IssuedDocument.number).where(IssuedDocument.number.startswith(prefix, autoescape=True))
    )
    used = [int(tail) for row in numbers if (tail := row.removeprefix(prefix)).isascii() and tail.isdigit()]
    return f"{prefix}{max(used, default=0) + 1:05}"


async def _paid(auth: Authorized, learner_id: str, year: AcademicCalendar) -> list[Amount]:
    """Paid on the invoices of the year, less paid refunds, per currency."""
    db = auth.ctx.db
    invoices = list(
        await db.execute(
            select(FeeInvoice.id, FeeInvoice.currency, FeeInvoice.paid).where(
                FeeInvoice.learner_id == learner_id,
                FeeInvoice.status != "void",
                FeeInvoice.issued_on.between(year.starts_on, year.ends_on),
            )
        )
    )
    totals: dict[str, int] = {}
    for row in invoices:
        totals[row.currency] = totals.get(row.currency, 0) + row.paid
    ours = {row.id for row in invoices}
    refunds = await db.execute(
        select(FeePayment.id, FeePayment.invoice_ids, FeePayment.currency, func.sum(FeeRefund.amount).label("amount"))
        .join(FeeRefund, FeeRefund.payment_id == FeePayment.id)
        .where(FeeRefund.status == "paid", FeePayment.invoice_ids.overlap(list(ours)))
        .group_by(FeePayment.id)
    )
    for refund in refunds:
        if not ours.issuperset(refund.invoice_ids):
            raise conflict("kind", "A refund also belongs to other invoices, so the amount is not certain")
        totals[refund.currency] -= int(refund.amount)
    return [Amount(currency=code, amount=amount) for code, amount in sorted(totals.items()) if amount > 0]


async def issue(auth: Authorized, data: CertificateIn, cipher: FieldCipher) -> IssuedDocumentOut:
    db, kind = auth.ctx.db, data.kind
    await active_staff(auth)
    learner = await db.scalar(select(Learner).where(Learner.id == data.learner_id).with_for_update())
    if learner is None or learner.retention_state == "crypto_shredded":
        raise not_found()
    for right in (DOCUMENTS_ISSUE, LEARNER_READ):
        if not await allowed_at(auth, right, learner.institution_id, learner.campus_id):
            raise not_found()
    if kind == "fee" and not await allowed_at(auth, FEES_READ, learner.institution_id, learner.campus_id):
        raise ApiError(403, "forbidden", "You are not allowed to do this.")
    placement = (
        await db.execute(
            select(Enrolment.status, ClassGroup.name)
            .join(ClassGroup, ClassGroup.id == Enrolment.class_group_id)
            .where(Enrolment.learner_id == learner.id, Enrolment.academic_year_id == data.academic_year_id)
            .order_by(Enrolment.effective_from.desc(), Enrolment.id.desc())
            .limit(1)
        )
    ).first()
    year = await db.get(AcademicCalendar, data.academic_year_id)
    if placement is None or year is None:
        raise invalid("academicYearId", "The learner has no class in this year")
    if kind == "bonafide" and learner.left_on is not None:
        raise conflict("learnerId", "The learner has left")
    if kind == "transfer" and learner.left_on is None:
        raise conflict("learnerId", "The learner has not left")
    if kind == "completion" and placement.status != "completed" and learner.status not in ("graduated", "alumni"):
        raise conflict("academicYearId", "The learner has not completed this year")

    institution = await db.get(Institution, learner.institution_id)
    person = await db.get(Person, learner.person_id)
    if institution is None or person is None:
        raise not_found()
    campus = None if learner.campus_id is None else await db.get(Campus, learner.campus_id)
    today = datetime.now(UTC).astimezone(ZoneInfo(institution.time_zone)).date()
    number = await _number(auth, today)
    if kind == "transfer" and await db.scalar(
        select(IssuedDocument.id).where(
            IssuedDocument.learner_id == learner.id, IssuedDocument.kind == kind, IssuedDocument.revoked.is_(False)
        )
    ):
        raise conflict("kind", "The learner already has a valid transfer certificate")
    paid = await _paid(auth, learner.id, year) if kind == "fee" else []
    if kind == "fee" and not paid:
        raise conflict("academicYearId", "Nothing was paid for this year")
    content = CertificateContent(
        institution_name=institution.name,
        campus_name=None if campus is None else campus.name,
        address=[] if campus is None else address_lines(campus.address),
        learner_name=person.legal_name,
        learner_number=learner.learner_number,
        class_name=placement.name,
        academic_year=year.academic_year,
        admitted_on=learner.admission_date,
        left_on=learner.left_on,
        date_of_birth=person.date_of_birth if kind == "transfer" else None,
        purpose=data.purpose,
        conduct=data.conduct,
        reason=data.reason,
        paid=paid,
    )
    view = {
        "id": new_id("doc"),
        "tenant_id": auth.ctx.tenant.tenant_id,
        "learner_id": learner.id,
        "kind": kind,
        "number": number,
        "template_id": TEMPLATE,
        "issued_on": today,
        "signatures": [],
        "verification_code": "".join(secrets.choice(ALPHABET) for _ in range(12)),
        "revoked": False,
    }
    words = content.model_dump_json(by_alias=True)
    sealed = await cipher.encrypt(field_key(auth.ctx.tenant.tenant_id), CONTENT, words)
    await db.execute(insert(IssuedDocument).values(**view, content=sealed))
    await audit(auth, "m23.issuedDocument.issued", "issuedDocument", str(view["id"]), ["kind", "number", "content"])
    return stored(IssuedDocumentOut, {**view, "revoked_reason": None})
