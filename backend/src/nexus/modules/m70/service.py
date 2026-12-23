"""M70 tenant-scoped reads."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m54.service import values
from nexus.modules.m67.service import staff_actor as staff_actor
from nexus.modules.m70.models import Alumnus, Campaign, Donation, Draft, Event, Fund, Segment
from nexus.modules.m70.outreach_schemas import SegmentOut
from nexus.modules.m70.schemas import AlumnusOut

READ = "m70.alumni.read"
MANAGE = "m70.alumni.manage"
GIVING = "m70.donation.manage"


async def row_of[Row: (Alumnus, Campaign, Donation, Draft, Event, Fund, Segment, Learner, Person)](
    auth: Authorized, model: type[Row], row_id: str
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    row = await auth.ctx.db.scalar(select(model).where(model.id == row_id))
    if row is None:
        raise not_found()
    return row


def alumnus_out(row: Alumnus) -> AlumnusOut:
    return AlumnusOut.model_validate(
        {
            **values(row, AlumnusOut, "email", "phone"),
            "email": row.email if row.consent_to_contact else None,
            "phone": row.phone if row.consent_to_contact else None,
        }
    )


def consenting() -> Select[str]:
    return select(Alumnus.id).where(Alumnus.status == "active", Alumnus.consent_to_contact.is_(True))


async def segment_out(auth: Authorized, row: Segment) -> SegmentOut:
    ids = set(await auth.ctx.db.scalars(consenting().where(Alumnus.id.in_(row.alumnus_ids))))
    return SegmentOut.model_validate(
        {
            **values(row, SegmentOut, "alumnus_ids", "ai_generated"),
            "alumnus_ids": [member for member in row.alumnus_ids if member in ids],
        }
    )
