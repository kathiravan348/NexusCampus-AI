"""M67 scoped reads and contract mapping."""

from sqlalchemy import Select, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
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
from nexus.modules.m67.schemas import DriveOut, GuidanceOut, PlacementFileOut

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
    try:
        plain = {}
        for field, limit in (("notes", 2000), ("next_step", 300)):
            sealed = getattr(row, field)
            value = (
                None
                if sealed is None
                else await cipher.decrypt(key_name(row.tenant_id, "field_health"), f"guidance_sessions.{field}", sealed)
            )
            if value is not None and (
                not value or value.strip(JS_WHITESPACE) != value or len(value.encode("utf-16-le")) > limit * 2
            ):
                raise ValueError("Invalid sealed field")
            plain[field] = value
        return GuidanceOut.model_validate({**values(row, GuidanceOut, "notes", "next_step"), **plain})
    except (FieldUnreadable, KeyDestroyed, ValueError):
        raise ApiError(500, "internal", "Could not read the guidance session.") from None


def file_out(row: PlacementFile) -> PlacementFileOut:
    return PlacementFileOut.model_validate(
        {
            **values(row, PlacementFileOut, "uploaded_by_profile_id"),
            "uploaded_by_profile_id": row.uploaded_by_learner_id or row.uploaded_by_staff_profile_id,
        }
    )
