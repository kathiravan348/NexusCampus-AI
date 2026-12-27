"""The demo generator against a real database (NEX-888): every row passes the rules of its table, protected fields are
sealed, and one institution is replaced without touching another."""

from collections.abc import Mapping
from datetime import date
from importlib import import_module
from pathlib import Path

import pytest
from sqlalchemy import Connection, create_engine, text

import nexus.modules
from nexus.core.models import Base
from nexus.core.vault import FakeVault
from nexus.demo import attendance, books
from nexus.demo.calendar import add_months
from nexus.demo.load import create, remove
from nexus.demo.matric import MATRIC
from nexus.settings import Settings
from tests.db.conftest import DbUrls

TODAY = date(2026, 12, 28)
T = {"t": MATRIC.tenant_id}


@pytest.fixture(autouse=True)
def short_history(monkeypatch: pytest.MonkeyPatch) -> None:
    """Two months of roll calls instead of 24: the rows are of the same kind, and there are a tenth of them."""
    monkeypatch.setattr(attendance, "MONTHS", 2)
    # The accounts keep their two years, so closed ones are among them.
    monkeypatch.setattr(books, "since", lambda years, today: add_months(today, -24))


#: These fill while the product is used: devices, AI requests, own home pages, the copy of the public trust page, keys.
FILLED_BY_USE = {"M10", "M11", "M28", "M82", "M83", "M84"}


def _empty_modules(counts: Mapping[str, int], modules: set[str]) -> set[str]:
    """Modules with tables of their own, of which not one has a row."""
    folder = Path(nexus.modules.__path__[0])
    for file in folder.glob("m*/models.py"):
        import_module(f"nexus.modules.{file.parent.name}.models")
    tables: dict[str, set[str]] = {}
    for mapper in Base.registry.mappers:
        parts = mapper.class_.__module__.split(".")
        if parts[:2] == ["nexus", "modules"]:
            tables.setdefault(parts[2].upper(), set()).add(mapper.class_.__tablename__)
    return {module for module, names in tables.items() if module in modules and not any(counts.get(x) for x in names)}


def _others(conn: Connection) -> list[tuple[str, int]]:
    names = ("people", "learners", "enrolments", "entitlements", "audit_events")
    return [
        (name, conn.scalar(text(f"SELECT count(*) FROM {name} WHERE tenant_id <> :t"), T) or 0)  # noqa: S608
        for name in names
    ]


def test_matric_is_written_replaced_and_removed(test_db: DbUrls) -> None:
    engine, settings, vault = create_engine(test_db.owner_url), Settings(), FakeVault()
    try:
        with engine.connect() as conn:
            others = _others(conn)
        counts = create(settings, MATRIC, TODAY, url=test_db.owner_url, vault=vault)
        assert counts["enrolments"] == 4800
        with engine.begin() as conn:
            flags = conn.scalars(text("SELECT health_flags FROM learners WHERE tenant_id = :t"), T).all()
            assert 0 < sum(flag is not None for flag in flags) < 200
            assert all(flag is None or flag.startswith("v1:") for flag in flags)
            assert conn.scalar(text("SELECT live_at IS NOT NULL FROM institutions WHERE tenant_id = :t"), T)
            on = conn.scalars(text("SELECT module_id FROM entitlements WHERE tenant_id = :t AND enabled"), T)
            unmarked = conn.scalar(
                text(
                    "SELECT count(*) FROM attendance_sessions s "
                    "JOIN enrolments e ON e.class_group_id = s.class_group_id "
                    "LEFT JOIN attendance_marks m ON m.session_id = s.id AND m.learner_id = e.learner_id "
                    "WHERE s.tenant_id = :t AND m.id IS NULL"
                ),
                T,
            )
            assert unmarked == 0 and counts["attendance_marks"] > 50_000
            away = conn.scalar(
                text("SELECT count(*) FROM attendance_marks WHERE tenant_id = :t AND status <> 'present'"), T
            )
            assert 0.03 < (away or 0) / counts["attendance_marks"] < 0.12
            reasons = conn.scalars(text("SELECT reason FROM leave_requests WHERE tenant_id = :t"), T).all()
            assert reasons and all(reason.startswith("v1:") for reason in reasons)
            for table, column in (
                ("thread_messages", "body"),
                ("report_cards", "overall_remark"),
                ("assignment_submissions", "text"),
                ("submission_feedback", "comment"),
                ("revaluation_requests", "reason"),
                ("meeting_bookings", "note"),
                ("staff_observations", "comments"),
                ("clinic_visits", "complaint"),
                ("allergies", "allergen"),
                ("behaviour_incidents", "narrative"),
                ("counselling_sessions", "notes"),
                ("safeguarding_chronology_entries", "text"),
                ("crisis_log_entries", "text"),
                ("support_goals", "statement"),
                ("observations", "text"),
                ("portfolio_entries", "reflection"),
                ("interventions", "plan"),
                ("service_requests", "body"),
                ("aid_applications", "statement"),
                ("aid_means_tests", "annual_household_income"),
            ):
                plain = f"SELECT count(*) FILTER (WHERE {column} NOT LIKE 'v1:%') FROM {table} WHERE tenant_id = :t"  # noqa: S608
                assert counts[table] and conn.scalar(text(plain), T) == 0
            for table in (
                "journal_entries",
                "stock_movements",
                "vendor_invoices",
                "maintenance_tickets",
                "payslips",
                "statutory_filings",
                "staff_clock_events",
                "offers",
                "staff_certifications",
                "loans",
                "wallet_entries",
                "visitor_passes",
                "trip_consents",
                "applications",
                "issued_documents",
                "promotion_decisions",
                "donations",
                "content_items",
                "test_attempts",
                "consents",
                "esg_carbon_reports",
                "website_pages",
            ):
                assert counts[table], table
            closed = "SELECT count(*) FROM financial_years WHERE tenant_id = :t AND status = 'closed'"
            assert conn.scalar(text(closed), T) == 2
            assert {"M13", "M17", "M18"} <= (modules := set(on.all())) and not modules & MATRIC.without
            assert _empty_modules(counts, modules) <= FILLED_BY_USE
            conn.execute(text("UPDATE people SET legal_name = 'Changed' WHERE id = 'per-mat-00001'"))
        create(settings, MATRIC, TODAY, url=test_db.owner_url, vault=vault)
        with engine.connect() as conn:
            assert conn.scalar(text("SELECT legal_name FROM people WHERE id = 'per-mat-00001'")) != "Changed"
            assert conn.scalar(text("SELECT count(*) FROM learners WHERE tenant_id = :t"), T) == counts["learners"]
            assert _others(conn) == others
    finally:
        with engine.begin() as conn:
            remove(conn, MATRIC.tenant_id)
            assert conn.scalar(text("SELECT count(*) FROM people WHERE tenant_id = :t"), T) == 0
        engine.dispose()


def test_the_app_role_sees_the_demo_only_inside_its_tenant(test_db: DbUrls) -> None:
    owner, app = create_engine(test_db.owner_url), create_engine(test_db.app_url)
    try:
        create(Settings(), MATRIC, TODAY, url=test_db.owner_url, vault=FakeVault())
        with app.begin() as conn:
            assert conn.scalar(text("SELECT count(*) FROM people WHERE id LIKE 'per-mat-%'")) == 0
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), T)
            assert (conn.scalar(text("SELECT count(*) FROM people")) or 0) > 5000
        with pytest.raises(Exception, match="permission denied"), app.begin() as conn:
            remove(conn, MATRIC.tenant_id)
    finally:
        with owner.begin() as conn:
            remove(conn, MATRIC.tenant_id)
        owner.dispose()
        app.dispose()
