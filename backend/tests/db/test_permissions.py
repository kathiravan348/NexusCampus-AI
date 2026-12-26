"""RBAC and module switches (NEX-046, V-1): dated, scoped grants; `require` guards; deny by default."""

from collections.abc import AsyncIterator
from datetime import date
from typing import Annotated, Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.permissions import (
    CATALOGUE,
    CLIENT_CODES,
    CODES,
    Authorized,
    Grants,
    Resource,
    guard_of,
    load_grants,
    provider_grants,
    require,
)
from nexus.core.tenancy import TenantContext, bind_tenant
from nexus.main import create_app
from nexus.seed.demo import load_fixtures
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak
from tests.routes import api_routes

LS = TenantContext("ten-ls")
RV = TenantContext("ten-rv")
ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}


@pytest.fixture
async def app_sessions(test_db: DbUrls) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine: AsyncEngine = create_async_engine(test_db.app_url)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


async def grants_of(
    sessions: async_sessionmaker[AsyncSession],
    user_id: str,
    today: date | None = None,
    tenant: TenantContext = LS,
) -> Grants:
    async with sessions() as s, s.begin():
        await bind_tenant(s, tenant)
        return await load_grants(s, user_id, today)


@pytest.mark.anyio
async def test_assigned_duties_are_sensitive(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    duties = {"m52.attendance.take", "m52.leader.mark", "m80.reader.supervise"}
    assert duties.isdisjoint(CLIENT_CODES)
    async with app_sessions() as session, session.begin():
        await bind_tenant(session, RV)
        provider = await provider_grants(session, "provider", ("M52", "M80"))
        assert provider.has("m52.transport.read")
        assert duties.isdisjoint(provider.permissions)
    for role in load_fixtures()["roles"]:
        expected = duties if role["id"].endswith(("-owner", "-admin")) else set()
        assert duties.intersection(role["permissions"]) == expected, role["id"]


@pytest.mark.anyio
async def test_camera_rights_never_leave_the_school(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    rights = {"m92.cameras.read", "m92.cameras.manage", "m92.viewers.manage", "m92.viewings.read"}
    assert {code for code in CODES if code.startswith("m92.")} == rights
    assert rights.isdisjoint(CLIENT_CODES)
    async with app_sessions() as session, session.begin():
        await bind_tenant(session, RV)
        provider = await provider_grants(session, "provider", ("M80", "M92"))
        assert provider.has("m80.devices.read")
        assert rights.isdisjoint(provider.permissions)
    for role in load_fixtures()["roles"]:
        expected = rights if role["id"].endswith(("-owner", "-admin")) else set()
        assert rights.intersection(role["permissions"]) == expected, role["id"]


@pytest.mark.anyio
async def test_stage6_seeded_k12_owner_and_teacher_grants(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    fixtures = load_fixtures()
    stage6_modules = {
        "M52",
        "M53",
        "M54",
        "M55",
        "M56",
        "M60",
        "M61",
        "M62",
        "M64",
        "M65",
        "M66",
        "M67",
        "M68",
        "M69",
        "M70",
        "M85",
    }
    stage6_codes = {p["code"] for p in fixtures["permissions"] if p["moduleId"] in stage6_modules}
    owner_mock = {
        c for r in fixtures["roles"] if r["id"] == "role-rv-owner" for c in r["permissions"] if c in stage6_codes
    }
    helen = await grants_of(app_sessions, "usr-rv-helen", tenant=RV)
    assert stage6_codes <= set(helen.permissions)
    assert owner_mock == stage6_codes

    tom = await grants_of(app_sessions, "usr-rv-tom", tenant=RV)
    restricted_prefixes = ("m61.", "m62.safeguarding.", "m69.", "m70.")
    assert [c for c in tom.permissions if c.startswith(restricted_prefixes)] == []


@pytest.mark.anyio
async def test_stage7_seeded_owner_and_teacher_grants(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    stage7 = tuple(f"m{n}." for n in range(73, 83))
    codes = {p.code for p in CATALOGUE if p.code.startswith(stage7)}
    assert len(codes) == 38 and "m82.status.manage" not in codes  # platform staff only (D250)
    helen = await grants_of(app_sessions, "usr-rv-helen", tenant=RV)
    assert codes <= set(helen.permissions)
    tom = await grants_of(app_sessions, "usr-rv-tom", tenant=RV)
    assert {c for c in tom.permissions if c.startswith(stage7)} == {
        "m74.reports.read",
        "m74.reports.run",
        "m78.website.read",
        "m82.trust.read",
    }


@pytest.mark.anyio
async def test_teacher_reads_users_but_cannot_invite(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    arjun = await grants_of(app_sessions, "usr-ls-arjun")
    assert arjun.has("m02.user.read") and not arjun.has("m02.user.invite")
    priya = await grants_of(app_sessions, "usr-ls-priya")
    assert priya.has("m02.user.invite") and priya.has("m83.grant.approve")


@pytest.mark.anyio
async def test_guardian_scope_is_own_records_only(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    sunita = await grants_of(app_sessions, "usr-ls-sunita")
    assert [s.kind for s in sunita.scopes("m07.preference.manage")] == ["own"]
    assert sunita.allows("m07.preference.manage", Resource(owner_user_id="usr-ls-sunita"))
    assert not sunita.allows("m07.preference.manage", Resource(owner_user_id="usr-ls-arjun"))
    assert not sunita.allows("m07.preference.manage", Resource(institution_id="ins-ls"))


@pytest.mark.anyio
async def test_campus_scope_covers_its_campus_only(app_sessions: async_sessionmaker[AsyncSession]) -> None:
    arjun = await grants_of(app_sessions, "usr-ls-arjun")
    assert arjun.allows("m02.user.read", Resource(institution_id="ins-ls", campus_id="cmp-ls-main"))
    assert not arjun.allows("m02.user.read", Resource(institution_id="ins-ls", campus_id="cmp-other"))


@pytest.mark.anyio
async def test_expired_or_future_assignments_grant_nothing(
    app_sessions: async_sessionmaker[AsyncSession], test_db: DbUrls
) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES ('ra-test-expired', 'ten-ls', "
                "'usr-ls-sunita', 'role-ls-admin', 'institution', 'ins-ls', '2025-01-01', '2025-12-31', "
                "'usr-ls-priya') "
                "ON CONFLICT (id) DO NOTHING"
            )
        )
    engine.dispose()
    assert not (await grants_of(app_sessions, "usr-ls-sunita")).has("m02.user.invite")
    assert (await grants_of(app_sessions, "usr-ls-sunita", date(2025, 6, 1))).has("m02.user.invite")


def test_system_roles_are_read_only_for_the_app(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    with pytest.raises(DBAPIError, match="system roles are read-only"), engine.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE roles SET name = 'Boss' WHERE system"))
    engine.dispose()


def test_catalogue_matches_the_mocks_and_the_database(test_db: DbUrls) -> None:
    ours = sorted((p.code, p.sensitive, p.description_key) for p in CATALOGUE)
    mocks = sorted((p["code"], p["sensitive"], p["descriptionKey"]) for p in load_fixtures()["permissions"])
    engine = create_engine(test_db.app_url)
    with engine.connect() as conn:
        db = sorted(tuple(r) for r in conn.execute(text("SELECT code, sensitive, description_key FROM permissions")))
    engine.dispose()
    assert ours == mocks == db


def add_probe_routes(app: FastAPI) -> None:
    @app.get("/probe/invite")
    async def invite(
        auth: Annotated[Authorized, Depends(require("m02.user.invite", "M02"))],
    ) -> dict[str, str]:
        return {"user": auth.ctx.user_id}

    @app.get("/probe/assist")
    async def assist(
        auth: Annotated[Authorized, Depends(require("m11.assist.use", "M11"))],
    ) -> dict[str, str]:
        return {"user": auth.ctx.user_id}


def test_require_over_http(client: TestClient, kc: FakeKeycloak) -> None:
    add_probe_routes(client.app)  # type: ignore[arg-type]
    sign_in(client, kc, **ARJUN)
    assert client.get("/probe/invite").json()["error"]["code"] == "forbidden"
    me = client.get("/api/v1/me").json()
    assert "m02.user.read" in me["permissions"] and "m02.user.invite" not in me["permissions"]
    assert {a["scope"]["kind"] for a in me["assignments"]} == {"campus", "own"}
    # Little Steps has no AI in its plan: every M11 endpoint is module_disabled, even for its owner.
    assert client.get("/probe/assist").json()["error"]["code"] == "module_disabled"


def test_guardian_cannot_invite(client: TestClient, kc: FakeKeycloak) -> None:
    add_probe_routes(client.app)  # type: ignore[arg-type]
    sign_in(client, kc, **SUNITA)
    assert client.get("/probe/invite").status_code == 403


PUBLIC = {
    "/healthz",
    "/readyz",
    "/api/v1/auth/login",
    "/api/v1/auth/callback",
    # Public enquiry form (D79, NEX-204): no session by design, rate limited and tenant-blind.
    "/api/v1/public/enquiry-forms/{form_id}",
    "/api/v1/public/enquiry-forms/{form_id}/enquiries",
    "/api/v1/credential-verifications/{code:path}",
    # Public trust centre (D240, NEX-689): platform content only, no tenant data.
    "/api/v1/trust/status",
    "/api/v1/trust/incidents",
    "/api/v1/trust/certifications",
    "/api/v1/trust/certifications/{row_id}/report",
    "/api/v1/trust/sub-processors",
    # Sign-in of an API client and the description of what one can read (D291, NEX-691): no tenant data.
    "/api/v1/oauth/token",
    "/api/v1/openapi.json",
    # The closed frame of an extension sends no cookie: its address holds a signed token (D295, NEX-695).
    "/api/v1/extension-frames/{token}/",
    "/api/v1/extension-frames/{token}/app/{path:path}",
    # Websites of schools for visitors: published pages only, no sign-in (D297, NEX-697).
    # Which apps belong to this address (D299, NEX-699): app ids and fingerprints only.
    "/.well-known/assetlinks.json",
    # A campus server shows its own secret, not a session (D301, NEX-701).
    "/api/v1/edge-hub/join",
    "/api/v1/edge-hub/state",
    "/api/v1/edge-hub/report",
    "/api/v1/edge-hub/passes",
    "/api/v1/edge-hub/forward",
    "/api/v1/edge-hub/readers",
    # A device signs what it says (D303, NEX-703).
    "/api/v1/device-gateway/messages",
    "/site/{site_id}/{path:path}",
    "/own-site/{path:path}",
    # LTI tools (D293) hold no session: a tool signs in with its own key and then calls with its own token.
    "/api/v1/lti/tenants/{tenant_id}/jwks",
    "/api/v1/lti/token",
    "/api/v1/lti/contexts/{offering_id}/memberships",
    "/api/v1/lti/contexts/{offering_id}/lineitems",
    "/api/v1/lti/contexts/{offering_id}/lineitems/{item_id}",
    "/api/v1/lti/contexts/{offering_id}/lineitems/{item_id}/results",
    "/api/v1/lti/contexts/{offering_id}/lineitems/{item_id}/scores",
}


def _guards(dependant: Any) -> list[tuple[str | None, str]]:
    found = []
    for dep in dependant.dependencies:
        g = guard_of(dep.call)
        if g is not None:
            found.append(g)
        found.extend(_guards(dep))
    return found


def test_every_non_public_route_has_a_guard() -> None:
    app = create_app()
    routes = api_routes(app)
    unguarded = [r.path for r in routes if r.path not in PUBLIC and not _guards(r.dependant)]
    assert routes and unguarded == []
    for r in routes:
        for permission, module in _guards(r.dependant):
            assert permission is None or permission.startswith(module.lower() + "."), r.path


def _guard_scopes(dependant: Any) -> list[str | None]:
    found = []
    for dep in dependant.dependencies:
        if guard_of(dep.call) is not None and getattr(dep.call, "__qualname__", "") != "dev_only":
            found.append(dep.scope)
        found.extend(_guard_scopes(dep))
    return found


def test_guards_commit_before_the_response_is_sent() -> None:
    """Transactional guards use `scope="function"`: the write commits before the client sees 2xx (NEX-057)."""
    for r in api_routes(create_app()):
        assert set(_guard_scopes(r.dependant)) <= {"function"}, r.path
