"""An empty installation: migrations and the release step only, no demo records (NEX-818)."""

import asyncio
import secrets
from collections.abc import Iterator

import pytest
from sqlalchemy.engine import make_url

from nexus.provisioning.roles import sync_system_roles
from tests.db.conftest import DbUrls, create_test_database, drop_test_database, migrate


@pytest.fixture(scope="module")
def test_db(postgres: None) -> Iterator[DbUrls]:
    name = f"nexus_first_{secrets.token_hex(4)}"
    owner_url, app_password = create_test_database(name)
    try:
        migrate(owner_url, app_password)
        asyncio.run(sync_system_roles(owner_url), loop_factory=asyncio.SelectorEventLoop)  # as every install does
        app_url = make_url(owner_url).set(username="nexus_app", password=app_password)
        yield DbUrls(owner_url=owner_url, app_url=app_url.render_as_string(hide_password=False))
    finally:
        drop_test_database(name)
