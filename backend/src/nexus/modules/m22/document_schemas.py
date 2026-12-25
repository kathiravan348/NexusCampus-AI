"""Bodies and answers of certificates and ID cards (NEX-814), as in `records.ts`."""

from datetime import date
from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from nexus.core.schemas import Contract
from nexus.modules.m15.schemas import Id
from nexus.modules.m22.schemas import Reason

CertificateKind = Literal["bonafide", "study", "character", "transfer", "completion", "fee"]
#: Certificates made by the platform; only these keep their content and can be printed.
TEMPLATE = "nexus-certificate"


class CertificateIn(Contract):
    learner_id: Id
    kind: CertificateKind
    academic_year_id: Id
    purpose: Reason | None
    conduct: Reason | None
    reason: Reason | None


def certificate_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    kind = raw.get("kind")
    out = []
    for field, kinds in (("conduct", ("character", "transfer")), ("reason", ("transfer",))):
        if (raw.get(field) is not None) != (kind in kinds):
            out.append((field, "Required for this certificate" if kind in kinds else "Not part of this certificate"))
    return out


class Amount(Contract):
    currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
    amount: Annotated[int, Field(ge=0)]


class CertificateContent(Contract):
    """The facts of the issue day; stored encrypted and never changed."""

    institution_name: str
    campus_name: str | None
    address: list[str]
    learner_name: str
    learner_number: str
    class_name: str
    academic_year: str
    admitted_on: date
    left_on: date | None
    #: Only on a transfer certificate.
    date_of_birth: date | None
    purpose: str | None
    conduct: str | None
    reason: str | None
    #: Only on a fee certificate: paid for the year, less refunds.
    paid: list[Amount]


class DocumentPrintIn(Contract):
    document_id: Id


class DocumentPrintOut(Contract):
    id: Id
    kind: CertificateKind
    number: str
    issued_on: date
    verification_code: str
    content: CertificateContent


class IdCardPrintIn(Contract):
    kind: Literal["learner", "staff"]
    ids: Annotated[list[Id], Field(min_length=1, max_length=100)] | None
    #: All learners who are in this class now, in place of `ids`.
    class_group_id: Id | None


def id_card_problems(raw: dict[str, Any]) -> list[tuple[str, str]]:
    by_class = raw.get("classGroupId") is not None
    wrong = by_class == (raw.get("ids") is not None) or (by_class and raw.get("kind") != "learner")
    return [("ids", "Choose people, or one class of learners")] if wrong else []


class IdCardOut(Contract):
    id: Id
    name: str
    number: str | None
    #: Class of a learner, position of a member of staff.
    detail: str | None
    institution_name: str
    campus_name: str | None
    valid_until: date | None


class IdCardPrintOut(Contract):
    cards: list[IdCardOut]
