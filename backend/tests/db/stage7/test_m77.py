"""M77 (D244, D275, D298): an app speaks for its whole school, and a signing key never leaves OpenBao."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from cryptography import x509
from cryptography.hazmat.primitives.hashes import SHA256
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.core.vault import FakeVault
from nexus.modules.m77.signing import vault_key
from nexus.modules.m83.keys import vault_of
from nexus.settings import get_settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, SCHOOL, TENANT, audited, insert, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 12, 17, 9, tzinfo=UTC)
APP, KEY, BUILD, PAGE = "map-1", "mak-1", "mab-1", "mal-1"
TEACHER, GUARDIAN = "tom.walsh@riverside.example.edu", "grace.bennett@family.test"
TEXTS = {"title": "Our app", "shortDescription": "Short.", "description": "Long.",
         "privacyPolicyUrl": "https://www.example.org/privacy", "supportUrl": "https://www.example.org/x"}  # fmt: skip


def add_app(conn: Connection, app: str, tenant: str, school: str, **values: Any) -> None:
    icon = add_file(conn, f"fil-icon-{app}", tenant, "icon")
    theme = conn.scalar(text("SELECT id FROM themes WHERE tenant_id = :t ORDER BY id LIMIT 1"), {"t": tenant})
    insert(conn, "mobile_app_profiles", **{
        "id": app, "tenant_id": tenant, "institution_id": school, "app_name": "Our School", "short_name": "School",
        "bundle_id": f"org.example.{app.replace('-', '')}", "theme_id": theme, "icon_file_id": icon,
        "default_locale": "en-IN", "locales": ["en-IN", "hi-IN"], "platforms": ["android"], "status": "active",
        "created_at": AT, "updated_at": AT, **values,
    })  # fmt: skip


def add_file(conn: Connection, file: str, tenant: str, kind: str) -> str:
    insert(conn, "mobile_app_files", id=file, tenant_id=tenant, kind=kind, object_key=f"t/{tenant}/m77/{file}",
           content_type="image/png", size_bytes=1, sha256="a" * 64, created_at=AT)  # fmt: skip
    return file


def add_key(conn: Connection, key: str, app: str, tenant: str, **values: Any) -> None:
    insert(conn, "mobile_app_signing_keys", **{
        "id": key, "tenant_id": tenant, "profile_id": app, "platform": "android", "key_id": f"ref-{key}",
        "fingerprint_sha256": "a" * 64, "certificate": b"x", "status": "active", "created_at": AT, **values,
    })  # fmt: skip


def add_build(conn: Connection, build: str, app: str, key: str, tenant: str, staff: str, **values: Any) -> None:
    insert(conn, "mobile_app_builds", **{
        "id": build, "tenant_id": tenant, "profile_id": app, "platform": "android", "version": "1.9.0",
        "build_number": 1, "pwa_version": "7.0.0", "signing_key_id": key, "requested_by_staff_profile_id": staff,
        "status": "succeeded", "requested_at": AT, "finished_at": AT, **values,
    })  # fmt: skip


@pytest.fixture
def apps(stage7_db: Engine) -> Iterator[Engine]:
    with stage7_db.begin() as conn:
        foreign = str(conn.scalar(text("SELECT id FROM institutions WHERE tenant_id = :t LIMIT 1"), {"t": OTHER}))
        other_staff = str(
            conn.scalar(
                text("SELECT id FROM role_profiles WHERE tenant_id = :t AND kind = 'staff' LIMIT 1"), {"t": OTHER}
            )
        )
        for app, key, build, tenant, school, staff in (
            (APP, KEY, BUILD, TENANT, SCHOOL, staff_of(conn)),
            ("map-other", "mak-other", "mab-other", OTHER, foreign, other_staff),
        ):
            add_app(conn, app, tenant, school)
            add_key(conn, key, app, tenant)
            artifact = add_file(conn, f"fil-{build}", tenant, "build")
            add_build(conn, build, app, key, tenant, staff, artifact_file_id=artifact)
            insert(conn, "mobile_app_listings", id=f"mal-{app.removeprefix('map-')}", tenant_id=tenant, profile_id=app,
                   platform="android", locale="en-IN", title="A", short_description="B", description="C",
                   privacy_policy_url="https://a.example", support_url="https://a.example",
                   screenshot_file_ids=["fil-1", "fil-2"], updated_at=AT)  # fmt: skip
    yield stage7_db


@pytest.fixture
def vault(client: TestClient) -> Iterator[FakeVault]:
    app, fake = cast(FastAPI, client.app), FakeVault()
    app.dependency_overrides[vault_of] = lambda: fake
    yield fake
    app.dependency_overrides.pop(vault_of)


def _ids(client: TestClient, path: str) -> set[str]:
    return {row["id"] for row in read(client, path)}


def test_reads_stay_inside_the_tenant(client: TestClient, kc: FakeKeycloak, apps: Engine) -> None:
    owner(client, kc)
    for path, row in (
        ("mobile-app-profiles", APP), ("mobile-app-builds", BUILD), ("mobile-app-listings", PAGE),
        ("mobile-app-signing-keys", KEY),
    ):  # fmt: skip
        assert _ids(client, path) == {row}
        if path != "mobile-app-profiles":
            assert _ids(client, f"{path}?profileId={APP}") == {row}
            read(client, f"{path}?profileId=map-other", 404)
    assert "certificate" not in read(client, "mobile-app-signing-keys")[0]
    assert _ids(client, "mobile-app-profiles?status=draft") == set() == _ids(client, "mobile-app-releases")
    for path in ("profiles?status=x", "builds?status=x", "listings?platform=x", "releases?track=x",
                 "signing-keys?status=x"):  # fmt: skip
        assert read(client, f"mobile-app-{path}", 400) == "invalid_request"
    person(client, kc, GUARDIAN)
    read(client, "mobile-app-profiles", 403)


def test_the_app_and_its_store_page(client: TestClient, kc: FakeKeycloak, apps: Engine) -> None:
    owner(client, kc)
    names = {"appName": " New name ", "shortName": "New", "defaultLocale": "hi-IN"}
    done = send(client, "PATCH", f"mobile-app-profiles/{APP}", names, 200)
    assert (done["appName"], done["defaultLocale"]) == ("New name", "hi-IN")
    send(client, "PATCH", f"mobile-app-profiles/{APP}", {**names, "defaultLocale": "ta-IN"}, 422)
    send(client, "PATCH", f"mobile-app-profiles/{APP}", {**names, "bundleId": "org.example.x"}, 422)
    send(client, "PATCH", f"mobile-app-profiles/{APP}", {**names, "appName": "x" * 31}, 422)
    assert send(client, "PATCH", f"mobile-app-listings/{PAGE}", TEXTS, 200)["title"] == "Our app"
    send(client, "PATCH", f"mobile-app-listings/{PAGE}", {**TEXTS, "supportUrl": "http://www.example.org"}, 422)
    with apps.connect() as conn:
        assert audited(conn, APP) == ["appName", "shortName", "defaultLocale"]

    build = send(client, "POST", "mobile-app-builds", _ask("1.10.0"), 201)
    send(client, "POST", f"mobile-app-profiles/{APP}/status", {"status": "active"}, 409)
    assert send(client, "POST", f"mobile-app-profiles/{APP}/status", {"status": "retired"}, 200)["status"] == "retired"
    assert _ids(client, "mobile-app-builds?status=cancelled") == {build["id"]}
    send(client, "POST", f"mobile-app-profiles/{APP}/status", {"status": "active"}, 409)
    send(client, "PATCH", f"mobile-app-profiles/{APP}", names, 409)
    send(client, "PATCH", f"mobile-app-listings/{PAGE}", TEXTS, 409)
    send(client, "POST", "mobile-app-builds", _ask("2.0.0"), 409)


def _ask(version: str, platform: str = "android") -> dict[str, object]:
    return {"profileId": APP, "platform": platform, "version": version}


def test_one_build_at_a_time_and_always_higher(client: TestClient, kc: FakeKeycloak, apps: Engine) -> None:
    owner(client, kc)
    for version in ("1.9.0", "1.8.9", "0.99.0"):
        send(client, "POST", "mobile-app-builds", _ask(version), 409)
    send(client, "POST", "mobile-app-builds", _ask("1.10.0", "ios"), 409)
    send(client, "POST", "mobile-app-builds", _ask("1.10"), 422)
    build = send(client, "POST", "mobile-app-builds", _ask("1.10.0"), 201)
    assert (build["buildNumber"], build["status"], build["signingKeyId"]) == (2, "queued", KEY)
    assert build["pwaVersion"] == get_settings().app_version
    send(client, "POST", "mobile-app-builds", _ask("1.11.0"), 409)
    assert send(client, "POST", f"mobile-app-builds/{build['id']}/cancel", None, 200)["finishedAt"]
    send(client, "POST", f"mobile-app-builds/{build['id']}/cancel", None, 409)
    send(client, "POST", "mobile-app-builds", _ask("1.10.0"), 409)
    assert send(client, "POST", "mobile-app-builds", _ask("1.10.1"), 201)["buildNumber"] == 3


def test_sending_to_a_store(client: TestClient, kc: FakeKeycloak, apps: Engine) -> None:
    owner(client, kc)

    def submit(track: str, expected: int) -> Any:
        return send(client, "POST", "mobile-app-releases", {"buildId": BUILD, "track": track}, expected)

    submit("production", 409)  # nobody has tested it
    first = submit("internal", 201)
    assert first["status"] == "submitted" and first["submittedByStaffProfileId"] and first["submittedAt"]
    submit("internal", 409)
    assert send(client, "POST", f"mobile-app-releases/{first['id']}/withdraw", None, 200)["status"] == "withdrawn"
    send(client, "POST", f"mobile-app-releases/{first['id']}/withdraw", None, 409)
    second = submit("internal", 201)
    with apps.begin() as conn:
        done = "UPDATE mobile_app_releases SET status = 'released', released_at = now() + interval '1 h' WHERE id = :i"
        conn.execute(text(done), {"i": second["id"]})
        conn.execute(text("UPDATE mobile_app_signing_keys SET status = 'revoked', rotated_at = now() WHERE id = :k"),
                     {"k": KEY})  # fmt: skip
    submit("production", 409)  # signed with a leaked key
    with apps.begin() as conn:
        conn.execute(text("UPDATE mobile_app_signing_keys SET status = 'active', rotated_at = NULL WHERE id = :k"),
                     {"k": KEY})  # fmt: skip
    assert submit("production", 201)["track"] == "production"
    send(client, "POST", "mobile-app-releases", {"buildId": "mab-other", "track": "beta"}, 404)


def test_replacing_a_key(client: TestClient, kc: FakeKeycloak, apps: Engine, vault: FakeVault) -> None:
    owner(client, kc)
    build = send(client, "POST", "mobile-app-builds", _ask("1.10.0"), 201)
    send(client, "POST", f"mobile-app-signing-keys/{KEY}/replace", {"leaked": True}, 409)  # a build is under way
    assert vault.rsa == {}
    send(client, "POST", f"mobile-app-builds/{build['id']}/cancel", None, 200)
    new = send(client, "POST", f"mobile-app-signing-keys/{KEY}/replace", {"leaked": True}, 201)
    assert set(new) == {"id", "tenantId", "profileId", "platform", "keyId", "fingerprintSha256", "status", "createdAt",
                        "rotatedAt"}  # fmt: skip
    states = {row["id"]: row["status"] for row in read(client, "mobile-app-signing-keys")}
    assert states == {KEY: "revoked", new["id"]: "active"}
    send(client, "POST", f"mobile-app-signing-keys/{KEY}/replace", {"leaked": False}, 409)
    with apps.connect() as conn:
        stmt = text("SELECT certificate FROM mobile_app_signing_keys WHERE id = :i")
        certificate = x509.load_der_x509_certificate(conn.scalar(stmt, {"i": new["id"]}))
    assert certificate.fingerprint(SHA256()).hex() == new["fingerprintSha256"]
    held = vault.rsa[vault_key(TENANT, new["keyId"])][-1]
    assert certificate.public_key() == held.public_key()
    certificate.verify_directly_issued_by(certificate)  # OpenBao's own signature


def test_rights_and_places(client: TestClient, kc: FakeKeycloak, apps: Engine, vault: FakeVault) -> None:
    writes: list[tuple[str, str, dict[str, object] | None]] = [
        ("PATCH", f"mobile-app-profiles/{APP}", {"appName": "A", "shortName": "A", "defaultLocale": "en-IN"}),
        ("POST", f"mobile-app-profiles/{APP}/status", {"status": "retired"}),
        ("PATCH", f"mobile-app-listings/{PAGE}", {**TEXTS}),
        ("POST", "mobile-app-builds", _ask("3.0.0")),
        ("POST", f"mobile-app-builds/{BUILD}/cancel", None),
        ("POST", "mobile-app-releases", {"buildId": BUILD, "track": "beta"}),
        ("POST", f"mobile-app-signing-keys/{KEY}/replace", {"leaked": False}),
    ]
    owner(client, kc)
    for method, path, body in writes:
        for own, foreign in ((APP, "map-other"), (PAGE, "mal-other"), (BUILD, "mab-other"), (KEY, "mak-other")):
            if own in path:
                send(client, method, path.replace(own, foreign), body, 404)
    person(client, kc, TEACHER)
    for method, path, body in writes:
        send(client, method, path, body, 403)
    codes = ("m77.apps.manage", "m77.releases.submit")
    with apps.begin() as conn:  # the rights for one campus do not reach the app of the whole school
        role = conn.scalar(
            text("SELECT ra.role_id FROM role_assignments ra JOIN users u ON u.id = ra.user_id "
                 "WHERE u.email = :e AND ra.tenant_id = :t LIMIT 1"), {"e": TEACHER, "t": TENANT}
        )  # fmt: skip
        for code in codes:
            insert(conn, "role_permissions", tenant_id=TENANT, role_id=role, permission_code=code)
    try:
        for method, path, body in writes:
            send(client, method, path, body, 403)
        assert _ids(client, "mobile-app-signing-keys") == set() and _ids(client, "mobile-app-profiles") == {APP}
    finally:
        with apps.begin() as conn:
            stmt = "DELETE FROM role_permissions WHERE role_id = :r AND permission_code = ANY (:c)"
            conn.execute(text(stmt), {"r": role, "c": list(codes)})
    assert vault.rsa == {}


def test_the_database_keeps_the_rules(apps: Engine, test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    refused = [
        "UPDATE mobile_app_profiles SET bundle_id = 'org.example.other'",
        "UPDATE mobile_app_signing_keys SET fingerprint_sha256 = repeat('b', 64)",
        "UPDATE mobile_app_signing_keys SET certificate = 'y'",
        "UPDATE mobile_app_builds SET artifact_file_id = 'fil-mab-1'",
        "UPDATE mobile_app_builds SET signing_key_id = 'mak-other'",
        "DELETE FROM mobile_app_releases",
        "DELETE FROM mobile_app_signing_keys",
    ]
    try:
        for statement in refused:
            with engine.connect() as conn, pytest.raises(DBAPIError, match="permission denied"):
                conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
                conn.execute(text(statement))
        with engine.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
            for table in ("profiles", "signing_keys", "builds", "listings"):
                assert conn.scalar(text(f"SELECT count(*) FROM mobile_app_{table}")) == 1  # noqa: S608
    finally:
        engine.dispose()
