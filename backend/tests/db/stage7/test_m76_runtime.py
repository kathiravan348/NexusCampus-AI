"""M76 packages and running them (D295): signed, checked at every load, shut in, and with narrowed rights."""

import asyncio
import io
import json
import zipfile
from base64 import b64encode
from collections.abc import Iterator
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.commands import public_key_file
from nexus.core.vault import FakeVault
from nexus.devtools import extension
from nexus.modules.m76 import runtime
from nexus.modules.m76.package import BadPackage, open_package, sign_package
from nexus.settings import Settings
from tests.db.stage7 import API, owner, person, read, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

MANIFEST: dict[str, Any] = {
    "slug": "demo-names",
    "kind": "module",
    "name": "Demo Names",
    "publisher": "Demo Studio",
    "summary": "Shows the name of the institution.",
    "version": "1.0.0",
    "minPlatformVersion": "1.0.0",
    "permissions": [
        {"permission": "m01.institution.read", "reason": "To show the name."},
        {"permission": "m15.structure.read", "reason": "To show classes."},
    ],
    "apiScopes": ["m01.institution.read"],
}
PAGE = "<!doctype html><script src='main.js'></script>"


def pack(files: dict[str, str | bytes] | None = None, **manifest: Any) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("manifest.json", json.dumps({**MANIFEST, **manifest}))
        for name, data in (files or {"app/index.html": PAGE, "app/main.js": "1;", "app/logo.svg": "<svg/>"}).items():
            archive.writestr(name, data)
    return out.getvalue()


def _broken() -> bytes:
    """A ZIP whose directory is fine and whose first file is not."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("app/index.html", "a page " * 200)
    raw = bytearray(out.getvalue())
    raw[44:52] = b"\xff" * 8
    return bytes(raw)


@pytest.mark.parametrize(
    ("content", "why"),
    [
        (b"nothing", "ZIP"),
        (_broken(), "ZIP"),
        (pack({"app/main.js": "1;"}), "app/index.html"),
        (pack({"app/index.html": PAGE, "../evil.js": "1;"}), "not allowed"),
        (pack({"app/index.html": PAGE, "app/../../evil.js": "1;"}), "not allowed"),
        (pack({"app/index.html": PAGE, "app/run.exe": "1;"}), "not allowed"),
        (pack({"app/index.html": PAGE, "app/nexus.js": "1;"}), "not allowed"),
        (pack({"app/index.html": b"0" * 20_000_001}), "5 MB|20 MB"),
        (pack(kind="theme"), "kind"),
        (pack(permissions=[{"permission": "m18.fees.manage", "reason": "x"}], apiScopes=[]), "never be given"),
        (pack(permissions=[]), "needs its right"),
        (pack(extra=1), "extra"),
    ],
)
def test_a_package_is_checked(content: bytes, why: str) -> None:
    with pytest.raises(BadPackage, match=why):
        open_package(content)


def test_a_small_zip_cannot_grow_without_end() -> None:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("app/index.html", b"0" * 30_000_000)
    assert len(out.getvalue()) < 100_000
    with pytest.raises(BadPackage, match="20 MB"):
        open_package(out.getvalue())


class Shop:
    """The platform's side: its key, and a cell that trusts it."""

    def __init__(self, engine: Engine, app: FastAPI) -> None:
        self.engine, self.vault = engine, FakeVault()
        asyncio.run(self.vault.create_signing_key(extension.SIGNING_KEY))
        keys = asyncio.run(public_key_file(self.vault, extension.SIGNING_KEY))
        self.settings: Settings = app.state.settings
        self.settings.extension_public_keys = keys

    def sign(self, content: bytes) -> dict[str, str]:
        return asyncio.run(sign_package(self.vault, extension.SIGNING_KEY, open_package(content)))

    def publish(self, content: bytes) -> str:
        return extension.publish(self.engine, self.settings, content, self.sign(content))

    def approve(self, version: str) -> None:
        extension.decide(self.engine, version, "usr-reviewer", "approved", dict.fromkeys(extension.CHECKS, True), None)
        extension.set_status(self.engine, "demo-names", "listed")


@pytest.fixture
def shop(stage7_db: Engine, client: TestClient) -> Iterator[Shop]:
    made = Shop(stage7_db, cast(FastAPI, client.app))
    yield made
    made.settings.extension_public_keys = {}
    runtime._checked.clear()


def _install(client: TestClient, version: str, rights: list[str]) -> str:
    path = "extension-installs"
    row = send(client, "POST", path, {"versionId": version}, 201)["id"]
    send(client, "POST", f"{path}/{row}/approve", {"grantedPermissions": rights}, 200)
    send(client, "POST", f"{path}/{row}/install", None, 200)
    return cast(str, row)


def _frame(client: TestClient, install: str, expected: int = 200) -> Any:
    answer = client.get(f"{API}extension-installs/{install}/frame")
    assert answer.status_code == expected, answer.text
    return answer.json()


def test_publishing_needs_the_platforms_signature_and_a_review(
    client: TestClient, kc: FakeKeycloak, shop: Shop, stage7_db: Engine
) -> None:
    content = pack()
    good = shop.sign(content)
    other = shop.sign(pack(version="1.0.1"))
    for wrong in (other, {**good, "keyId": "nexus-extension:v9"}, {**good, "value": b64encode(b"0" * 64).decode()}):
        with pytest.raises(ValueError, match="signature"):
            extension.publish(stage7_db, shop.settings, content, wrong)
    version = shop.publish(content)
    with pytest.raises(ValueError, match="already published"):
        shop.publish(content)
    with pytest.raises(ValueError, match="another publisher"):
        shop.publish(pack(version="2.0.0", publisher="Somebody Else"))
    with pytest.raises(ValueError, match="needs platform"):
        shop.publish(pack(version="2.0.0", minPlatformVersion="999.0.0"))
    owner(client, kc)
    assert read(client, "marketplace-extensions") == []
    send(client, "POST", "extension-installs", {"versionId": version}, 404)
    some = {**dict.fromkeys(extension.CHECKS, True), "accessible": False}
    with pytest.raises(ValueError, match="every check"):
        extension.decide(stage7_db, version, "usr-reviewer", "approved", some, None)
    shop.approve(version)
    with pytest.raises(ValueError, match="no open review"):
        shop.approve(version)
    [row] = read(client, "extension-versions")
    assert row["signature"] == good and row["apiScopes"] == ["m01.institution.read"]
    assert "content" not in row


def test_an_extension_runs_shut_in(client: TestClient, kc: FakeKeycloak, shop: Shop, stage7_db: Engine) -> None:
    owner(client, kc)
    version = shop.publish(pack())
    shop.approve(version)
    install = _install(client, version, ["m01.institution.read"])
    [found] = read(client, "installed-extensions")
    assert found == {"id": install, "extensionId": read(client, "marketplace-extensions")[0]["id"]}
    url = _frame(client, install)["url"]
    client.cookies.clear()  # the frame sends none
    page = client.get(url)
    policy = page.headers["content-security-policy"]
    assert 'sandbox="allow-scripts"' in page.text and f"frame-src https://app.test{url}app/;" in policy
    inner = client.get(f"{url}app/index.html")
    policy = inner.headers["content-security-policy"]
    assert inner.text.startswith(f'<!doctype html><script src="{url}app/nexus.js"></script>') and inner.text.endswith(
        PAGE
    )
    assert "sandbox allow-scripts;" in policy and "connect-src 'none'" in policy
    assert "allow-same-origin" not in policy + page.text and inner.headers["x-content-type-options"] == "nosniff"
    assert b"window.nexus" in client.get(f"{url}app/nexus.js").content
    assert client.get(f"{url}app/none.js").status_code == 404
    drawing = client.get(f"{url}app/logo.svg")
    assert drawing.status_code == 200 and "script-src 'none'" in drawing.headers["content-security-policy"]
    assert client.get(f"{url}app/manifest.json").status_code == 404
    forged = url.rstrip("/")[:-2] + "AA/"
    assert client.get(forged).status_code == 401 and client.get(f"{forged}app/index.html").status_code == 401

    # A package that was changed in the database does not run.
    runtime._checked.clear()
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE extension_packages SET content = :c"), {"c": pack({"app/index.html": "evil"})})
    assert client.get(f"{url}app/index.html").status_code == 404
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE extension_packages SET content = :c"), {"c": pack()})
    owner(client, kc)
    shop.settings.extension_public_keys = {}  # its key is no longer trusted
    _frame(client, install, 409)


def test_removing_or_withdrawing_stops_it_at_once(client: TestClient, kc: FakeKeycloak, shop: Shop) -> None:
    owner(client, kc)
    version = shop.publish(pack())
    shop.approve(version)
    install = _install(client, version, ["m01.institution.read"])
    url, head = _frame(client, install)["url"], {"X-Nexus-Extension": install}
    assert client.get(f"{API}tenant", headers=head).status_code == 200
    extension.set_status(shop.engine, "demo-names", "withdrawn")
    assert client.get(f"{url}app/index.html").status_code == 404
    assert client.get(f"{API}tenant", headers=head).status_code == 403
    extension.set_status(shop.engine, "demo-names", "unlisted")  # still installed here
    assert client.get(f"{url}app/index.html").status_code == 200
    send(client, "POST", f"extension-installs/{install}/remove", None, 200)
    assert client.get(f"{url}app/index.html").status_code == 404
    assert client.get(f"{API}tenant", headers=head).status_code == 403
    _frame(client, install, 409)


def test_an_extension_reads_only_what_was_approved(client: TestClient, kc: FakeKeycloak, shop: Shop) -> None:
    owner(client, kc)
    version = shop.publish(pack())
    shop.approve(version)
    install = _install(client, version, ["m01.institution.read", "m15.structure.read"])
    head = {"X-Nexus-Extension": install}

    def ask(path: str, method: str = "GET") -> int:
        return client.request(method, API + path, headers=head).status_code

    assert ask("tenant") == 200
    assert ask("subjects") == 403  # approved, but not named as an API scope
    assert client.get(f"{API}users").status_code == 200 and ask("users") == 403
    for closed in ("me", "sessions", "extension-installs", "fee-payments", "tenant-export"):
        assert ask(closed) in (403, 404), closed
    assert ask("me") == 403
    assert ask("tenant", "POST") in (403, 405) and ask(f"extension-installs/{install}/remove", "POST") == 403
    for wrong in ("none", "", "a' OR '1'='1"):
        assert client.get(f"{API}tenant", headers={"X-Nexus-Extension": wrong}).status_code == 403

    # The person's own rights still count: a guardian may see this page, but does not hold the right.
    tom, amira = "tom.walsh@riverside.example.edu", "amira.shah@riverside.example.edu"
    for email, answer in ((tom, 200), (amira, 200), ("grace.bennett@family.test", 403)):
        person(client, kc, email)
        assert client.get(f"{API}tenant").status_code == 200 and ask("tenant") == answer, email

    # Someone who may approve for the north campus only gives nothing to the south campus or the whole group.
    north = json.dumps([{"code": "m01.institution.read", "kind": "campus", "targetId": "cmp-rv-north"}])
    with shop.engine.begin() as conn:
        conn.execute(text("UPDATE extension_installs SET grants = CAST(:g AS jsonb)"), {"g": north})
    for email, answer in ((tom, 200), (amira, 403), ("helen.carter@riverside.example.edu", 403)):
        person(client, kc, email)
        assert ask("tenant") == answer, email
    client.cookies.clear()
    assert ask("tenant") == 401


def test_the_command_line(tmp_path: Path, shop: Shop, monkeypatch: pytest.MonkeyPatch) -> None:
    package = tmp_path / "demo.zip"
    package.write_bytes(pack())
    parser = extension._parser()
    assert "demo-names" in extension._run(parser.parse_args(["check", str(package)]), shop.settings)
    signature = tmp_path / "demo.sig.json"
    signature.write_text(json.dumps(shop.sign(package.read_bytes())), encoding="utf-8")
    url = shop.engine.url.render_as_string(hide_password=False)
    cell = shop.settings.model_copy(update={"migrate_database_url": type(shop.settings.migrate_database_url)(url)})
    version = extension._run(parser.parse_args(["publish", str(package), str(signature)]), cell)
    done = ["review", version, "approved", "--reviewer", "usr-1", "--malware-scan-clean", "--permissions-justified"]
    with pytest.raises(ValueError, match="every check"):
        extension._run(parser.parse_args(done), cell)
    assert extension._run(parser.parse_args([*done, "--accessible"]), cell) == "done"
    assert extension._run(parser.parse_args(["status", "demo-names", "listed"]), cell) == "done"
