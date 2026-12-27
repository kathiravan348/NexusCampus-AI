"""Stage 7 database tests: signed in as the owner of the Riverside group, with every row removed afterwards."""

from collections.abc import Iterator, Mapping
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TENANT = "ten-rv"
OTHER = "ten-nb"
GROUP = "grp-rv"
SCHOOL = "ins-rv"
# Children first. Each Stage 7 module adds its tables.
TABLES = (
    "camera_incident_checks",
    "camera_viewings",
    "camera_viewers",
    "camera_classroom_rules",
    "camera_problems",
    "cameras",
    "camera_recorders",
    "esg_report_drafts",
    "esg_carbon_reports",
    "esg_emission_factors",
    "esg_resource_records",
    "vehicle_trackers",
    "iot_energy_suggestions",
    "iot_energy_meters",
    "iot_access_events",
    "iot_readings",
    "iot_device_identities",
    "iot_devices",
    "edge_passes",
    "edge_sync_conflicts",
    "edge_health",
    "edge_enrolments",
    "edge_nodes",
    "mobile_app_releases",
    "mobile_app_builds",
    "mobile_app_listings",
    "mobile_app_signing_keys",
    "mobile_app_profiles",
    "mobile_app_files",
    "website_page_drafts",
    "website_pages",
    "websites",
    "extension_installs",
    "extension_reviews",
    "extension_packages",
    "extension_versions",
    "marketplace_extensions",
    "lti_scores",
    "lti_line_items",
    "lti_tools",
    "webhook_deliveries",
    "webhook_subscriptions",
    "api_clients",
    "integration_sync_jobs",
    "integration_field_mappings",
    "integration_mapping_suggestions",
    "integration_connections",
    "report_drafts",
    "report_dashboards",
    "report_schedules",
    "report_runs",
    "report_definitions",
    "comparison_suggestions",
    "royalty_statements",
    "franchise_agreements",
    "setting_overrides",
    "group_settings",
    "catalogue_adoptions",
    "group_catalogue_items",
    "group_kpi_values",
)


@pytest.fixture
def stage7_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        region = conn.scalar(text("SELECT region FROM tenants WHERE id = :t"), {"t": TENANT})
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = :t"), {"t": TENANT})
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER USER"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER USER"))
            conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id = :t"), {"t": TENANT})
            conn.execute(text("UPDATE tenants SET region = :r WHERE id = :t"), {"t": TENANT, "r": region})
        engine.dispose()


def owner(client: TestClient, kc: FakeKeycloak) -> None:
    person(client, kc, "helen.carter@riverside.example.edu")


def person(client: TestClient, kc: FakeKeycloak, email: str) -> None:
    sign_in(client, kc, organization=[TENANT], email=email, sub=f"kc-{email}")
    assert client.cookies.get(CSRF_COOKIE)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]


def send(client: TestClient, method: str, path: str, body: Mapping[str, object] | None, expected: int) -> Any:
    response = client.request(method, API + path, json=body, headers={"Idempotency-Key": str(uuid4())})
    assert response.status_code == expected, response.text
    return response.json()


def read(client: TestClient, path: str, expected: int = 200) -> Any:
    response = client.get(API + path)
    assert response.status_code == expected, response.text
    return response.json()["items"] if expected == 200 else response.json()["error"]["code"]


def insert(conn: Connection, table: str, **values: object) -> None:
    columns = ", ".join(values)
    marks = ", ".join(f":{name}" for name in values)
    conn.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({marks})"), values)  # noqa: S608


def staff_of(conn: Connection, email: str = "helen.carter@riverside.example.edu") -> str:
    found = conn.scalar(
        text(
            "SELECT r.id FROM role_profiles r JOIN users u ON u.person_id = r.person_id "
            "WHERE u.email = :e AND r.kind = 'staff' AND r.status = 'active'"
        ),
        {"e": email},
    )
    assert isinstance(found, str)
    return found


def audited(conn: Connection, target: str) -> list[str]:
    """Field names of the newest audit entry about `target`."""
    row = conn.execute(
        text("SELECT changes FROM audit_events WHERE target_id = :t ORDER BY seq DESC LIMIT 1"), {"t": target}
    ).one()
    return [change["field"] for change in row[0]]
