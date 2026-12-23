"""M76 (D242, D272, D294): only reviewed extensions are offered, and outside code gets no more than a person gave."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, TENANT, audited, insert, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 12, 17, 9, tzinfo=UTC)
CHECKS = ("signatureValid", "malwareScanClean", "permissionsJustified", "accessible")
READ = "m01.institution.read"


def add_extension(
    conn: Connection, name: str, *, status: str = "listed", review: str = "approved", rights: tuple[str, ...] = (READ,)
) -> str:
    """An extension with one version; returns the version's id."""
    version = f"m76-ver-{name}"
    insert(conn, "marketplace_extensions", id=f"m76-ext-{name}", slug=f"demo-{name}", kind="module",
           name=f"Demo {name}", publisher="Demo Studio", summary="A demo.", status=status, created_at=AT)  # fmt: skip
    insert(
        conn, "extension_versions", id=version, extension_id=f"m76-ext-{name}", version="1.0.0",
        package_file_id=f"fil-{name}", sha256="a" * 64, kind="module", min_platform_version="7.0.0", published_at=AT,
        signature=json.dumps({"algorithm": "ed25519", "keyId": "key-1", "value": "A" * 86 + "=="}),
        permissions=json.dumps([{"permission": code, "reason": "To show it."} for code in rights]),
        api_scopes=[], locales=[],
    )  # fmt: skip
    done = review != "pending"
    insert(
        conn, "extension_reviews", id=f"m76-rev-{name}", version_id=version, status=review,
        checks=json.dumps(dict.fromkeys(CHECKS, review == "approved")), reviewer_id="usr-reviewer" if done else None,
        notes=None if review in ("approved", "pending") else "Please explain.", decided_at=AT if done else None,
    )  # fmt: skip
    return version


def add_install(conn: Connection, tenant: str, name: str, status: str = "installed") -> str:
    staff = conn.scalar(
        text("SELECT id FROM role_profiles WHERE tenant_id = :t AND kind = 'staff' ORDER BY id LIMIT 1"), {"t": tenant}
    )
    row_id, done = f"m76-exi-{tenant}-{name}", status in ("approved", "installed")
    insert(
        conn, "extension_installs", id=row_id, tenant_id=tenant, extension_id=f"m76-ext-{name}",
        version_id=f"m76-ver-{name}", status=status, granted_permissions=[READ] if done else [],
        grants=json.dumps([{"code": READ, "kind": "tenant", "targetId": None}] if done else []),
        requested_by_staff_profile_id=staff, approved_by_staff_profile_id=staff if done else None,
        approved_at=AT if done else None, installed_at=AT if status == "installed" else None, created_at=AT,
    )  # fmt: skip
    return row_id


@pytest.fixture
def market(stage7_db: Engine) -> Iterator[Engine]:
    with stage7_db.begin() as conn:
        add_extension(conn, "good", rights=(READ, "m18.fees.manage"))
        add_extension(conn, "waiting", review="pending")
        add_extension(conn, "refused", review="rejected")
        add_extension(conn, "hidden", status="unlisted")
        add_extension(conn, "gone", status="withdrawn")
        add_extension(conn, "foreign", status="withdrawn")
        add_install(conn, TENANT, "gone")
        add_install(conn, OTHER, "foreign")
    yield stage7_db


def _ids(rows: list[dict[str, Any]]) -> set[str]:
    return {row["id"].rsplit("-", 1)[1] for row in rows}


def test_only_what_is_offered_or_installed_here_is_shown(client: TestClient, kc: FakeKeycloak, market: Engine) -> None:
    owner(client, kc)
    assert _ids(read(client, "marketplace-extensions")) == {"good", "waiting", "refused", "gone"}
    assert read(client, "marketplace-extensions?kind=theme") == []
    assert read(client, "marketplace-extensions?kind=game", 400) == "invalid_request"
    assert _ids(read(client, "extension-versions")) == {"good", "gone"}  # not one that did not pass its review
    assert _ids(read(client, "extension-versions?extensionId=m76-ext-waiting")) == set()
    for hidden in ("m76-ext-hidden", "m76-ext-foreign", "none"):
        assert read(client, f"extension-versions?extensionId={hidden}", 404) == "not_found"
    assert _ids(read(client, "extension-reviews")) == {"good", "gone"}
    for hidden in ("m76-ver-waiting", "m76-ver-foreign"):
        assert read(client, f"extension-reviews?versionId={hidden}", 404) == "not_found"
    [own] = read(client, "extension-installs")
    assert own["id"] == f"m76-exi-{TENANT}-gone" and own["tenantId"] == TENANT and "grants" not in own
    assert read(client, "extension-installs?status=requested") == []


def test_from_asking_to_removing(client: TestClient, kc: FakeKeycloak, market: Engine) -> None:
    owner(client, kc)
    for unknown in ("m76-ver-waiting", "m76-ver-refused", "m76-ver-hidden", "m76-ver-foreign", "none"):
        send(client, "POST", "extension-installs", {"versionId": unknown}, 404)
    row = send(client, "POST", "extension-installs", {"versionId": "m76-ver-good"}, 201)
    assert (row["status"], row["grantedPermissions"]) == ("requested", [])
    send(client, "POST", "extension-installs", {"versionId": "m76-ver-good"}, 409)
    path = f"extension-installs/{row['id']}"
    send(client, "POST", f"{path}/install", None, 409)
    send(client, "POST", f"{path}/remove", None, 409)

    for wrong in (["m02.user.read"], ["m18.fees.manage"], [READ, READ], ["m27.counselling.sealed"], ["x"]):
        send(client, "POST", f"{path}/approve", {"grantedPermissions": wrong}, 422)
    row = send(client, "POST", f"{path}/approve", {"grantedPermissions": [READ]}, 200)
    assert row["status"] == "approved" and row["grantedPermissions"] == [READ] and row["approvedAt"]
    with market.connect() as conn:
        assert "grantedPermissions" in audited(conn, row["id"])
        [grant] = conn.scalar(text("SELECT grants FROM extension_installs WHERE id = :i"), {"i": row["id"]}) or []
        assert grant["code"] == READ and grant["kind"] != "own"
    send(client, "POST", f"{path}/approve", {"grantedPermissions": []}, 409)
    assert send(client, "POST", f"{path}/install", None, 200)["installedAt"]
    send(client, "POST", f"{path}/reject", {"reason": "Too late"}, 409)
    row = send(client, "POST", f"{path}/remove", None, 200)
    assert (row["status"], row["grantedPermissions"]) == ("removed", []) and row["removedAt"]
    with market.connect() as conn:
        assert conn.scalar(text("SELECT grants FROM extension_installs WHERE id = :i"), {"i": row["id"]}) == []
    send(client, "POST", "extension-installs", {"versionId": "m76-ver-good"}, 201)  # may be asked for again


def test_a_withdrawn_extension_stops_and_can_be_removed(client: TestClient, kc: FakeKeycloak, market: Engine) -> None:
    owner(client, kc)
    row = send(client, "POST", "extension-installs", {"versionId": "m76-ver-good"}, 201)
    path = f"extension-installs/{row['id']}"
    send(client, "POST", f"{path}/approve", {"grantedPermissions": []}, 200)
    with market.begin() as conn:
        conn.execute(text("UPDATE marketplace_extensions SET status = 'withdrawn' WHERE id = 'm76-ext-good'"))
    send(client, "POST", f"{path}/install", None, 409)
    send(client, "POST", f"{path}/reject", {"reason": "  "}, 422)
    row = send(client, "POST", f"{path}/reject", {"reason": " Withdrawn "}, 200)
    assert (row["status"], row["rejectionReason"], row["approvedAt"]) == ("rejected", "Withdrawn", None)
    send(client, "POST", f"extension-installs/m76-exi-{TENANT}-gone/remove", None, 200)
    send(client, "POST", f"extension-installs/m76-exi-{OTHER}-foreign/remove", None, 404)


def test_people_without_the_right_change_nothing(client: TestClient, kc: FakeKeycloak, market: Engine) -> None:
    person(client, kc, "tom.walsh@riverside.example.edu")
    assert read(client, "extension-installs", 403) == "forbidden"
    assert read(client, "extension-reviews", 403) == "forbidden"
    send(client, "POST", "extension-installs", {"versionId": "m76-ver-good"}, 403)
    send(client, "POST", f"extension-installs/m76-exi-{TENANT}-gone/remove", None, 403)


def test_the_app_cannot_change_the_catalogue(market: Engine, test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for statement in (
            "UPDATE marketplace_extensions SET status = 'listed'",
            "UPDATE extension_reviews SET status = 'approved'",
            "DELETE FROM extension_versions",
            "UPDATE extension_installs SET version_id = 'm76-ver-good'",
        ):
            with pytest.raises(DBAPIError, match="permission denied"), engine.begin() as conn:
                conn.execute(text(statement))
        with engine.connect() as conn:
            assert conn.scalar(text("SELECT count(*) FROM extension_installs")) == 0  # no tenant: nothing
    finally:
        engine.dispose()
