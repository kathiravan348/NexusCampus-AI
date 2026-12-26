"""NEX-652: Stage 6 module-only route and personal-data logging gates (V-1, V-4, V-7)."""

import logging
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from nexus.core.permissions import guard_of
from nexus.seed.demo import load_fixtures, seed
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m83.helpers import csrf
from tests.fake_keycloak import FakeKeycloak
from tests.routes import api_routes
from tests.security.test_no_access import _all_dependencies

MODULES = {f"M{n}" for n in (52, 53, 54, 55, 56, 60, 61, 62, 64, 65, 66, 67, 68, 69, 70, 85)}
KNOWN_GAPS: dict[tuple[str, str], str] = {}


@pytest.fixture
def stage6_data(test_db: DbUrls, client: TestClient) -> Iterator[dict[str, Any]]:
    fixtures = load_fixtures()
    try:
        seed(test_db.owner_url, reset=True, vault=cast(FastAPI, client.app).state.vault)
        yield fixtures
    finally:
        client.cookies.clear()
        seed(test_db.owner_url, reset=True)


def _personal_values(fixtures: dict[str, Any]) -> set[str]:
    fields = {
        "legalName",
        "preferredName",
        "email",
        "phone",
        "contactName",
        "contactEmail",
        "supervisorName",
        "supervisorEmail",
        "visitorName",
        "visitorPhone",
        "subjectName",
        "note",
        "notes",
        "complaint",
        "assessment",
        "narrative",
        "description",
        "instructions",
        "text",
        "comments",
        "learning",
        "tasks",
        "supervisorComment",
        "topic",
        "deniedReason",
        "endedReason",
        "terminatedReason",
        "conditions",
        "nextStep",
        "actionTaken",
        "reason",
    }
    rows = [*fixtures["people"], *fixtures["users"]]
    for part in ("stage6", "stage6b"):
        for items in fixtures[part].values():
            rows.extend(items)
    alumni_names = {row["name"] for row in fixtures["stage6b"]["alumni"] if row.get("name")}
    return alumni_names | {
        value for row in rows for key, value in row.items() if key in fields and isinstance(value, str) and value
    }


def _route_path(template: str, rows: dict[str, list[dict[str, Any]]], tenant: str) -> str:
    resource = template.split("/")[3]
    parts = resource.split("-")
    key = parts[0] + "".join(part.title() for part in parts[1:])
    row_id = next((row["id"] for row in rows.get(key, []) if row.get("tenantId") == tenant), str(uuid4()))
    return re.sub(r"\{[^}]+\}", row_id, template)


def _module_routes(client: TestClient) -> list[tuple[str, str, str]]:
    operations: list[tuple[str, str, str]] = []
    for route in api_routes(client.app):
        guards = [guard for dep in _all_dependencies(route.dependant) if (guard := guard_of(dep.call)) is not None]
        for permission, module in guards:
            if module in MODULES and permission is None and not any(p is not None for p, _ in guards):
                operations.extend((module, method, route.path) for method in sorted(route.methods or ()))
    return sorted(set(operations))


def test_V7_stage6_module_only_routes_deny_ungranted_roles(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls, stage6_data: dict[str, Any]
) -> None:
    operations = _module_routes(client)
    assert len(operations) == 131
    operations = [
        (module, method, path.replace("{desk}", desk))
        for module, method, path in operations
        for desk in (("family", "school", "bus", "gate") if "{desk}" in path else ("",))
    ]
    assert len(operations) == 137
    rows = {**stage6_data["stage6"], **stage6_data["stage6b"]}
    personal = _personal_values(stage6_data)
    engine = create_engine(test_db.owner_url)
    unexpected = []
    observed_gaps = set()
    try:
        for tenant, user, email, sub in (
            ("ten-nb", "usr-nb-elena", "elena.ruiz@northbridge.example.edu", "kc-elena"),
            ("ten-rv", "usr-rv-tom", "tom.walsh@riverside.example.edu", "kc-tom"),
        ):
            role = f"role-{tenant[4:]}-teacher"
            selected = [op for op in operations if (op[0] == "M66") == (tenant == "ten-rv")]
            with engine.begin() as conn:
                conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = :t"), {"t": tenant})
                conn.execute(
                    text(
                        "DELETE FROM role_permissions WHERE role_id = :r "
                        "AND split_part(permission_code, '.', 1) = ANY(:modules)"
                    ),
                    {"r": role, "modules": [module.lower() for module in MODULES]},
                )
                assert conn.scalars(
                    text("SELECT role_id FROM role_assignments WHERE user_id = :u"), {"u": user}
                ).all() == [role]
                enabled = set(
                    conn.scalars(
                        text("SELECT module_id FROM entitlements WHERE tenant_id = :t AND enabled"), {"t": tenant}
                    )
                )
                assert {module for module, _, _ in selected} <= enabled
            client.cookies.clear()
            assert sign_in(client, kc, email=email, sub=sub, organization=[tenant]).status_code == 302
            assert client.get("/api/v1/me").status_code == 200
            for module, method, template in selected:
                path = _route_path(template, rows, tenant)
                response = client.request(
                    method, path, json={}, headers={**csrf(client), "Idempotency-Key": str(uuid4())}
                )
                code = (
                    response.json().get("error", {}).get("code")
                    if response.headers.get("content-type", "").startswith("application/json")
                    else None
                )
                error_only = code in {"forbidden", "not_found"} and set(response.json()) == {"error"}
                leaked = any(value in response.text for value in personal)
                if response.status_code not in (403, 404) or not error_only or leaked:
                    observed_gaps.add((method, template))
                    if (method, template) not in KNOWN_GAPS:
                        unexpected.append((module, method, template, response.status_code, code, leaked))
    finally:
        engine.dispose()
    assert unexpected == []
    assert observed_gaps == set(KNOWN_GAPS)


def _write_probes(fixtures: dict[str, Any]) -> dict[str, tuple[str, str, dict[str, Any]]]:
    now = datetime.now(UTC)
    at = now.isoformat().replace("+00:00", "Z")
    until = (now + timedelta(hours=3)).isoformat().replace("+00:00", "Z")
    route = next(row for row in fixtures["stage6"]["transportRoutes"] if row["id"] == "m52rt-nb-inbound")
    route_body = {key: route[key] for key in ("campusId", "code", "name", "direction", "stops", "active")}
    menu = next(row for row in fixtures["stage6"]["menuItems"] if row["id"] == "mi-nb-bean-wrap")
    menu_body = {
        key: menu[key] for key in ("name", "category", "price", "currency", "allergenTags", "dietTags", "active")
    }
    house = next(row["id"] for row in fixtures["stage6b"]["houses"] if row["tenantId"] == "ten-rv")
    note = "Security probe private personal note"
    return {
        "M52": ("PATCH", "transport-routes/m52rt-nb-inbound", {**route_body, "name": "Security probe route"}),
        "M53": ("POST", "bed-allocations/m53ba-nb-first/end", {"endedReason": note}),
        "M54": ("PATCH", "menu-items/mi-nb-bean-wrap", {**menu_body, "active": False}),
        "M55": ("PATCH", "shop-products/sp-nb-studio-kit", {"active": False}),
        "M56": ("POST", "campus-cards/cc-nb-jordan/report-lost", {}),
        "M60": (
            "POST",
            "visitor-passes",
            {
                "campusId": "cmp-nb-main",
                "visitorName": "Security Probe Visitor",
                "visitorPhone": "+15555550123",
                "kind": "guest",
                "purpose": "Meeting",
                "hostStaffProfileId": "rp-nb-robert-staff",
                "expectedFrom": at,
                "expectedTo": until,
            },
        ),
        "M61": (
            "POST",
            "clinic-visits",
            {
                "campusId": "cmp-nb-main",
                "patientKind": "learner",
                "patientRefId": "rp-nb-jordan-learner",
                "arrivedAt": at,
                "complaint": note,
                "clientId": str(uuid4()),
                "deviceId": None,
            },
        ),
        "M62": (
            "POST",
            "counselling-sessions",
            {
                "learnerId": "lrn-nb-jordan",
                "startsAt": at,
                "durationMinutes": 30,
                "mode": "in_person",
                "notes": note,
                "followUpOn": None,
            },
        ),
        "M64": (
            "POST",
            "house-points",
            {"houseId": house, "points": 3, "reason": note, "learnerId": None, "eventId": None},
        ),
        "M65": ("PATCH", "sport-teams/sptm-nb-basketball", {"name": "Security probe team"}),
        "M66": (
            "POST",
            "trips",
            {
                "trip": {
                    "campusId": "cmp-rv-north",
                    "title": "Security probe trip",
                    "leaderStaffProfileId": "rp-rv-tom-staff",
                    "staffStaffProfileIds": [],
                    "learnerIds": ["lrn-rv-oliver"],
                },
                "version": {
                    "departsAt": "2027-02-20T07:00:00Z",
                    "returnsAt": "2027-02-20T12:00:00Z",
                    "destination": "Museum",
                    "itinerary": [{"at": "2027-02-20T09:00:00Z", "place": "Museum", "activity": "Visit"}],
                    "costPerLearner": 0,
                    "currency": "GBP",
                    "changeSummary": None,
                },
            },
        ),
        "M67": ("PATCH", "guidance-sessions/plgs-nb-jordan", {"notes": note}),
        "M68": ("PATCH", "internships/intr-nb-jordan", {"status": "terminated", "terminatedReason": note}),
        "M69": ("PATCH", "visa-records/vsar-nb-aiden", {"conditions": note}),
        "M70": ("PATCH", "alumni/alumn-nb-jordan", {"email": "security.probe@example.org"}),
        "M85": ("POST", "crisis-log", {"eventId": "em-nb-shelter-drill-active", "kind": "action", "text": note}),
    }


def test_V4_stage6_writes_log_no_personal_data(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls, stage6_data: dict[str, Any], caplog: pytest.LogCaptureFixture
) -> None:
    probes = _write_probes(stage6_data)
    assert set(probes) == MODULES
    personal = _personal_values(stage6_data) | {
        "Security probe private personal note",
        "Security Probe Visitor",
        "+15555550123",
        "security.probe@example.org",
    }
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id IN ('ten-nb', 'ten-rv')"))
        caplog.set_level(logging.DEBUG)
        for tenant, email, sub in (
            ("ten-nb", "robert.hayes@northbridge.example.edu", "kc-robert"),
            ("ten-rv", "helen.carter@riverside.example.edu", "kc-helen"),
        ):
            client.cookies.clear()
            assert sign_in(client, kc, email=email, sub=sub, organization=[tenant]).status_code == 302
            for module, (method, path, body) in probes.items():
                if (module in {"M64", "M66"}) != (tenant == "ten-rv"):
                    continue
                caplog.clear()
                response = client.request(
                    method, f"/api/v1/{path}", json=body, headers={**csrf(client), "Idempotency-Key": str(uuid4())}
                )
                assert response.status_code in (200, 201), (module, response.status_code, response.text)
                assert caplog.records, (module, "expected request logs")
                logged = "\n".join(repr(record.__dict__) for record in caplog.records)
                assert not any(value in logged for value in personal), (module, "personal data in logs")
    finally:
        engine.dispose()
