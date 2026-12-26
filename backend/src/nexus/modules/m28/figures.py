"""The first figures of each role (NEX-853, D342): sums and shares only, at the places of the module's read right.

A home is one block of figures. A leader gets the leader home; other staff get every home that fits their work.
"""

from collections.abc import Container, Sequence
from datetime import datetime
from typing import Any

from nexus.core.entitlements import enabled_modules
from nexus.core.permissions import Authorized
from nexus.modules.m28.home_leader import LEADER
from nexus.modules.m28.home_movement import GATE, TRANSPORT
from nexus.modules.m28.home_office import ACCOUNTS
from nexus.modules.m28.home_parts import Figure, Series
from nexus.modules.m28.home_teacher import TEACHER
from nexus.modules.m28.schemas import FigureSeriesOut, FiguresOut
from nexus.modules.m28.viewer import Viewer, viewer_of

HOMES = (LEADER, TEACHER, ACCOUNTS, TRANSPORT, GATE)


def may_open(v: Viewer, on: Container[str], source: Figure | Series) -> bool:
    return source.module in on and v.auth.grants.has(source.right)


def shape(v: Viewer, source: Figure | Series) -> dict[str, Any]:
    currency = v.currency if source.unit == "minor_units" else None
    link = {"href": source.href} if isinstance(source, Figure) else {}
    return {"code": source.code, "module_id": source.module, "unit": source.unit, "currency": currency} | link


async def block(v: Viewer, on: Container[str], figures: Sequence[Figure], series: Sequence[Series]) -> dict[str, Any]:
    """The figures and series that this person may open, of the modules in `on`."""
    shown = []
    for source in (row for row in figures if may_open(v, on, row)):
        found = await source.find(v, source.right)
        if found is not None:
            shown.append(shape(v, source) | vars(found))
    lines = []
    for line in (row for row in series if may_open(v, on, row)):
        points = [{"on": day, "value": value} for day, value in await line.find(v, line.right)]
        if points:
            lines.append(FigureSeriesOut.model_validate(shape(v, line) | {"points": points}))
    return {"figures": shown, "series": lines}


async def role_figures(auth: Authorized, now: datetime | None = None) -> FiguresOut:
    v = await viewer_of(auth, now)
    on = await enabled_modules(auth.ctx.db, auth.ctx.tenant.tenant_id)
    homes = []
    for home in HOMES if v.staff_ids or v.leader else ():
        if not await home.fits(v):
            continue
        found = await block(v, on, home.figures, home.series)
        if found["figures"]:
            homes.append({"home": home.code} | found)
    return FiguresOut.model_validate({"homes": homes, "generated_at": v.now})
