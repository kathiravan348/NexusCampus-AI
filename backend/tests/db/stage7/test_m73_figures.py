"""Group figures are totals of real records, and small groups of people stay hidden (NEX-686, D286)."""

import asyncio
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m73.figures import Cell, Scope, compute_all, roll_up
from nexus.settings import Settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import TENANT, owner, read
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak


def _cell(people: int) -> Cell:
    return Cell(people, people, 1)


def test_small_cells_cannot_be_worked_out() -> None:
    campuses = {"a": ["a1", "a2", "a3"], "b": ["b1"]}
    facts: dict[Scope, Cell] = {
        ("a", "a1"): _cell(3),
        ("a", "a2"): _cell(40),
        ("a", "a3"): _cell(60),
        ("b", "b1"): _cell(9),
    }
    cells = roll_up(facts, campuses)
    hidden = {scope for scope, cell in cells.items() if cell.hidden}
    # Total less the other two would give the 3 away, so the next smallest is hidden as well.
    assert hidden == {("a", "a1"), ("a", "a2")}
    assert cells[(None, None)].top == 112
    # A hidden institution hides its campuses; the one other institution is hidden with it.
    cells = roll_up({("a", "a1"): _cell(30), ("b", "b1"): _cell(4)}, campuses)
    assert {scope for scope, cell in cells.items() if cell.hidden} == {
        ("a", None),
        ("a", "a1"),
        ("b", None),
        ("b", "b1"),
    }
    # People without a campus count as a cell, although none is shown for them.
    cells = roll_up({("b", None): _cell(2), ("b", "b1"): _cell(30)}, campuses)
    assert cells[("b", "b1")].hidden and not cells[("b", None)].hidden
    assert not any(cell.hidden for cell in roll_up({}, campuses).values())


def _compute(test_db: DbUrls) -> int:
    async def run() -> int:
        engine = create_async_engine(test_db.app_url)
        try:
            settings = Settings(environment="test", region="in", database_url=test_db.app_url)  # type: ignore[arg-type]
            return await compute_all(async_sessionmaker(engine, expire_on_commit=False), settings, datetime.now(UTC))
        finally:
            await engine.dispose()

    return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


def test_figures_from_real_records(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls) -> None:
    owner(client, kc)
    assert _compute(test_db) > 0
    rows = read(client, "group-kpis?code=enrolment&pageSize=100")
    assert [(row["value"], row["suppressed"]) for row in rows] == [(None, False)] * 4  # nobody is enrolled
    with stage7_db.begin() as conn:
        for number in range(12):
            campus = "cmp-rv-north" if number < 6 else "cmp-rv-south"
            conn.execute(
                text("""
                    INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id,
                        learner_number, admission_date, status, custom_fields, retention_state)
                    SELECT :id, tenant_id, institution_id, :campus, person_id, id, :id, '2026-01-15', 'enrolled',
                        '{}', 'active' FROM role_profiles WHERE tenant_id = :t AND kind = 'learner' ORDER BY id
                        LIMIT 1 OFFSET :n
                """),
                {"id": f"figure-{number}", "campus": campus, "t": TENANT, "n": number % 4},
            )
    try:
        _compute(test_db)
        rows = read(client, "group-kpis?code=enrolment&pageSize=100")
        assert [(row["institutionId"], row["campusId"], row["value"]) for row in rows] == [
            (None, None, 12),
            ("ins-rv", None, 12),
            ("ins-rv", "cmp-rv-north", 6),
            ("ins-rv", "cmp-rv-south", 6),
        ]
        assert len(read(client, "group-kpis?campusId=cmp-rv-north&pageSize=100")) == 7
        assert read(client, "group-kpis?campusId=cmp-nb-main", 404) == "not_found"
        # Nobody is employed in this database, so there is no ratio.
        ratio = read(client, "group-kpis?code=learner_staff_ratio")
        assert all(row["value"] is None for row in ratio)
    finally:
        with stage7_db.begin() as conn:
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'figure-%'"))
