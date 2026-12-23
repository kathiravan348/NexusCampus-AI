"""Who sees which report (D239, D265 to D267): everything follows the viewer's own rights in the source module."""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, or_, select, text
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47.service import forbidden, not_found
from nexus.modules.m53.service import active_profiles, profiles
from nexus.modules.m60.service import tenant_today
from nexus.modules.m74.datasets import Dataset, visible_datasets
from nexus.modules.m74.models import Dashboard, Draft, Report, Schedule, Shape, Shared
from nexus.modules.m74.schemas import (
    Aggregate,
    AudienceOut,
    DashboardOut,
    DatasetFieldOut,
    DatasetOut,
    DraftOut,
    Named,
    ReportShape,
)
from nexus.modules.online import own_row

READ = "m74.reports.read"
MANAGE = "m74.reports.manage"
RUN = "m74.reports.run"
EXPORT = "m74.reports.export"
SCHEDULES = "m74.schedules.manage"
DASHBOARDS = "m74.dashboards.manage"


def dataset_out(row: Dataset) -> DatasetOut:
    return DatasetOut(
        code=row.code,
        module_id=row.module,
        name=row.name,
        permission=row.permission,
        fields=[
            DatasetFieldOut(
                key=field.key, label_key=f"m74.field.{field.key}", type=field.type, sensitivity=field.sensitivity
            )
            for field in row.fields
        ],
    )


def used_fields(row: Shape | ReportShape) -> set[str]:
    names = set(row.columns)
    for part in (row.filters, row.aggregates, row.sort):
        names |= {item["field"] if isinstance(item, dict) else item.field for item in part}
    return names


def can_total(aggregates: list[Aggregate], dataset: Dataset) -> bool:
    """Only numbers can be added up or averaged."""
    return all(
        item.fn not in ("sum", "avg") or dataset.type_of(item.field) in ("integer", "minor_units")
        for item in aggregates
    )


@dataclass(frozen=True)
class Viewer:
    auth: Authorized
    staff_ids: frozenset[str]
    role_ids: frozenset[str]
    datasets: dict[str, Dataset]

    def may_open(self, model: type[Report] | type[Dashboard]) -> ColumnElement[bool]:
        shared: InstrumentedAttribute[list[str]] = model.shared_role_ids
        return or_(model.owner_staff_profile_id.in_(self.staff_ids), shared.overlap(list(self.role_ids)))

    def owns(self, row: Shared) -> bool:
        return row.owner_staff_profile_id in self.staff_ids

    def may_query(self, dataset_code: str, shape: Shape | ReportShape) -> bool:
        dataset = self.datasets.get(dataset_code)
        return dataset is not None and used_fields(shape) <= {field.key for field in dataset.fields}

    async def reports(self) -> dict[str, Report]:
        """Every report the viewer may open now, oldest first."""
        rows = await self.auth.ctx.db.scalars(
            select(Report)
            .where(self.may_open(Report), Report.dataset_code.in_(self.datasets))
            .order_by(Report.created_at, Report.id)
        )
        return {row.id: row for row in rows if self.may_query(row.dataset_code, row)}

    async def report(self, row_id: str, *, own: bool = False) -> Report:
        """One report; 404 when it is not open now, 403 when only its owner may do this."""
        row = await own_row(self.auth, Report, row_id)
        shared = self.role_ids.intersection(row.shared_role_ids)
        if not (self.owns(row) or shared) or not self.may_query(row.dataset_code, row):
            raise not_found()
        if own and not self.owns(row):
            raise forbidden()
        return row

    async def dashboard(self, row_id: str) -> Dashboard:
        row = await own_row(self.auth, Dashboard, row_id)
        if self.owns(row):
            return row
        raise forbidden() if self.role_ids.intersection(row.shared_role_ids) else not_found()

    async def schedule(self, row_id: str) -> Schedule:
        row = await own_row(self.auth, Schedule, row_id)
        await self.report(row.report_id)
        return row

    async def draft(self, row_id: str) -> Draft:
        row = await own_row(self.auth, Draft, row_id)
        if not self.may_query(row.dataset_code, row):
            raise not_found()
        return row


async def viewer_of(auth: Authorized) -> Viewer:
    today = await tenant_today(auth)
    roles = await auth.ctx.db.scalars(
        text(
            "SELECT role_id FROM role_assignments WHERE user_id = :u AND effective_from <= :d "
            "AND (effective_to IS NULL OR effective_to >= :d)"
        ),
        {"u": auth.ctx.user_id, "d": today},
    )
    staff = frozenset(row.id for row in await profiles(auth) if row.kind == "staff")
    return Viewer(auth, staff, frozenset(roles), await visible_datasets(auth))


async def audience(auth: Authorized) -> AudienceOut:
    """Roles that may read reports and staff who work here today: names and ids only (D266)."""
    db = auth.ctx.db
    roles = await db.execute(
        text(
            "SELECT r.id, r.name FROM roles r "
            "JOIN role_permissions p ON p.role_id = r.id AND p.tenant_id = r.tenant_id "
            "WHERE p.permission_code = :p ORDER BY r.name, r.id"
        ),
        {"p": READ},
    )
    staff = (await active_profiles(auth)).where(RoleProfile.kind == "staff").subquery()
    people = await db.execute(
        select(staff.c.id, Person.legal_name)
        .join(Person, Person.id == staff.c.person_id)
        .order_by(Person.legal_name, staff.c.id)
    )
    return AudienceOut(
        roles=[Named(id=row_id, name=name) for row_id, name in roles],
        staff=[Named(id=row_id, name=name) for row_id, name in people],
    )


def dashboard_out(row: Dashboard, report_ids: set[str]) -> DashboardOut:
    """A tile of a report that this person may not open is not shown (D267)."""
    names = (
        "id",
        "tenant_id",
        "owner_staff_profile_id",
        "name",
        "visibility",
        "shared_role_ids",
        "created_at",
        "updated_at",
    )
    return DashboardOut.model_validate(
        {
            **{name: getattr(row, name) for name in names},
            "tiles": [tile for tile in row.tiles if tile["reportId"] in report_ids],
            "embed": {"enabled": bool(row.embed_origins), "allowedOrigins": row.embed_origins},
        }
    )


def draft_out(row: Draft) -> DraftOut:
    data: dict[str, Any] = {name: getattr(row, name) for name in DraftOut.model_fields if name != "draft"}
    shape = {to_camel(name): getattr(row, name) for name in ("columns", "filters", "group_by", "aggregates", "sort")}
    return DraftOut.model_validate({**data, "draft": shape})


def next_run_at(
    frequency: str, weekday: int | None, day_of_month: int | None, time_of_day: str, time_zone: str, now: datetime
) -> datetime:
    """The first time after `now` the schedule is due, in its own time zone, summer time included."""
    zone = ZoneInfo(time_zone)
    hour, minute = (int(part) for part in time_of_day.split(":"))
    day = now.astimezone(zone).replace(hour=hour, minute=minute, second=0, microsecond=0, fold=0)
    # A month has at most 31 days, so the day after that is always enough.
    for step in range(33):
        due = day + timedelta(days=step)
        if weekday is not None and due.isoweekday() % 7 != weekday:
            continue
        if day_of_month is not None and due.day != day_of_month:
            continue
        # The clock is what counts: adding days keeps the wall time, and `astimezone` finds the instant.
        instant = due.astimezone(ZoneInfo("UTC"))
        if instant > now:
            return instant
    raise ValueError(f"a {frequency} schedule is due at least once a month")
