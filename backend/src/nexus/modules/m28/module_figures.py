"""The dashboard of one module (NEX-860, D343): figures and series for staff, under the rules of the first figures."""

from datetime import datetime

from nexus.core.entitlements import enabled_modules
from nexus.core.permissions import Authorized
from nexus.modules.m28.figures import block
from nexus.modules.m28.home_parts import Dashboard
from nexus.modules.m28.module_campus import CAMPUS
from nexus.modules.m28.module_core import CORE
from nexus.modules.m28.module_office import OFFICE
from nexus.modules.m28.module_teaching import TEACHING
from nexus.modules.m28.schemas import ModuleFiguresOut
from nexus.modules.m28.viewer import viewer_of

DASHBOARDS: dict[str, Dashboard] = {**CORE, **TEACHING, **OFFICE, **CAMPUS}
NOTHING = Dashboard(())


async def module_figures(auth: Authorized, module_id: str, now: datetime | None = None) -> ModuleFiguresOut:
    """A module without a dashboard, or one that is off, looks the same as one with nothing to show."""
    v = await viewer_of(auth, now)
    on = await enabled_modules(auth.ctx.db, auth.ctx.tenant.tenant_id)
    ours = DASHBOARDS.get(module_id, NOTHING) if v.staff_ids or v.leader else NOTHING
    found = await block(v, on, ours.figures, ours.series)
    return ModuleFiguresOut.model_validate({"module_id": module_id, "generated_at": v.now} | found)
