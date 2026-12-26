"""The numbers a member of staff chose for their own home (NEX-864, D344)."""

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.entitlements import enabled_modules
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m28.figures import HOMES, block, may_open, shape
from nexus.modules.m28.home_parts import Figure
from nexus.modules.m28.models import HomeView
from nexus.modules.m28.module_figures import DASHBOARDS
from nexus.modules.m28.schemas import MyNumbersIn, MyNumbersOut
from nexus.modules.m28.viewer import Viewer, viewer_of


async def choices(v: Viewer) -> dict[str, Figure]:
    """Every figure this person may open now, in the order of the homes and the modules; none for a family."""
    if not (v.staff_ids or v.leader):
        return {}
    on = await enabled_modules(v.auth.ctx.db, v.auth.ctx.tenant.tenant_id)
    blocks = [home.figures for home in HOMES if await home.fits(v)]
    blocks += [dashboard.figures for dashboard in DASHBOARDS.values()]
    found: dict[str, Figure] = {}
    for figure in (row for figures in blocks for row in figures if may_open(v, on, row)):
        found.setdefault(figure.code, figure)
    return found


async def counted(v: Viewer, open_now: dict[str, Figure], codes: list[str]) -> list[dict[str, Any]]:
    """The chosen figures of `open_now`, in the person's own order."""
    chosen = [open_now[code] for code in codes if code in open_now]
    found = await block(v, {figure.module for figure in chosen}, chosen, ())
    figures: list[dict[str, Any]] = found["figures"]
    return figures


async def own_view(auth: Authorized) -> HomeView | None:
    return await auth.ctx.db.scalar(
        select(HomeView).where(HomeView.user_id == auth.ctx.user_id).execution_options(populate_existing=True)
    )


def _week(v: Viewer, open_now: dict[str, Figure], row: HomeView) -> dict[str, Any] | None:
    """The last summary, without figures that are closed to this person now or no longer chosen."""
    kept = [line for line in row.summary or [] if line["code"] in open_now and line["code"] in row.codes]
    if row.week is None or not kept:
        return None
    blank = {"on": None, "missing": 0}
    figures = [
        shape(v, open_now[line["code"]]) | blank | {"value": line["value"], "previous": line["previous"]}
        for line in kept
    ]
    return {"starts_on": row.week, "figures": figures}


async def my_numbers(auth: Authorized, now: datetime | None = None) -> MyNumbersOut:
    v = await viewer_of(auth, now)
    open_now, row = await choices(v), await own_view(auth)
    codes = [code for code in row.codes if code in open_now] if row else []
    return MyNumbersOut.model_validate(
        {
            "codes": codes,
            "weekly": row is not None and row.weekly and bool(codes),
            "choices": [{"code": code, "module_id": figure.module} for code, figure in open_now.items()],
            "figures": await counted(v, open_now, codes),
            "week": _week(v, open_now, row) if row else None,
            "generated_at": v.now,
        }
    )


async def save_numbers(auth: Authorized, data: MyNumbersIn) -> MyNumbersOut:
    ctx = auth.ctx
    v = await viewer_of(auth)
    if not (v.staff_ids or v.leader):
        raise ApiError(403, "forbidden", "Your role does not allow this.")
    open_now = await choices(v)
    if any(code not in open_now for code in data.codes):
        detail = ApiErrorDetail(path="codes", message="must be figures you may open")
        raise ApiError(400, "invalid_request", "The request is not valid.", [detail])
    before = await own_view(auth)
    # Without the weekly summary, the last one is not kept either.
    keep = {} if data.weekly and before is not None else {"week": None, "summary": None}
    values = {"codes": list(data.codes), "weekly": data.weekly, "updated_at": v.now, **keep}
    statement = insert(HomeView).values(tenant_id=ctx.tenant.tenant_id, user_id=ctx.user_id, **values)
    await ctx.db.execute(statement.on_conflict_do_update(index_elements=["tenant_id", "user_id"], set_=values))
    entry = AuditInput(
        action="m28.homeView.saved",
        actor_kind="user",
        actor_id=ctx.user_id,
        target_type="user",
        target_id=ctx.user_id,
        changes=changes("codes", "weekly"),
    )
    await record_audit(ctx.db, ctx.tenant, entry)
    return await my_numbers(auth, v.now)
