"""Guarded M22 report card and M23 issued document endpoints (order, errors and scope as `m22.ts`, `m23.ts`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, Query, Request
from pydantic import ValidationError

from nexus.core.bodies import parse_body
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m15.service import invalid
from nexus.modules.m22 import cards, document_prints, make, prints
from nexus.modules.m22 import issue as certificates
from nexus.modules.m22.document_schemas import (
    CertificateIn,
    DocumentPrintIn,
    DocumentPrintOut,
    IdCardPrintIn,
    IdCardPrintOut,
    certificate_problems,
    id_card_problems,
)
from nexus.modules.m22.schemas import (
    IssuedDocumentOut,
    IssuedDocumentReadOut,
    RemarksIn,
    ReportCardCheckOut,
    ReportCardOut,
    ReportCardPrintIn,
    ReportCardPrintOut,
    ReportCardsIn,
    ReportCardsMadeOut,
    ReportCardsMakeIn,
    ReportCardsStatusIn,
    ReportCardStatusIn,
    RevokeIn,
    print_problems,
)
from nexus.modules.m22.service import (
    DOCUMENTS_ISSUE,
    REPORTS_PUBLISH,
    card_page,
    document_page,
    revoke,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m22 report cards", "m23 documents"])
ReportsMember = Annotated[Authorized, Depends(require(None, "M22"), scope="function")]
Publisher = Annotated[Authorized, Depends(require(REPORTS_PUBLISH, "M22"), scope="function")]
DocumentsMember = Annotated[Authorized, Depends(require(None, "M23"), scope="function")]
Issuer = Annotated[Authorized, Depends(require(DOCUMENTS_ISSUE, "M23"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Input = Annotated[Any, Body()]
LearnerId = Annotated[str | None, Query(alias="learnerId")]


def _param(value: str | None) -> str | None:
    return (value or "").strip() or None


@router.get("/report-cards")
async def report_cards(
    auth: ReportsMember,
    page: Paging,
    cipher: Cipher,
    learner_id: LearnerId = None,
    class_group_id: Annotated[str | None, Query(alias="classGroupId")] = None,
    card_id: Annotated[str | None, Query(alias="cardId")] = None,
) -> Page[ReportCardOut]:
    return await card_page(auth, page, _param(learner_id), _param(class_group_id), cipher, _param(card_id))


@router.post(
    "/report-cards/{card_id}/status",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": ReportCardStatusIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def report_card_status(card_id: str, auth: Publisher, request: Request, cipher: Cipher) -> ReportCardOut:
    try:
        status = ReportCardStatusIn.model_validate_json(await request.body()).status
    except ValidationError:
        raise invalid("status", "Invalid status") from None
    return await cards.move_one(auth, card_id, status, cipher)


@router.post("/report-cards/check")
async def check_report_cards(auth: Publisher, body: Input) -> ReportCardCheckOut:
    return await make.check(auth, parse_body(ReportCardsIn, body))


@router.post("/report-cards/make")
async def make_report_cards(auth: Publisher, body: Input, cipher: Cipher) -> ReportCardsMadeOut:
    return await make.make(auth, parse_body(ReportCardsMakeIn, body), cipher)


@router.post("/report-cards/status")
async def report_cards_status(auth: Publisher, body: Input) -> ReportCardsMadeOut:
    return await cards.move(auth, parse_body(ReportCardsStatusIn, body))


@router.put("/report-cards/{card_id}/remarks")
async def report_card_remarks(auth: Publisher, card_id: str, body: Input, cipher: Cipher) -> ReportCardOut:
    return await cards.save_remarks(auth, card_id, parse_body(RemarksIn, body), cipher)


@router.post("/report-card-prints")
async def report_card_print(auth: ReportsMember, body: Input, cipher: Cipher) -> ReportCardPrintOut:
    return await prints.card_print(auth, parse_body(ReportCardPrintIn, body, print_problems), cipher)


@router.get("/issued-documents")
async def issued_documents(
    auth: DocumentsMember, page: Paging, cipher: Cipher, learner_id: LearnerId = None
) -> Page[IssuedDocumentReadOut]:
    return await document_page(auth, page, _param(learner_id), cipher)


@router.post("/issued-documents", status_code=201)
async def issue_document(auth: Issuer, body: Input, cipher: Cipher) -> IssuedDocumentOut:
    return await certificates.issue(auth, parse_body(CertificateIn, body, certificate_problems), cipher)


@router.post("/issued-document-prints")
async def print_document(auth: DocumentsMember, body: Input, cipher: Cipher) -> DocumentPrintOut:
    return await document_prints.document_print(auth, parse_body(DocumentPrintIn, body), cipher)


@router.post("/id-card-prints")
async def print_id_cards(auth: Issuer, body: Input) -> IdCardPrintOut:
    return await document_prints.id_cards(auth, parse_body(IdCardPrintIn, body, id_card_problems))


@router.post(
    "/issued-documents/{document_id}/revoke",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": RevokeIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def revoke_document(document_id: str, auth: Issuer, request: Request, cipher: Cipher) -> IssuedDocumentOut:
    return await revoke(auth, document_id, await request.body(), cipher)
