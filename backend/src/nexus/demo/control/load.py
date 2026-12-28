"""Fills `nexus_control_demo` (NEX-925): staff, rights, price list and papers of the sample data, and the customers of
the demo in place of the sample customers."""

from datetime import date, timedelta

from sqlalchemy import Connection, text

from nexus.control.seed import ControlFixtures, load_fixtures, seed
from nexus.demo.control import billing, customers, usage
from nexus.demo.control.plans import CUSTOMERS

DATABASE = "nexus_control_demo"
#: Taken over from the sample data; everything that belongs to a sample customer is left out.
KEPT = (
    "version", "staff", "role_permissions", "partners", "catalogue", "releases", "sla_policies", "kb_articles",
    "sub_processors", "certifications", "public_status", "public_certificates", "public_sub_processors",
)  # fmt: skip
CELL = "dep-in-1"


def fixtures(today: date) -> ControlFixtures:
    sample = load_fixtures()
    now = customers.stamp(today - timedelta(1), 23)
    cell = next(row for row in sample.deployments if row["id"] == CELL)
    signal = next(row for row in sample.health_signals if row["deploymentId"] == CELL)
    return ControlFixtures.model_validate(
        {
            **{key: getattr(sample, key) for key in KEPT},
            "deployments": [{**cell, "lastCheckInAt": now, "tenantCount": len(CUSTOMERS)}],
            "health_signals": [{**signal, "at": now}],
            **customers.rows(today),
            **billing.rows(today),
            **usage.rows(today),
        }
    )


def is_empty(conn: Connection) -> bool:
    return not conn.scalar(text("SELECT count(*) FROM accounts"))


def fill(conn: Connection, today: date) -> int:
    """Replaces everything, with all changes made in the demo; the number of customers."""
    if conn.scalar(text("SELECT current_database()")) != DATABASE:
        raise ValueError(f"The demo of Nexus Control writes only to {DATABASE}.")
    named = conn.scalars(
        text("SELECT quote_ident(tablename) FROM pg_tables WHERE schemaname = 'public' AND tablename <> :v"),
        {"v": "control_alembic_version"},
    )
    conn.execute(text(f"TRUNCATE {', '.join(named)}"))
    seed(conn, fixtures(today))
    return len(CUSTOMERS)
