"""Class sizes and open balances to compare with the old system (NEX-809). Totals only: no names, nothing stored."""

from sqlalchemy import String, func, literal_column, select

from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m02.service import not_found
from nexus.modules.m09.schemas import ClassTotals, CurrencyBalance, ImportComparisonOut
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m18.models import FeeInvoice

IMPORT, FEES = "m09.import.manage", "m18.fees.read"


async def _fees_shown(auth: Authorized, institution_id: str) -> bool:
    if not await allowed_at(auth, FEES, institution_id, None):
        return False
    try:
        await ensure_module_enabled(auth.ctx.db, auth.ctx.tenant.tenant_id, "M18")
    except ApiError:
        return False
    return True


async def compare(auth: Authorized, profile_id: str, year_id: str) -> ImportComparisonOut:
    db = auth.ctx.db
    profile = await db.get_one(RoleProfile, profile_id)
    year = await db.get(AcademicCalendar, year_id)
    if year is None or year.institution_id != profile.institution_id:
        raise not_found()
    institution = year.institution_id
    groups = (
        await db.scalars(
            select(ClassGroup)
            .where(
                ClassGroup.academic_year_id == year.id,
                in_places(auth, IMPORT, ClassGroup.institution_id, ClassGroup.campus_id),
            )
            .order_by(ClassGroup.code, ClassGroup.id)
        )
    ).all()
    placed = (
        select(Enrolment.class_group_id, Enrolment.learner_id)
        .where(Enrolment.class_group_id.in_([row.id for row in groups]), Enrolment.status == "active")
        .distinct()
        .subquery()
    )
    sizes = {
        row.class_group_id: row.learners
        for row in await db.execute(
            select(placed.c.class_group_id, func.count().label("learners")).group_by(placed.c.class_group_id)
        )
    }
    mine = (
        Learner.institution_id == institution,
        in_places(auth, IMPORT, Learner.institution_id, Learner.campus_id),
    )
    # A learner in two classes counts in both, but what the learner owes counts once: in the first class by code.
    first = (
        select(placed.c.learner_id, placed.c.class_group_id)
        .join(ClassGroup, ClassGroup.id == placed.c.class_group_id)
        .distinct(placed.c.learner_id)
        .order_by(placed.c.learner_id, ClassGroup.code, ClassGroup.id)
        .subquery()
    )
    without = await db.scalar(
        select(func.count())
        .select_from(Learner)
        .outerjoin(first, first.c.learner_id == Learner.id)
        .where(*mine, Learner.status.in_(("enrolled", "on_leave")), first.c.learner_id.is_(None))
    )
    balances: dict[str | None, list[CurrencyBalance]] = {}
    shown = await _fees_shown(auth, institution)
    if shown:
        group = func.coalesce(first.c.class_group_id, literal_column("NULL", String)).label("group")
        owed = func.sum(FeeInvoice.total - FeeInvoice.paid).label("owed")
        for row in await db.execute(
            select(group, FeeInvoice.currency, owed)
            .select_from(FeeInvoice)
            .join(Learner, Learner.id == FeeInvoice.learner_id)
            .outerjoin(first, first.c.learner_id == Learner.id)
            .where(*mine, FeeInvoice.status.in_(("issued", "part_paid")))
            .group_by(group, FeeInvoice.currency)
            .order_by(FeeInvoice.currency)
        ):
            balances.setdefault(row.group, []).append(CurrencyBalance(currency=row.currency, amount=int(row.owed)))
    classes = [
        ClassTotals(
            class_group_id=row.id,
            code=row.code,
            name=row.name,
            learners=sizes.get(row.id, 0),
            balances=balances.get(row.id, []),
        )
        for row in groups
    ]
    rest = balances.get(None, [])
    if without or rest:
        classes.append(
            ClassTotals(class_group_id=None, code=None, name=None, learners=int(without or 0), balances=rest)
        )
    return ImportComparisonOut(academic_year_id=year.id, balances_shown=shown, classes=classes)
