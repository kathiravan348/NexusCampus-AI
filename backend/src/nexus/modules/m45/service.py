"""M45 reads and credential visibility in the signed session's tenant."""

from datetime import UTC, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from sqlalchemy import Select, and_, func, or_, select

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import GuardianLink, Person, RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m45.models import CredentialHidden, CredentialRow, CredentialTemplate, IssuedCredential
from nexus.modules.m45.schemas import CredentialTemplateOut, HiddenCredentialsOut, IssuedCredentialOut
from nexus.modules.m91.models import Portfolio, PortfolioEntry

READ = "m45.credential.read"
ISSUE = "m45.credential.issue"


def _now() -> datetime:
    return datetime.now(UTC)


async def active_profile(auth: Authorized, kind: Literal["staff", "learner"], now: datetime) -> str:
    forbidden = ApiError(403, "forbidden", "Your role does not allow this.")
    if kind == "staff" and not auth.grants.has(ISSUE):
        raise forbidden
    profiles = await auth.ctx.db.execute(
        select(RoleProfile.id, RoleProfile.effective_from, RoleProfile.effective_to, Institution.time_zone)
        .join(
            Institution,
            (Institution.id == RoleProfile.institution_id) & (Institution.tenant_id == RoleProfile.tenant_id),
        )
        .where(
            RoleProfile.tenant_id == auth.ctx.tenant.tenant_id,
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == kind,
            RoleProfile.status == "active",
        )
        .order_by(RoleProfile.id)
    )
    for profile_id, starts, ends, zone in profiles:
        today = now.astimezone(ZoneInfo(zone)).date()
        if starts <= today and (ends is None or ends >= today):
            return profile_id
    raise forbidden


async def owns_evidence(auth: Authorized, learner_id: str, entry_ids: list[str]) -> bool:
    if not entry_ids:
        return True
    ids = await auth.ctx.db.scalars(
        select(PortfolioEntry.id)
        .join(
            Portfolio,
            (Portfolio.id == PortfolioEntry.portfolio_id) & (Portfolio.tenant_id == PortfolioEntry.tenant_id),
        )
        .where(
            PortfolioEntry.tenant_id == auth.ctx.tenant.tenant_id,
            Portfolio.learner_id == learner_id,
            PortfolioEntry.id.in_(entry_ids),
        )
    )
    return set(ids) == set(entry_ids)


async def _page[Row: CredentialRow](
    auth: Authorized, paging: PageQuery, statement: Select[Row], model: type[Row]
) -> tuple[list[Row], int]:
    db = auth.ctx.db
    total = await db.scalar(select(func.count()).select_from(statement.subquery()))
    rows = await db.scalars(statement.order_by(model.id).limit(paging.page_size).offset(paging.offset))
    return list(rows), total or 0


async def templates(auth: Authorized, paging: PageQuery) -> Page[CredentialTemplateOut]:
    statement = select(CredentialTemplate).where(CredentialTemplate.tenant_id == auth.ctx.tenant.tenant_id)
    rows, total = await _page(auth, paging, statement, CredentialTemplate)
    return Page.of([CredentialTemplateOut.model_validate(row, from_attributes=True) for row in rows], total, paging)


def _own_learners(auth: Authorized) -> Select[str]:
    return select(Learner.id).where(
        Learner.tenant_id == auth.ctx.tenant.tenant_id, Learner.person_id == auth.ctx.person_id
    )


def _visible(auth: Authorized) -> Select[IssuedCredential]:
    tenant_id = auth.ctx.tenant.tenant_id
    statement = select(IssuedCredential).where(IssuedCredential.tenant_id == tenant_id)
    if auth.grants.has(ISSUE):
        return statement

    linked_minors = (
        select(Learner.id)
        .join(Person, (Person.id == Learner.person_id) & (Person.tenant_id == Learner.tenant_id))
        .join(
            GuardianLink, (GuardianLink.learner_person_id == Person.id) & (GuardianLink.tenant_id == Person.tenant_id)
        )
        .where(
            Learner.tenant_id == tenant_id,
            Person.is_minor.is_(True),
            GuardianLink.guardian_person_id == auth.ctx.person_id,
        )
    )
    hidden = (
        select(CredentialHidden.credential_id)
        .where(
            CredentialHidden.tenant_id == IssuedCredential.tenant_id,
            CredentialHidden.learner_id == IssuedCredential.learner_id,
            CredentialHidden.credential_id == IssuedCredential.id,
        )
        .exists()
    )
    return statement.where(
        or_(
            IssuedCredential.learner_id.in_(_own_learners(auth)),
            and_(IssuedCredential.learner_id.in_(linked_minors), ~hidden),
        )
    )


def _present(row: IssuedCredential, now: datetime) -> IssuedCredentialOut:
    out = IssuedCredentialOut.model_validate(row, from_attributes=True)
    if out.status == "issued" and out.expires_at is not None and out.expires_at <= now:
        return out.model_copy(update={"status": "expired"})
    return out


async def issued(auth: Authorized, paging: PageQuery) -> Page[IssuedCredentialOut]:
    rows, total = await _page(auth, paging, _visible(auth), IssuedCredential)
    now = _now()
    return Page.of([_present(row, now) for row in rows], total, paging)


async def detail(auth: Authorized, credential_id: str) -> IssuedCredentialOut:
    row = await auth.ctx.db.scalar(_visible(auth).where(IssuedCredential.id == credential_id))
    if row is None:
        raise ApiError(404, "not_found", "The credential was not found.")
    return _present(row, _now())


async def hidden(auth: Authorized) -> HiddenCredentialsOut:
    ids = await auth.ctx.db.scalars(
        select(CredentialHidden.credential_id)
        .where(
            CredentialHidden.tenant_id == auth.ctx.tenant.tenant_id,
            CredentialHidden.learner_id.in_(_own_learners(auth)),
        )
        .order_by(CredentialHidden.credential_id)
        .limit(500)
    )
    return HiddenCredentialsOut(credential_ids=list(ids))
