"""M67 scoped reads and contract mapping."""

import json

from sqlalchemy import Select, select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m53.service import profiles
from nexus.modules.m54.service import values
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m67.models import (
    Application,
    Drive,
    Guidance,
    JobMatch,
    Offer,
    PlacementFile,
    Recruiter,
    ResumeReview,
)
from nexus.modules.m67.schemas import DriveOut, GuidanceOut, JobMatchOut, PlacementFileOut, ResumeReviewOut

READ = "m67.placement.read"
MANAGE = "m67.placement.manage"
SUBMIT = "m67.application.submit"
DECIDE = "m67.match.decide"


def own_learners(auth: Authorized) -> Select[str]:
    return select(Learner.id).where(Learner.person_id == auth.ctx.person_id)


async def learner_actor(auth: Authorized) -> str | None:
    return await auth.ctx.db.scalar(own_learners(auth).order_by(Learner.id).limit(1))


async def staff_actor(auth: Authorized) -> str | None:
    return next((p.id for p in await profiles(auth) if p.kind == "staff"), None)


async def row_of[Row: (Recruiter, Drive, Application, Offer, Guidance, JobMatch, ResumeReview, PlacementFile, Learner)](
    auth: Authorized, model: type[Row], row_id: str
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    row = await auth.ctx.db.scalar(select(model).where(model.id == row_id))
    if row is None:
        raise not_found()
    return row


async def drive_out(auth: Authorized, row: Drive) -> DriveOut:
    return DriveOut.model_validate(
        {
            **values(row, DriveOut, "eligibility"),
            "eligibility": {
                "programmeIds": row.eligible_programme_ids,
                "minGradePointBps": row.min_grade_point_bps,
                "graduationYears": row.graduation_years,
                "maxActiveBacklogs": row.max_active_backlogs,
            },
        }
    )


async def guidance_out(auth: Authorized, row: Guidance, cipher: FieldCipher) -> GuidanceOut:
    plain = {}
    for field, limit in (("topic", 120), ("notes", 2000), ("next_step", 300)):
        plain[field] = await reveal_text(
            cipher, row.tenant_id, f"guidance_sessions.{field}", getattr(row, field), limit, purpose="field_health"
        )
    return GuidanceOut.model_validate({**values(row, GuidanceOut, "topic", "notes", "next_step"), **plain})


def file_out(row: PlacementFile) -> PlacementFileOut:
    return PlacementFileOut.model_validate(
        {
            **values(row, PlacementFileOut, "uploaded_by_profile_id"),
            "uploaded_by_profile_id": row.uploaded_by_learner_id or row.uploaded_by_staff_profile_id,
        }
    )


async def seal_text(cipher: FieldCipher, tenant: str, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


def valid_text(value: object, limit: int) -> bool:
    return (
        isinstance(value, str)
        and bool(value)
        and value.strip(JS_WHITESPACE) == value
        and len(value.encode("utf-16-le")) <= limit * 2
    )


async def reveal_text(
    cipher: FieldCipher, tenant: str, field: str, sealed: str | None, limit: int, *, purpose: str = "tenant_data"
) -> str | None:
    if sealed is None:
        return None
    try:
        plain = await cipher.decrypt(key_name(tenant, purpose), field, sealed)
        return plain if valid_text(plain, limit) else None
    except (KeyDestroyed, FieldUnreadable, ValueError):
        return None


async def reveal_reasons(cipher: FieldCipher, tenant: str, field: str, sealed: str) -> list[str] | None:
    try:
        plain = await cipher.decrypt(key_name(tenant, "tenant_data"), field, sealed)
        reasons = json.loads(plain)
        if isinstance(reasons, list) and 1 <= len(reasons) <= 5 and all(valid_text(reason, 300) for reason in reasons):
            return [str(reason) for reason in reasons]
    except (KeyDestroyed, FieldUnreadable, ValueError):
        pass
    return None


async def resume_out(row: ResumeReview, cipher: FieldCipher) -> ResumeReviewOut:
    return ResumeReviewOut.model_validate(
        {
            **values(row, ResumeReviewOut, "reasons", "ai_generated"),
            "ai_generated": True,
            "reasons": await reveal_reasons(cipher, row.tenant_id, "resume_reviews.reasons", row.reasons),
        }
    )


async def match_out(row: JobMatch, cipher: FieldCipher) -> JobMatchOut:
    return JobMatchOut.model_validate(
        {
            **values(row, JobMatchOut, "reasons", "ai_generated"),
            "ai_generated": True,
            "reasons": await reveal_reasons(cipher, row.tenant_id, "job_matches.reasons", row.reasons),
        }
    )
