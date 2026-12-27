"""Stage 7 demo seed (NEX-705, D306): every row arrives once, secrets are useless, a reset clears all of it."""

from collections import Counter
from collections.abc import Iterator
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.vault import Vault
from nexus.seed.demo import load_fixtures, seed
from nexus.seed.stage3 import Sealer
from nexus.seed.stage7 import GLOBAL_TABLES, STAGE7_TABLES, STAGE7_TABLES_CHILD_FIRST, seed_stage7, tenant_rows
from tests.db.conftest import DbUrls
from tests.db.test_seed import _staff_session

TENANTS = ("ten-ls", "ten-rv", "ten-nb", "ten-hm", "ten-ax")


@pytest.fixture
def seeded(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    try:
        seed(test_db.owner_url, reset=True, vault=vault)
        yield engine
    finally:
        client.cookies.clear()
        seed(test_db.owner_url, reset=True)
        with engine.begin() as conn:
            for _, name in reversed(GLOBAL_TABLES):
                conn.execute(text(f"DELETE FROM {name}"))  # noqa: S608
        engine.dispose()


def everything(engine: Engine) -> dict[str, list[str]]:
    with engine.connect() as conn:
        return {
            name: sorted(conn.scalars(text(f"SELECT to_jsonb(t)::text FROM {name} t")))  # noqa: S608
            for name in {name for _, name in (*STAGE7_TABLES, *GLOBAL_TABLES)}
        }


def test_every_row_arrives_once(seeded: Engine, test_db: DbUrls, client: TestClient) -> None:
    data = load_fixtures()["stage7"]
    with seeded.connect() as conn:
        for key, name in STAGE7_TABLES:
            expected = Counter({tenant: len(tenant_rows(data, key, tenant)) for tenant in TENANTS})
            found = Counter(conn.scalars(text(f"SELECT tenant_id FROM {name} WHERE tenant_id IS NOT NULL")))  # noqa: S608
            assert +found == +expected, name
        for key, name in GLOBAL_TABLES[:-1]:
            assert conn.scalar(text(f"SELECT count(*) FROM {name}")) == len(data[key])  # noqa: S608
        assert conn.scalar(text("SELECT count(*) FROM esg_emission_factors WHERE tenant_id IS NULL")) == 18
    before = everything(seeded)
    with seeded.begin() as conn:
        conn.execute(text("UPDATE iot_devices SET name = 'Renamed' WHERE id = (SELECT min(id) FROM iot_devices)"))
    changed = everything(seeded)
    seed(test_db.owner_url, vault=cast(FastAPI, client.app).state.vault)
    assert everything(seeded) == changed  # what somebody did stays
    assert {name for name in before if before[name] != changed[name]} == {"iot_devices"}


def test_no_demo_secret_is_worth_anything(seeded: Engine, test_db: DbUrls, client: TestClient) -> None:
    columns = {"api_clients": "secret_hash", "edge_enrolments": "code_hash", "webhook_subscriptions": "signing_secret"}

    def secrets() -> set[str]:
        with seeded.connect() as conn:
            return {
                value
                for name, column in columns.items()
                for value in conn.scalars(text(f"SELECT {column} FROM {name}"))  # noqa: S608
            }

    first = secrets()
    with seeded.connect() as conn:
        assert len(first) == sum(conn.scalar(text(f"SELECT count(*) FROM {name}")) or 0 for name in columns)  # noqa: S608
        assert set(conn.scalars(text("SELECT left(signing_secret, 3) FROM webhook_subscriptions"))) == {"v1:"}
        assert set(conn.scalars(text("SELECT grants::text FROM api_clients"))) == {"[]"}
        assert set(conn.scalars(text("SELECT grants::text FROM extension_installs"))) == {"[]"}
        assert conn.scalar(text("SELECT count(*) FROM iot_device_identities WHERE private_key IS NOT NULL")) == 0
    seed(test_db.owner_url, reset=True, vault=cast(FastAPI, client.app).state.vault)
    assert not first & secrets()  # random, not made from a name


ROUTES = {
    "group-catalogue-items": "groupCatalogueItems", "group-settings": "groupSettings",
    "franchise-agreements": "franchiseAgreements", "royalty-statements": "royaltyStatements",
    "report-definitions": "reportDefinitions", "report-runs": "reportRuns", "report-dashboards": "dashboards",
    "api-clients": "apiClients", "webhook-subscriptions": "webhookSubscriptions",
    "integration-connections": "integrationConnections", "extension-installs": "extensionInstalls",
    "websites": "websites", "mobile-app-profiles": "mobileAppProfiles", "mobile-app-builds": "mobileAppBuilds",
    "edge-nodes": "edgeNodes", "iot-devices": "iotDevices", "iot-energy-suggestions": "iotSuggestions",
    "esg-resource-records": "esgRecords", "esg-carbon-reports": "esgReports", "esg-report-drafts": "esgReportDrafts",
    "camera-recorders": "cameraRecorders", "cameras": "cameras",
    "camera-problems": "cameraProblems", "camera-viewers": "cameraViewers", "camera-viewings": "cameraViewings",
}  # fmt: skip


def test_the_api_shows_it(seeded: Engine, client: TestClient) -> None:
    data: dict[str, Any] = load_fixtures()["stage7"]
    with seeded.begin() as conn:
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
        client.cookies.set("nexus_session", _staff_session(conn, "ten-rv", "ses-rv-helen-1"))
    for route, key in ROUTES.items():
        response = client.get(f"/api/v1/{route}", params={"pageSize": 100})
        assert response.status_code == 200, (route, response.text)
        shown = {row["id"]: row for row in response.json()["items"]}
        for row in (row for row in data[key] if row["tenantId"] == "ten-rv"):
            got = shown.get(row["id"])
            if got is None:
                assert key in ("reportDefinitions", "reportRuns", "dashboards"), (route, row["id"])  # somebody's own
                continue
            for field, value in row.items():
                same = got[field] == value or str(got[field]).replace("+00:00", "Z") == str(value)
                assert same, (route, row["id"], field, got[field], value)


def test_a_reset_clears_it(seeded: Engine, test_db: DbUrls) -> None:
    seed(test_db.owner_url, reset=True)
    with seeded.connect() as conn:
        for name in STAGE7_TABLES_CHILD_FIRST:
            assert conn.scalar(text(f"SELECT count(*) FROM {name} WHERE tenant_id IS NOT NULL")) == 0, name  # noqa: S608
        triggers = text("SELECT tgname FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal")
        assert list(conn.scalars(triggers)) == []


def test_a_row_of_another_tenant_is_refused(seeded: Engine) -> None:
    row = next(row for row in load_fixtures()["stage7"]["websites"] if row["tenantId"] == "ten-rv")
    sealer = cast(Sealer, None)  # not reached: nothing here is sealed
    with seeded.connect() as conn, pytest.raises(ValueError, match="different tenant"):
        seed_stage7(conn, {"websites": [{**row, "tenantId": "ten-nb"}]}, "ten-nb", sealer)
