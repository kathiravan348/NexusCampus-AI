"""M91 reads and the guardian media-consent answer as `m91.ts` (NEX-289, D105). Metadata only: no file, storage key or
URL; no model is called.

A media item's `consentState` is worked out on every read, never stored (D105): `cleared` when at least one learner is
tagged and every tagged learner's answer is `allowed` with a `granted` `media_sharing` consent of that learner;
`blocked` when any tagged learner opted out or their linked consent is withdrawn; otherwise `pending` (deny by
default). An item that is not `cleared` reads as `staff_only`, so a guardian's opt-out hides it from families at once.

Staff (`m91.media.read` or `.manage`) see every portfolio; everyone else only `learner_and_family` portfolios of their
own learner record and the learners they are a guardian of (`family_of`), and in them a media entry only while its item
is not deleted and `cleared`. Media-consent answers are read and written by a guardian only for learners they hold
parental responsibility for on the institution's date (D103). Captions and reflections are never logged or audited."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, Select, and_, case, func, or_, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.service import family_of
from nexus.modules.m06.models import Consent
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m91.models import LearnerMediaConsent, MediaItem, Portfolio, PortfolioEntry, PortfolioExport
from nexus.modules.m91.schemas import (
    LearnerMediaConsentOut,
    MediaConsentAnswerIn,
    MediaItemOut,
    PortfolioEntryOut,
    PortfolioExportOut,
    PortfolioOut,
)

MEDIA = "m91.media.read"
MANAGE = "m91.media.manage"
PORTFOLIO = "m91.portfolio.read"
INVALID = "Invalid media consent field"
MAX_KEYS = 50


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _now() -> datetime:
    # The clock behind "today" and consent times; tests freeze it (D103).
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    """The institution's date (D103), not the UTC or server date."""
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    return _now().astimezone(ZoneInfo(zone)).date()


def _tagged(column: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    return column == func.any(MediaItem.tagged_learner_ids)


def cleared() -> ColumnElement[bool]:
    """Every tagged learner (at least one) answered `allowed` with a granted `media_sharing` consent of their own."""
    granted = (
        select(func.count())
        .select_from(LearnerMediaConsent)
        .join(Learner, Learner.id == LearnerMediaConsent.learner_id)
        .join(Consent, Consent.id == LearnerMediaConsent.consent_id)
        .where(
            _tagged(LearnerMediaConsent.learner_id),
            LearnerMediaConsent.status == "allowed",
            Consent.status == "granted",
            Consent.purpose == "media_sharing",
            Consent.person_id == Learner.person_id,
        )
        .correlate(MediaItem)
        .scalar_subquery()
    )
    tagged = func.cardinality(MediaItem.tagged_learner_ids)
    return and_(tagged > 0, granted == tagged)


def _blocked() -> ColumnElement[bool]:
    """A tagged learner opted out, or their linked consent was withdrawn."""
    withdrawn = select(Consent.id).where(Consent.status == "withdrawn")
    return (
        select(LearnerMediaConsent.learner_id)
        .where(
            _tagged(LearnerMediaConsent.learner_id),
            or_(LearnerMediaConsent.status == "opted_out", LearnerMediaConsent.consent_id.in_(withdrawn)),
        )
        .correlate(MediaItem)
        .exists()
    )


def consent_state() -> ColumnElement[str]:
    return case((_blocked(), "blocked"), (cleared(), "cleared"), else_="pending")


async def _count[*Ts](auth: Authorized, statement: Select[*Ts]) -> int:
    count = select(func.count()).select_from(statement.order_by(None).subquery())
    return int((await auth.ctx.db.execute(count)).scalar_one())


async def _page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], page: PageQuery, out: type[Out]
) -> Page[Out]:
    total = await _count(auth, statement)
    rows = await auth.ctx.db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, page)


def _media_out(item: MediaItem, state: str) -> MediaItemOut:
    ai = None if item.ai_caption_text is None else {"text": item.ai_caption_text, "tier": item.ai_caption_tier}
    return MediaItemOut.model_validate(
        {
            "id": item.id,
            "tenantId": item.tenant_id,
            "institutionId": item.institution_id,
            "kind": item.kind,
            "fileName": item.file_name,
            "contentType": item.content_type,
            "sizeBytes": item.size_bytes,
            "sha256": item.sha256,
            "capturedAt": item.captured_at,
            "uploadedByProfileId": item.uploaded_by_profile_id,
            "taggedLearnerIds": item.tagged_learner_ids,
            # Not cleared → staff only, whatever visibility was chosen (deny by default).
            "visibility": item.visibility if state == "cleared" else "staff_only",
            "consentState": state,
            "caption": item.caption,
            "aiCaption": ai,
            "outcomeIds": item.outcome_ids,
            "aiSuggestedOutcomeIds": item.ai_suggested_outcome_ids,
            "status": item.status,
            "createdAt": item.created_at,
        }
    )


async def media_items(auth: Authorized, page: PageQuery) -> Page[MediaItemOut]:
    statement = (
        select(MediaItem, consent_state().label("consent_state"))
        .where(MediaItem.status != "deleted")
        .order_by(MediaItem.id)
    )
    total = await _count(auth, statement)
    rows = await auth.ctx.db.execute(statement.limit(page.page_size).offset(page.offset))
    return Page.of([_media_out(item, state) for item, state in rows], total, page)


async def responsible_learners(auth: Authorized) -> set[str]:
    """Learners the caller is a guardian of with parental responsibility in effect on the institution's date."""
    today = await _today(auth)
    rows = await auth.ctx.db.scalars(
        select(Learner.id)
        .join(GuardianRelationship, GuardianRelationship.learner_person_id == Learner.person_id)
        .where(
            GuardianRelationship.guardian_person_id == auth.ctx.person_id,
            GuardianRelationship.parental_responsibility.is_(True),
            GuardianRelationship.effective_from <= today,
            or_(GuardianRelationship.effective_to.is_(None), GuardianRelationship.effective_to >= today),
        )
    )
    return set(rows)


async def learner_media_consents(
    auth: Authorized, page: PageQuery, learner_id: str | None
) -> Page[LearnerMediaConsentOut]:
    """Staff (`m91.media.read`) read every row; a guardian (`m91.portfolio.read`) only responsible learners' rows."""
    db = auth.ctx.db
    statement = select(LearnerMediaConsent)
    if auth.grants.has(MEDIA):
        if learner_id is not None and await db.scalar(select(Learner.id).where(Learner.id == learner_id)) is None:
            raise not_found()
    elif auth.grants.has(PORTFOLIO):
        visible = await responsible_learners(auth)
        if learner_id is not None and learner_id not in visible:
            raise not_found()
        statement = statement.where(LearnerMediaConsent.learner_id.in_(sorted(visible)))
    else:
        raise _forbidden()
    if learner_id is not None:
        statement = statement.where(LearnerMediaConsent.learner_id == learner_id)
    return await _page(auth, statement.order_by(LearnerMediaConsent.learner_id), page, LearnerMediaConsentOut)


class View:
    """The mock's `portfolioAccess`: staff see every portfolio; others their family's `learner_and_family` ones."""

    def __init__(self, staff: bool, learner_ids: list[str] | None) -> None:
        self.staff, self.learner_ids = staff, learner_ids

    def portfolios(self) -> ColumnElement[bool]:
        if self.learner_ids is None:
            return true()
        return and_(Portfolio.learner_id.in_(self.learner_ids), Portfolio.visibility == "learner_and_family")


async def view(auth: Authorized) -> View:
    if auth.grants.has(MEDIA) or auth.grants.has(MANAGE):
        return View(True, None)
    family = await family_of(auth.ctx.db, auth.ctx.person_id)
    own = await auth.ctx.db.scalars(select(Learner.id).where(Learner.person_id.in_(family)).order_by(Learner.id))
    return View(False, list(own))


async def portfolios(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[PortfolioOut]:
    v = await view(auth)
    statement = select(Portfolio).where(v.portfolios())
    if learner_id is not None:
        known = select(Learner.id).where(Learner.id == learner_id)
        if v.learner_ids is not None:
            known = known.where(Learner.id.in_(v.learner_ids))
        if await auth.ctx.db.scalar(known) is None:
            raise not_found()
        statement = statement.where(Portfolio.learner_id == learner_id)
    return await _page(auth, statement.order_by(Portfolio.id), page, PortfolioOut)


async def _portfolio(auth: Authorized, v: View, portfolio_id: str) -> Portfolio:
    found = await auth.ctx.db.scalar(select(Portfolio).where(Portfolio.id == portfolio_id, v.portfolios()))
    if found is None:
        raise not_found()
    return found


async def portfolio(auth: Authorized, portfolio_id: str) -> PortfolioOut:
    found = await _portfolio(auth, await view(auth), portfolio_id)
    return PortfolioOut.model_validate(found, from_attributes=True)


async def entries(auth: Authorized, portfolio_id: str, page: PageQuery) -> Page[PortfolioEntryOut]:
    v = await view(auth)
    found = await _portfolio(auth, v, portfolio_id)
    statement = select(PortfolioEntry).where(PortfolioEntry.portfolio_id == found.id)
    if not v.staff:
        shown = (
            select(MediaItem.id)
            .where(MediaItem.id == PortfolioEntry.ref_id, MediaItem.status != "deleted", cleared())
            .exists()
        )
        statement = statement.where(or_(PortfolioEntry.kind != "media", shown))
    return await _page(auth, statement.order_by(PortfolioEntry.id), page, PortfolioEntryOut)


async def exports(auth: Authorized, portfolio_id: str, page: PageQuery) -> Page[PortfolioExportOut]:
    found = await _portfolio(auth, await view(auth), portfolio_id)
    statement = select(PortfolioExport).where(PortfolioExport.portfolio_id == found.id)
    return await _page(auth, statement.order_by(PortfolioExport.id), page, PortfolioExportOut)


def parse[In: BaseModel](schema: type[In], body: bytes) -> In:
    """`422` with field paths only (never the submitted values); a non-object body or unknown key reports `body`."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None


async def _consent(auth: Authorized, learner: Learner, linked: str | None) -> Consent | None:
    """The learner's `media_sharing` consent: the linked one, else their latest."""
    mine = select(Consent).where(Consent.person_id == learner.person_id, Consent.purpose == "media_sharing")
    db = auth.ctx.db
    if linked is not None:
        found = await db.scalar(mine.where(Consent.id == linked).with_for_update())
        if found is not None:
            return found
    return await db.scalar(mine.order_by(Consent.recorded_at.desc(), Consent.id).limit(1).with_for_update())


async def answer_media_consent(
    auth: Authorized, learner_id: str, key: str | None, body: bytes
) -> LearnerMediaConsentOut:
    """`PUT /learners/:learnerId/media-consent`: a responsible guardian allows or opts out of media sharing."""
    db = auth.ctx.db
    learner = await db.scalar(select(Learner).where(Learner.id == learner_id))
    if learner is None or learner.id not in await responsible_learners(auth):
        raise not_found()
    replay = f"{auth.ctx.user_id}:{require_key(key)}"
    now = _now()
    tenant_id = auth.ctx.tenant.tenant_id
    # A pending row to lock, so concurrent answers for one learner run one after the other.
    await db.execute(
        insert(LearnerMediaConsent)
        .values(tenant_id=tenant_id, learner_id=learner.id, status="pending", consent_id=None, updated_at=now,
                answer_keys=[])
        .on_conflict_do_nothing()
    )  # fmt: skip
    row = (
        await db.scalars(
            select(LearnerMediaConsent)
            .where(LearnerMediaConsent.learner_id == learner.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).one()
    if replay in row.answer_keys:  # the same user and key after the 24 h key window: no write, no audit
        return LearnerMediaConsentOut.model_validate(row, from_attributes=True)
    data = parse(MediaConsentAnswerIn, body)
    allowed = data.status == "allowed"
    consent = await _consent(auth, learner, row.consent_id)
    if consent is None:
        consent = Consent(
            id=new_id("cns"),
            tenant_id=tenant_id,
            person_id=learner.person_id,
            purpose="media_sharing",
            recorded_at=now,
        )
        db.add(consent)
    elif allowed or consent.recorded_at > now:
        consent.recorded_at = now
    consent.status = "granted" if allowed else "withdrawn"
    consent.given_by_person_id = auth.ctx.person_id
    consent.method = "in_app"
    consent.withdrawn_at = None if allowed else now
    await db.flush()
    row.status, row.consent_id = data.status, consent.id
    row.updated_at = max(now, row.updated_at)
    row.answer_keys = [*row.answer_keys[-(MAX_KEYS - 1) :], replay]
    await db.flush()
    event = AuditInput(
        action="m91.consent.answered",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="learner",
        target_id=learner.id,
        changes=changes("status", "consentId"),
    )
    await record_audit(db, auth.ctx.tenant, event)
    return LearnerMediaConsentOut.model_validate(row, from_attributes=True)
