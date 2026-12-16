"""Check M63 data protection, PostgreSQL constraints and the real read API."""

import asyncio
import secrets
from collections.abc import Iterator
from typing import cast

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, MetaData, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault, key_name
from nexus.modules.m63.schemas import ServiceDeskAiSuggestionOut, ServiceRequestEventOut, ServiceRequestOut
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m63 import BODY, CATALOGUE, COMMENT, DRAFT, EVENTS, REQUESTS, SUBJECT, SUGGESTIONS, TABLES, seal, seed
from tests.fake_keycloak import FakeKeycloak

CATALOGUE_ROUTE = "/api/v1/service-catalogue-items"
REQUEST_ROUTE = "/api/v1/service-requests"
EVENT_ROUTE = "/api/v1/service-request-events"
SUGGESTION_ROUTE = "/api/v1/service-desk-ai-suggestions"
OWN = "m63-ls-own"


@pytest.fixture
def desk(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    cipher = FieldCipher(cast(Vault, cast(FastAPI, client.app).state.vault))
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            for suffix in ("ls", "rv"):
                seed(conn, suffix, asyncio.run(seal(cipher, f"ten-{suffix}")))
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                conn.execute(table.delete().where(table.c.id.like("m63-%")))
        engine.dispose()


def _ids(client: TestClient, url: str, **filters: str | int) -> list[str]:
    response = client.get(url, params=filters)
    assert response.status_code == 200
    return [item["id"] for item in response.json()["items"]]


def _hidden(client: TestClient, request_id: str, *, manager: bool) -> None:
    responses = [
        client.get(f"{REQUEST_ROUTE}/{request_id}"),
        client.get(EVENT_ROUTE, params={"serviceRequestId": request_id}),
    ]
    if manager:
        responses.append(client.get(SUGGESTION_ROUTE, params={"serviceRequestId": request_id}))
    for response in responses:
        assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"


@pytest.mark.usefixtures("desk")
def test_manager_reads(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    assert _ids(client, CATALOGUE_ROUTE) == ["m63-ls-catalogue"]
    assert _ids(client, REQUEST_ROUTE) == ["m63-ls-anonymous", "m63-ls-another", OWN]
    result = client.get(REQUEST_ROUTE, params={"page": 3, "pageSize": 1}).json()
    assert (result["page"], result["pageSize"], result["total"]) == (3, 1, 3)
    row = ServiceRequestOut.model_validate(result["items"][0])
    assert row.id == OWN and (row.subject, row.body) == (SUBJECT, BODY)
    assert row.attachment_file_ids == ["file-opaque"] and row.named_person_ids == []
    assert "clientId" not in result["items"][0]
    assert client.get(f"{REQUEST_ROUTE}/{OWN}").json() == result["items"][0]
    assert client.get(f"{REQUEST_ROUTE}/m63-ls-anonymous").json()["raisedByPersonId"] is None

    scopes = ("m63-ls-anonymous", "m63-ls-another", OWN)
    all_events = [f"{prefix}-{visibility}" for prefix in scopes for visibility in ("internal", "requester")]
    assert _ids(client, EVENT_ROUTE) == all_events
    events = client.get(EVENT_ROUTE, params={"serviceRequestId": f"\ufeff{OWN}\ufeff"}).json()["items"]
    assert [ServiceRequestEventOut.model_validate(item).text for item in events] == [COMMENT, COMMENT]
    suggestions = client.get(SUGGESTION_ROUTE, params={"serviceRequestId": OWN}).json()["items"]
    [suggestion] = [ServiceDeskAiSuggestionOut.model_validate(item) for item in suggestions]
    assert suggestion.ai_generated and suggestion.draft_text == DRAFT
    assert _ids(client, SUGGESTION_ROUTE, serviceRequestId="m63-ls-anonymous") == []
    for request_id in ("m63-ls-named", "m63-rv-own", "missing", "\u0085"):
        _hidden(client, request_id, manager=True)


@pytest.mark.usefixtures("desk")
def test_requester_scope(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, email="arjun.mehta@littlesteps.example.edu", sub="kc-arjun")
    assert _ids(client, CATALOGUE_ROUTE) == ["m63-ls-catalogue"]
    assert _ids(client, REQUEST_ROUTE) == ["m63-ls-named", OWN]
    assert client.get(f"{REQUEST_ROUTE}/m63-ls-named").json()["namedPersonIds"] == ["per-ls-priya", "per-ls-sunita"]
    assert _ids(client, EVENT_ROUTE, serviceRequestId=OWN) == [f"{OWN}-requester"]
    assert _ids(client, EVENT_ROUTE) == ["m63-ls-named-requester", f"{OWN}-requester"]
    for request_id in ("m63-ls-another", "m63-ls-anonymous", "m63-rv-own"):
        _hidden(client, request_id, manager=False)
    assert client.get(SUGGESTION_ROUTE).status_code == 403


def test_deny_by_default(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    routes = (CATALOGUE_ROUTE, REQUEST_ROUTE, f"{REQUEST_ROUTE}/{OWN}", EVENT_ROUTE, SUGGESTION_ROUTE)
    for route in routes:
        assert client.get(route).status_code == 401
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M63'")
    with desk.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in routes:
            response = client.get(route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with desk.begin() as conn:
            conn.execute(switch, {"enabled": True})


@pytest.mark.parametrize("invalid", ["unreadable", "oversized-in-utf16", "blank-with-bom"])
def test_sealed_columns(client: TestClient, kc: FakeKeycloak, desk: Engine, invalid: str) -> None:
    cipher = FieldCipher(cast(Vault, cast(FastAPI, client.app).state.vault))
    with desk.begin() as conn:
        for table, column, plain, limit in (
            (REQUESTS, "subject", SUBJECT, 200),
            (REQUESTS, "body", BODY, 8000),
            (EVENTS, "text", COMMENT, 4000),
            (SUGGESTIONS, "draft_text", DRAFT, 4000),
        ):
            values = conn.scalars(select(table.c[column]).where(table.c.tenant_id == "ten-ls")).all()
            assert values and all(value.startswith("v1:") and plain not in value for value in values)
            stored = "v1:unreadable"
            if invalid == "oversized-in-utf16" or (invalid == "blank-with-bom" and column != "text"):
                plain = "\ufeff" if invalid == "blank-with-bom" else "\U0001f642" * (limit // 2 + 1)
                stored = asyncio.run(cipher.encrypt(key_name("ten-ls", "tenant_data"), f"{table.name}.{column}", plain))
            conn.execute(table.update().where(table.c.id.like("m63-ls-%")).values({column: stored}))
    sign_in(client, kc)
    request = client.get(f"{REQUEST_ROUTE}/{OWN}").json()
    assert request["subject"] is request["body"] is None
    assert client.get(REQUEST_ROUTE, params={"page": 3, "pageSize": 1}).json()["items"] == [request]
    events = client.get(EVENT_ROUTE, params={"serviceRequestId": OWN}).json()["items"]
    assert len(events) == 2 and all(event["text"] is None for event in events)
    assert client.get(SUGGESTION_ROUTE).json()["items"][0]["draftText"] is None


@pytest.mark.usefixtures("desk")
def test_rls_and_grants(test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            for tenant in ("", "ten-ls", "ten-rv"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ([tenant] if tenant else [])
            for table in TABLES:
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:table)"
                    ),
                    {"table": table.name},
                ).one()
                assert tuple(flags) == (
                    True,
                    True,
                    True,
                    table in (REQUESTS, EVENTS),
                    table in (REQUESTS, SUGGESTIONS),
                    False,
                ), table.name
    finally:
        app.dispose()


def test_constraints(desk: Engine) -> None:
    for table, row_id, changes in (
        (CATALOGUE, "m63-ls-catalogue", {"name": "\U0001f642" * 101}),
        (CATALOGUE, "m63-ls-catalogue", {"owner_role_code": "\U0001f642" * 51}),
        (SUGGESTIONS, "m63-ls-suggestion", {"reasons": ["\U0001f642" * 151]}),
        (REQUESTS, OWN, {"catalogue_item_id": None}),
        (REQUESTS, OWN, {"anonymous": True, "raised_by_person_id": None}),
        (REQUESTS, OWN, {"raised_by_person_id": None}),
        (REQUESTS, OWN, {"named_person_ids": ["per-ls-priya"]}),
        (REQUESTS, OWN, {"resolved_at": "2026-12-12 07:00:00+00"}),
        (REQUESTS, OWN, {"status": "resolved"}),
        (REQUESTS, OWN, {"attachment_file_ids": ["x"] * 2}),
        (REQUESTS, OWN, {"attachment_file_ids": [""]}),
        (REQUESTS, OWN, {"subject": "unsealed"}),
        (REQUESTS, OWN, {"body": "unsealed"}),
        (REQUESTS, OWN, {"reference": "SR-0002"}),
        (REQUESTS, OWN, {"kind": "grievance", "catalogue_item_id": None}),
        (REQUESTS, OWN, {"assigned_to_staff_profile_id": "rp-ls-arjun-guardian"}),
        (REQUESTS, "m63-ls-named", {"assigned_to_staff_profile_id": "rp-ls-priya-staff"}),
        (REQUESTS, "m63-ls-named", {"named_person_ids": ["per-ls-priya"] * 2}),
        (REQUESTS, "m63-ls-named", {"named_person_ids": [f"per_{idx}" for idx in range(11)]}),
        (EVENTS, f"{OWN}-requester", {"from_status": "open"}),
        (EVENTS, f"{OWN}-requester", {"kind": "status_change", "from_status": "open"}),
        (EVENTS, f"{OWN}-requester", {"text": "unsealed"}),
        (SUGGESTIONS, "m63-ls-suggestion", {"service_request_id": "m63-ls-named"}),
        (SUGGESTIONS, "m63-ls-suggestion", {"service_request_id": "m63-rv-own"}),
        (SUGGESTIONS, "m63-ls-suggestion", {"draft_text": "unsealed"}),
        (SUGGESTIONS, "m63-ls-suggestion", {"draft_text": None}),
        (SUGGESTIONS, "m63-ls-suggestion", {"decision": "accepted"}),
        (
            SUGGESTIONS,
            "m63-ls-suggestion",
            {
                "decision": "accepted",
                "decided_by_staff_profile_id": "rp-ls-arjun-guardian",
                "decided_at": "2026-12-12 07:00:00+00",
            },
        ),
    ):
        with pytest.raises(IntegrityError), desk.begin() as conn:
            conn.execute(table.update().where(table.c.id == row_id).values(changes))


@pytest.mark.usefixtures("desk")
def test_read_wire_fields(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    request_keys = (
        "id tenantId reference kind catalogueItemId raisedByPersonId anonymous subject body namedPersonIds "
        "assignedToStaffProfileId priority status firstRespondedAt resolvedAt dueBy slaBreached attachmentFileIds "
        "createdAt updatedAt"
    )
    for route, fields, is_list in (
        (
            CATALOGUE_ROUTE,
            "id tenantId institutionId code name category audience ownerRoleCode slaFirstResponseHours "
            "slaResolveHours active createdAt updatedAt",
            True,
        ),
        (REQUEST_ROUTE, request_keys, True),
        (f"{REQUEST_ROUTE}/{OWN}", request_keys, False),
        (
            EVENT_ROUTE,
            "id tenantId serviceRequestId kind visibility text fromStatus toStatus actorPersonId createdAt",
            True,
        ),
        (
            SUGGESTION_ROUTE,
            "id tenantId serviceRequestId kind aiGenerated suggestedCatalogueItemId suggestedPriority draftText "
            "reasons createdAt decision decidedByStaffProfileId decidedAt",
            True,
        ),
    ):
        reply = client.get(route)
        assert reply.status_code == 200, route
        payload = reply.json()
        if is_list:
            assert set(payload) == {"items", "page", "pageSize", "total"}, route
        rows = payload["items"] if is_list else [payload]
        assert rows
        assert all(set(row) == set(fields.split()) for row in rows), route


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    tables = {table.name for table in TABLES}
    try:
        migrate(url, password)
        downgrade(url, password, "0086_practical_signoff")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
        metadata = MetaData(naming_convention=Base.metadata.naming_convention)
        for table in Base.metadata.sorted_tables:
            table.to_metadata(metadata)
        with engine.connect() as conn:
            context = MigrationContext.configure(
                conn,
                opts={
                    "include_name": lambda name, kind, _: kind != "table" or name in tables,
                    "include_object": lambda obj, name, kind, reflected, compare: kind != "table" or name in tables,
                },
            )
            assert compare_metadata(context, metadata) == []
    finally:
        engine.dispose()
        drop_test_database(name)
