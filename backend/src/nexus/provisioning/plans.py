"""What an institution can use from its first day (D327): the everyday modules and the plans of this release.

An empty installation has no plan and no institution; `nexus-sync-roles` calls `ensure_plans` after the migrations, so
the first institution can be created without demo data. A plan that exists is never changed here.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.modules.m01.profiles import CORE


def _modules(*spans: tuple[int, int]) -> list[str]:
    return [f"M{number:02d}" for first, last in spans for number in range(first, last + 1)]


# The platform and everything a year needs, from admissions to year-end. Always on (DB CHECK `core_always_on`).
ALWAYS_ON = sorted({*CORE, *_modules((8, 9), (12, 28), (84, 84), (86, 86))})
_TEACHING_AND_SERVICES = _modules((10, 11), (29, 50), (52, 64), (74, 79), (82, 82), (85, 85), (88, 88), (91, 91))
_ALL_OPTIONAL = _modules((10, 11), (29, 82), (85, 85), (87, 91))
# id, code, text key, optional modules (off until an administrator switches them on), AI credits, learner limit
PLANS: tuple[tuple[str, str, str, list[str], int, int | None], ...] = (
    ("pln-starter", "starter", "m05.plan.starter", [], 0, 100),
    ("pln-standard", "standard", "m05.plan.standard", _TEACHING_AND_SERVICES, 500, 2000),
    ("pln-enterprise", "enterprise", "m05.plan.enterprise", _ALL_OPTIONAL, 5000, None),
)


async def ensure_plans(session: AsyncSession) -> None:
    """Adds the plans that are missing. Needs the owner connection."""
    for id_, code, name_key, modules, credits, limit in PLANS:
        await session.execute(
            text(
                "INSERT INTO plans (id, code, name_key, modules, ai_credits_per_month, learner_limit) "
                "VALUES (:id, :code, :name, :modules, :credits, :limit) ON CONFLICT DO NOTHING"
            ),
            {"id": id_, "code": code, "name": name_key, "modules": modules, "credits": credits, "limit": limit},
        )


async def apply_always_on(session: AsyncSession, tenant_id: str) -> bool:
    """Adds the everyday modules the bound tenant misses; `True` when any was added. Existing rows stay."""
    added = await session.scalars(
        text(
            "INSERT INTO entitlements (tenant_id, module_id, enabled, source, expires_at) "
            "SELECT :t, code, true, 'core', NULL FROM unnest(CAST(:codes AS varchar[])) AS code "
            "ON CONFLICT (tenant_id, module_id) DO NOTHING RETURNING module_id"
        ),
        {"t": tenant_id, "codes": ALWAYS_ON},
    )
    return bool(added.all())
