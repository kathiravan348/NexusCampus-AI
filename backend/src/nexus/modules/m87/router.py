"""M87 aid read routes with tenant and learner scope."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m50.service import sealed_page
from nexus.modules.m83.keys import cipher_of
from nexus.modules.m87 import service
from nexus.modules.m87.models import (
    AidApplication,
    AidAward,
    AidDisbursement,
    AidEligibilityMatch,
    AidMeansTest,
    AidProgramme,
    AidRenewalCheck,
    AidSponsor,
    AidSponsorReport,
)
from nexus.modules.m87.schemas import (
    AidApplicationOut,
    AidAwardOut,
    AidDisbursementOut,
    AidEligibilityMatchOut,
    AidMeansTestOut,
    AidProgrammeOut,
    AidRenewalCheckOut,
    AidSponsorOut,
    AidSponsorReportOut,
)

router = APIRouter(prefix="/api/v1", tags=["m87"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M87"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M87"), scope="function")]
Entitled = Annotated[Authorized, Depends(require(None, "M87"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


def _reader_or_applicant(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.APPLY)):
        raise forbidden()
    return auth


Applicant = Annotated[Authorized, Depends(_reader_or_applicant)]


@router.get("/aid-sponsors")
async def sponsors(auth: Reader, page: Paging) -> Page[AidSponsorOut]:
    return await read_page(auth, select(AidSponsor).order_by(AidSponsor.id), AidSponsorOut, page)


@router.get("/aid-programmes")
async def programmes(auth: Applicant, page: Paging) -> Page[AidProgrammeOut]:
    return await read_page(auth, select(AidProgramme).order_by(AidProgramme.id), AidProgrammeOut, page)


@router.get("/aid-applications")
async def applications(auth: Applicant, page: Paging, cipher: Cipher) -> Page[AidApplicationOut]:
    statement = service.visible_applications(auth).order_by(AidApplication.id)
    return await sealed_page(auth, statement, page, cipher, service.application_out)


@router.get("/aid-applications/{application_id}")
async def application(auth: Applicant, application_id: str, cipher: Cipher) -> AidApplicationOut:
    return await service.application_out(await service.visible_application(auth, application_id), cipher)


@router.get("/aid-means-tests")
async def means_tests(
    auth: Manager,
    page: Paging,
    cipher: Cipher,
    application_id: Annotated[str | None, Query(alias="applicationId")] = None,
) -> Page[AidMeansTestOut]:
    statement = select(AidMeansTest).order_by(AidMeansTest.id)
    requested = (application_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.visible_application(auth, requested)
        statement = statement.where(AidMeansTest.application_id == requested)
    return await sealed_page(auth, statement, page, cipher, service.means_test_out)


@router.get("/aid-awards")
async def awards(
    auth: Manager,
    page: Paging,
    cipher: Cipher,
    programme_id: Annotated[str | None, Query(alias="programmeId")] = None,
) -> Page[AidAwardOut]:
    statement = select(AidAward).order_by(AidAward.id)
    requested = (programme_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.require_exists(auth, AidProgramme, requested)
        statement = statement.where(AidAward.programme_id == requested)
    return await sealed_page(auth, statement, page, cipher, service.award_out)


@router.get("/aid-renewal-checks")
async def renewal_checks(
    auth: Manager,
    page: Paging,
    cipher: Cipher,
    award_id: Annotated[str | None, Query(alias="awardId")] = None,
) -> Page[AidRenewalCheckOut]:
    statement = select(AidRenewalCheck).order_by(AidRenewalCheck.id)
    requested = (award_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.require_exists(auth, AidAward, requested)
        statement = statement.where(AidRenewalCheck.award_id == requested)
    return await sealed_page(auth, statement, page, cipher, service.renewal_check_out)


@router.get("/aid-disbursements")
async def disbursements(
    auth: Manager,
    page: Paging,
    cipher: Cipher,
    award_id: Annotated[str | None, Query(alias="awardId")] = None,
) -> Page[AidDisbursementOut]:
    statement = select(AidDisbursement).order_by(AidDisbursement.id)
    requested = (award_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.require_exists(auth, AidAward, requested)
        statement = statement.where(AidDisbursement.award_id == requested)
    return await sealed_page(auth, statement, page, cipher, service.disbursement_out)


@router.get("/aid-sponsor-reports")
async def sponsor_reports(
    auth: Manager,
    page: Paging,
    sponsor_id: Annotated[str | None, Query(alias="sponsorId")] = None,
) -> Page[AidSponsorReportOut]:
    statement = select(AidSponsorReport).order_by(AidSponsorReport.id)
    requested = (sponsor_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.require_exists(auth, AidSponsor, requested)
        statement = statement.where(AidSponsorReport.sponsor_id == requested)
    return await read_page(auth, statement, AidSponsorReportOut, page)


@router.get("/aid-eligibility-matches")
async def eligibility_matches(
    auth: Manager,
    page: Paging,
    cipher: Cipher,
    application_id: Annotated[str | None, Query(alias="applicationId")] = None,
) -> Page[AidEligibilityMatchOut]:
    statement = select(AidEligibilityMatch).order_by(AidEligibilityMatch.id)
    requested = (application_id or "").strip(service.JS_WHITESPACE)
    if requested:
        await service.visible_application(auth, requested)
        statement = statement.where(AidEligibilityMatch.application_id == requested)
    return await sealed_page(auth, statement, page, cipher, service.eligibility_match_out)
