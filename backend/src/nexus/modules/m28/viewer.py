"""Who looks at a home, on which day of the institution and in which currency."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m28.service import DASHBOARDS_READ, first_institution


@dataclass(frozen=True)
class Viewer:
    auth: Authorized
    staff_ids: list[str]
    leader: bool
    now: datetime
    zone: ZoneInfo
    currency: str

    @property
    def today(self) -> date:
        return self.now.astimezone(self.zone).date()


async def viewer_of(auth: Authorized, now: datetime | None = None) -> Viewer:
    staff = await auth.ctx.db.scalars(
        select(RoleProfile.id).where(RoleProfile.person_id == auth.ctx.person_id, RoleProfile.kind == "staff")
    )
    institution = await first_institution(auth)
    return Viewer(
        auth=auth,
        staff_ids=list(staff),
        leader=auth.grants.has(DASHBOARDS_READ),
        now=now or datetime.now(UTC),
        zone=ZoneInfo(institution.time_zone),
        currency=institution.currency,
    )
