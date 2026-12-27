"""Rights and roles begin and end with the day at the school, not in UTC (NEX-885, D352)."""

import re
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import literal, null, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

import nexus
from nexus.core.permissions import load_grants
from nexus.core.school_day import day_at, day_at_sql, school_day
from nexus.core.tenancy import TenantContext, bind_tenant
from tests.db.conftest import DbUrls

EVENING, NIGHT = datetime(2026, 12, 26, 18, 0, tzinfo=UTC), datetime(2026, 12, 26, 19, 0, tzinfo=UTC)
#: Files where the UTC day is right: nobody's right depends on it, or it is no day of a school.
UTC_IS_RIGHT = {
    "modules/m02/granting.py",  # looks a day further back on purpose
    "modules/m09/preview.py",  # a date of birth in the future is refused
    "modules/m82/router.py",  # certificates of the provider
    "core/checkpoints.py",  # signing the audit log
}


@pytest.fixture
async def session(test_db: DbUrls) -> AsyncIterator[AsyncSession]:
    """The owner of the tables, in a transaction that is undone."""
    engine = create_async_engine(test_db.owner_url)
    async with AsyncSession(engine) as found:
        yield found
        await found.rollback()
    await engine.dispose()


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("tenant", "user", "assignment"),
    [
        ("ten-ls", "usr-ls-arjun", "ra-ls-arjun-teacher"),  # campus
        ("ten-ls", "usr-ls-sunita", "ra-ls-sunita-guardian"),  # own
        ("ten-ls", "usr-ls-priya", "ra-ls-priya-owner"),  # institution
    ],
)
async def test_a_right_ends_at_midnight_in_india(
    session: AsyncSession, tenant: str, user: str, assignment: str
) -> None:
    await bind_tenant(session, TenantContext(tenant))
    await session.execute(
        text("DELETE FROM role_assignments WHERE user_id = :u AND id <> :a"), {"u": user, "a": assignment}
    )
    change = text("UPDATE role_assignments SET effective_from = :f, effective_to = :t WHERE id = :a")
    await session.execute(change, {"f": "2026-01-15", "t": "2026-12-26", "a": assignment})
    assert (await load_grants(session, user, at=EVENING)).permissions  # 23:30
    assert not (await load_grants(session, user, at=NIGHT)).permissions  # 00:30, still the 26th in UTC
    await session.execute(change, {"f": "2026-12-27", "t": None, "a": assignment})
    assert not (await load_grants(session, user, at=EVENING)).permissions
    assert (await load_grants(session, user, at=NIGHT)).permissions


@pytest.mark.anyio
async def test_a_right_lasts_until_midnight_in_new_york(session: AsyncSession) -> None:
    await bind_tenant(session, TenantContext("ten-nb"))
    user = await session.scalar(
        text("SELECT user_id FROM role_assignments WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1")
    )
    assert user
    await session.execute(
        text("UPDATE role_assignments SET effective_to = '2026-12-26' WHERE user_id = :u"), {"u": user}
    )
    evening = datetime(2026, 12, 27, 3, 0, tzinfo=UTC)  # 22:00 on the 26th
    assert (await load_grants(session, user, at=evening)).permissions
    assert not (await load_grants(session, user, at=evening.replace(hour=6))).permissions


@pytest.mark.anyio
async def test_each_place_has_its_own_day(session: AsyncSession) -> None:
    await bind_tenant(session, TenantContext("ten-rv"))
    # Fourteen hours ahead and eleven behind: these two never share a day.
    ahead, behind = "Pacific/Kiritimati", "Pacific/Pago_Pago"
    await session.execute(text("UPDATE institutions SET time_zone = :z"), {"z": ahead})
    await session.execute(
        text(
            "INSERT INTO institutions SELECT (jsonb_populate_record(i, jsonb_build_object("
            "'id', 'zz-far', 'code', 'ZZFAR', 'time_zone', CAST(:z AS text)))).* FROM institutions i LIMIT 1"
        ),
        {"z": behind},
    )
    here = await session.scalar(text("SELECT id FROM institutions WHERE id <> 'zz-far' ORDER BY id LIMIT 1"))
    assert here
    today = {zone: datetime.now(ZoneInfo(zone)).date() for zone in (ahead, behind)}
    assert await school_day(session, here) == today[ahead]
    assert await school_day(session, "zz-far") == today[behind]
    for place, zone in ((literal("zz-far"), behind), (literal(here), ahead), (null(), ahead)):
        assert await session.scalar(select(day_at(place))) == today[zone]
    for name, zone in (("'zz-far'", behind), ("NULL", ahead)):
        assert await session.scalar(text(f"SELECT {day_at_sql(name)}")) == today[zone]


def test_no_rule_counts_the_utc_day() -> None:
    root = Path(nexus.__file__).parent
    utc = re.compile(r"now\(UTC\)\.date\(\)|date\.today\(\)|\bcurrent_date\b|now\(\)::date", re.IGNORECASE)
    found = {
        path.relative_to(root).as_posix()
        for part in ("core", "modules")
        for path in (root / part).rglob("*.py")
        if utc.search(path.read_text(encoding="utf-8"))
    }
    assert found == UTC_IS_RIGHT
