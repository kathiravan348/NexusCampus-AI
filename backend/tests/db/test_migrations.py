"""The baseline migration upgrades and downgrades cleanly, and matches the SQLAlchemy models."""

import secrets

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text

from nexus.core import audit_models as _audit  # noqa: F401  (registers the tables)
from nexus.core import rbac_models as _rbac  # noqa: F401
from nexus.core.models import Base
from nexus.modules.m01 import models as _m01  # noqa: F401
from nexus.modules.m02 import models as _m02  # noqa: F401
from nexus.modules.m03 import models as _m03  # noqa: F401
from nexus.modules.m04 import models as _m04  # noqa: F401
from nexus.modules.m05 import models as _m05  # noqa: F401
from nexus.modules.m06 import models as _m06  # noqa: F401
from nexus.modules.m07 import models as _m07  # noqa: F401
from nexus.modules.m10 import models as _m10  # noqa: F401
from nexus.modules.m11 import models as _m11  # noqa: F401
from nexus.modules.m83 import models as _m83  # noqa: F401
from nexus.modules.m84 import models as _m84  # noqa: F401
from tests.db.conftest import (
    DbUrls,
    create_test_database,
    downgrade,
    drop_test_database,
    migrate,
)

TENANCY = {"tenants", "groups", "institutions", "campuses", "academic_calendars"}


def test_upgrade_head_and_downgrade_base_on_an_empty_database(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    owner_url, app_password = create_test_database(name)
    try:
        migrate(owner_url, app_password)
        engine = create_engine(owner_url)
        assert set(inspect(engine).get_table_names()) >= TENANCY
        engine.dispose()
        downgrade(owner_url, app_password)
        engine = create_engine(owner_url)
        assert set(inspect(engine).get_table_names()) <= {"alembic_version"}
        engine.dispose()
        migrate(owner_url, app_password)  # and up again
    finally:
        drop_test_database(name)


def test_an_upgrade_adds_cameras_to_our_full_plan_only(postgres: None) -> None:
    """NEX-865: a plan made by somebody else stays as it is, and no school gets the module switched on."""
    name = f"nexus_test_{secrets.token_hex(4)}"
    owner_url, app_password = create_test_database(name)
    engine = create_engine(owner_url)
    plans = text("SELECT id, modules FROM plans ORDER BY id")
    try:
        migrate(owner_url, app_password, "0201_learner_leave")
        with engine.begin() as conn:
            for plan, code in (("pln-enterprise", "enterprise"), ("pln-own", "own")):
                conn.execute(
                    text(
                        "INSERT INTO plans (id, code, name_key, modules, ai_credits_per_month) "
                        "VALUES (:id, :code, 'm05.plan.enterprise', '{M80,M91}', 0)"
                    ),
                    {"id": plan, "code": code},
                )
        before = {"pln-enterprise": ["M80", "M91"], "pln-own": ["M80", "M91"]}
        migrate(owner_url, app_password)
        with engine.connect() as conn:
            assert dict(conn.execute(plans).tuples().all()) == before | {"pln-enterprise": ["M80", "M91", "M92"]}
            assert conn.scalar(text("SELECT count(*) FROM entitlements WHERE module_id = 'M92'")) == 0
        downgrade(owner_url, app_password, "0201_learner_leave")
        with engine.connect() as conn:
            assert dict(conn.execute(plans).tuples().all()) == before
            assert conn.scalar(text("SELECT count(*) FROM permissions WHERE module_id = 'M92'")) == 0
    finally:
        engine.dispose()
        drop_test_database(name)


def test_models_match_the_migrated_schema(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
    finally:
        engine.dispose()
    assert diff == []
