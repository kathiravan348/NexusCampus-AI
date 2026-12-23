"""M77 build pipeline (D299): the machine that compiles gets no key, and the signature is OpenBao's own."""

import argparse
import asyncio
import base64
import re
import zipfile
from collections.abc import Coroutine
from datetime import timedelta
from hashlib import sha256
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import pytest
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.serialization import pkcs7
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import Engine, text

from nexus.core.storage import FakeStore
from nexus.core.vault import FakeVault
from nexus.devtools import mobile_app
from nexus.modules.m77 import pipeline
from nexus.modules.m77.bundle import _line
from nexus.modules.m77.pipeline import Tools
from nexus.modules.m77.project import AppProject, write_project
from nexus.modules.m77.signing import make_key
from nexus.modules.m78.pages import now
from nexus.settings import get_settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import SCHOOL, TENANT, audited, insert, staff_of
from tests.db.stage7 import stage7_db as stage7_db

ADDRESS = "https://campus.example.org"
LONG = "base/assets/" + "அ" * 40 + ".txt"


def run[T](work: Coroutine[Any, Any, T]) -> T:
    return asyncio.run(work, loop_factory=asyncio.SelectorEventLoop)


@pytest.fixture
def tools(test_db: DbUrls, stage7_db: Engine) -> Tools:
    return Tools(test_db.owner_url, FakeStore(get_settings()), FakeVault())


@pytest.fixture
def app(tools: Tools, stage7_db: Engine, tmp_path: Path) -> str:
    Image.new("RGB", (600, 600), "#123456").save(tmp_path / "icon.png")
    words = ["add", TENANT, SCHOOL, "--name", 'St. Mary\'s "Hill" <b>', "--short-name", "@Hill",
             "--bundle-id", "org.example.hill", "--icon", str(tmp_path / "icon.png"),
             "--language", "en-IN", "--platform", "android", "--platform", "ios"]  # fmt: skip
    made = command(tools, *words)
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE mobile_app_profiles SET status = 'active'"))
    return made


def command(tools: Tools, *words: str) -> str:
    args: argparse.Namespace = mobile_app._parser().parse_args(words)
    return str(run(args.run(tools, args)))


def ask(engine: Engine, build: str, app: str, platform: str = "android", number: int = 1, days: int = 0) -> str:
    with engine.begin() as conn:
        key = conn.scalar(
            text("SELECT id FROM mobile_app_signing_keys WHERE platform = :p AND status = 'active'"), {"p": platform}
        )
        insert(conn, "mobile_app_builds", id=build, tenant_id=TENANT, profile_id=app, platform=platform,
               version=f"1.{number}.0", build_number=number, pwa_version="7.0.0", signing_key_id=key, status="queued",
               requested_by_staff_profile_id=staff_of(conn),
               requested_at=now() - timedelta(days=days))  # fmt: skip
    return build


def state(engine: Engine, build: str) -> tuple[Any, ...]:
    with engine.connect() as conn:
        stmt = "SELECT status, failure_key, artifact_file_id IS NOT NULL FROM mobile_app_builds WHERE id = :b"
        return tuple(conn.execute(text(stmt), {"b": build}).one())


def bundle(path: Path, **more: bytes) -> Path:
    files = {"BundleConfig.pb": b"1", "base/manifest/AndroidManifest.xml": b"2", LONG: b"3",
             "META-INF/OLD.SF": b"old", "META-INF/OLD.RSA": b"old", **more}  # fmt: skip
    with zipfile.ZipFile(path, "w") as target:
        for name, content in files.items():
            target.writestr(name, content)
    return path


def checked(path: Path, certificate: x509.Certificate) -> set[str]:
    """What a store does: signature over the list, the list over the manifest, the manifest over every file."""
    with zipfile.ZipFile(path) as signed:
        manifest, listed, block = (signed.read(f"META-INF/{n}") for n in ("MANIFEST.MF", "NEXUS.SF", "NEXUS.RSA"))
        files = {n: signed.read(n) for n in signed.namelist() if not n.startswith("META-INF/")}
    assert pkcs7.load_der_pkcs7_certificates(block) == [certificate]
    public = certificate.public_key()
    assert isinstance(public, RSAPublicKey)
    public.verify(block[-512:], listed, PKCS1v15(), SHA256())

    def digest(data: bytes) -> str:
        return base64.b64encode(sha256(data).digest()).decode()

    assert f"SHA-256-Digest-Manifest: {digest(manifest)}\r\n".encode() in listed
    assert all(len(line) <= 72 for line in manifest.split(b"\r\n"))
    named = {}
    for section in manifest.split(b"\r\n\r\n")[1:-1]:
        whole = section + b"\r\n\r\n"
        rows = dict(line.split(": ", 1) for line in section.replace(b"\r\n ", b"").decode().split("\r\n"))
        assert _line("SHA-256-Digest", digest(whole)).encode() in listed
        named[rows["Name"]] = rows["SHA-256-Digest"]
    assert named == {name: digest(content) for name, content in files.items()}
    return set(files)


def test_from_request_to_file(tools: Tools, app: str, stage7_db: Engine, tmp_path: Path) -> None:
    folder = tmp_path / "project"
    assert command(tools, "next", str(folder)) == "nothing to build" and not folder.exists()
    ask(stage7_db, "mab-1", app)
    build = run(pipeline.take_next(tools, ADDRESS, folder))
    assert build is not None and state(stage7_db, "mab-1")[0] == "building"
    written = {path.relative_to(folder).as_posix(): path for path in folder.rglob("*") if path.is_file()}
    assert "app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" in written
    everything = "".join(path.read_text("utf-8") for path in written.values() if path.suffix != ".png")
    assert 'versionName = "1.1.0"' in everything and not re.search(r"(?i)password|postgres|vault|PRIVATE", everything)
    assert run(pipeline.take_next(tools, ADDRESS, tmp_path / "second")) is None

    raw = bundle(tmp_path / "raw.aab")
    command(tools, "finish", "mab-1", str(raw))
    assert state(stage7_db, "mab-1") == ("succeeded", None, True)
    signed = tmp_path / "signed.aab"
    command(tools, "fetch", "mab-1", str(signed))
    with stage7_db.connect() as conn:
        stmt = "SELECT certificate FROM mobile_app_signing_keys WHERE platform = 'android'"
        certificate = x509.load_der_x509_certificate(conn.scalar(text(stmt)))
        assert audited(conn, "mab-1") == ["status", "artifactFileId", "finishedAt"]
    assert LONG in checked(signed, certificate)
    with pytest.raises(FileExistsError):
        command(tools, "fetch", "mab-1", str(signed))
    with pytest.raises(ValueError, match="succeeded"):
        command(tools, "finish", "mab-1", str(raw))
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE mobile_app_signing_keys SET status = 'revoked', rotated_at = now()"))
    with pytest.raises(ValueError, match="no app"):
        command(tools, "fetch", "mab-1", str(tmp_path / "leaked.aab"))


def test_what_does_not_work_ends_with_a_reason(tools: Tools, app: str, stage7_db: Engine, tmp_path: Path) -> None:
    ask(stage7_db, "mab-ios", app, "ios")
    ask(stage7_db, "mab-old", app, days=2)
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE mobile_app_builds SET status = 'building' WHERE id = 'mab-old'"))
    assert run(pipeline.take_next(tools, ADDRESS, tmp_path / "a")) is None
    assert state(stage7_db, "mab-ios")[:2] == ("failed", "m77.build.failure.platform")
    assert state(stage7_db, "mab-old")[:2] == ("failed", "m77.build.failure.other")

    ask(stage7_db, "mab-2", app, number=2)
    with pytest.raises(ValueError, match="https"):
        run(pipeline.take_next(tools, "http://localhost:5173", tmp_path / "b"))
    assert state(stage7_db, "mab-2")[0] == "failed"
    ask(stage7_db, "mab-3", app, number=3)
    run(pipeline.take_next(tools, ADDRESS, tmp_path / "c"))
    raw = tmp_path / "raw.zip"
    with zipfile.ZipFile(raw, "w") as target:
        target.writestr("x", b"x")
    with pytest.raises(ValueError, match="not an Android app bundle"):
        command(tools, "finish", "mab-3", str(raw))
    assert state(stage7_db, "mab-3")[0] == "building"
    command(tools, "fail", "mab-3", "compile")
    assert state(stage7_db, "mab-3")[:2] == ("failed", "m77.build.failure.compile")
    ask(stage7_db, "mab-4", app, number=4)
    run(pipeline.take_next(tools, ADDRESS, tmp_path / "d"))
    with stage7_db.begin() as conn:  # somebody stops it while it is compiled
        conn.execute(text("UPDATE mobile_app_builds SET status = 'cancelled', finished_at = now() WHERE id = 'mab-4'"))
    with pytest.raises(ValueError, match="cancelled"):
        command(tools, "finish", "mab-4", str(bundle(tmp_path / "raw.aab")))


def test_a_name_cannot_break_the_project(tmp_path: Path) -> None:
    icon = tmp_path / "i.png"
    Image.new("RGBA", (512, 512)).save(icon)
    evil = "?a'\"\\</string><x>&"
    write_project(
        AppProject("org.example.a", evil, "@x", "1.0.0", 1, ADDRESS, ("#111111",) * 2, ("#222222",) * 2,
                   icon.read_bytes()), tmp_path / "p"
    )  # fmt: skip
    values = tmp_path / "p" / "app" / "src" / "main" / "res" / "values" / "strings.xml"
    rows = {row.get("name"): row.text for row in ElementTree.parse(values).getroot()}  # noqa: S314  # our own file
    assert rows["app_name"] == "\\?a\\'\\\"\\\\</string><x>&" and rows["short_name"] == "\\@x"
    assert rows["host"] == "campus.example.org"
    ElementTree.parse(tmp_path / "p" / "app" / "src" / "main" / "AndroidManifest.xml")  # noqa: S314


def test_store_pages_and_answers(tools: Tools, app: str, stage7_db: Engine, tmp_path: Path) -> None:
    Image.new("RGB", (400, 800)).save(tmp_path / "s.png")
    (tmp_path / "text.txt").write_text("A long text.", encoding="utf-8")
    page = ["listing", app, "--platform", "android", "--language", "en-IN", "--title", "Hill", "--short", "Our app.",
            "--privacy-url", f"{ADDRESS}/privacy", "--support-url", f"{ADDRESS}/help",
            "--text", str(tmp_path / "text.txt")]  # fmt: skip
    shot = ["--picture", str(tmp_path / "s.png")]
    with pytest.raises(ValueError, match="2 to 10"):
        command(tools, *page, *shot)
    assert command(tools, *page, *shot, *shot).startswith("mal")
    with pytest.raises(ValueError, match="already"):
        command(tools, *page, *shot, *shot)
    ask(stage7_db, "mab-1", app)
    with stage7_db.begin() as conn:
        insert(conn, "mobile_app_releases", id="mar-1", tenant_id=TENANT, build_id="mab-1", platform="android",
               track="internal", store_provider="play_store", status="submitted",
               submitted_by_staff_profile_id=staff_of(conn), submitted_at=now(),
               created_at=now())  # fmt: skip
    with pytest.raises(ValueError, match="reason"):
        command(tools, "release", "mar-1", "rejected")
    command(tools, "release", "mar-1", "in_review")
    command(tools, "release", "mar-1", "released", "--store-id", "42")
    with pytest.raises(ValueError, match="released"):
        command(tools, "release", "mar-1", "rejected", "--reason", "No.")


def test_phones_learn_which_apps_belong_here(client: TestClient, tools: Tools, app: str, stage7_db: Engine) -> None:
    def links() -> Any:
        answer = client.get("/.well-known/assetlinks.json")
        assert answer.status_code == 200 and "set-cookie" not in answer.headers
        return answer.json()

    command(tools, "store-key", app, ":".join(["AB"] * 32))
    (own,) = links()
    assert own["target"]["package_name"] == "org.example.hill"
    prints = own["target"]["sha256_cert_fingerprints"]
    assert len(prints) == 2 and ":".join(["AB"] * 32) in prints  # the store's own, and ours for Android only
    with stage7_db.begin() as conn:
        conn.execute(text("UPDATE mobile_app_profiles SET status = 'retired'"))
    assert links() == []


def test_an_app_is_made_once_and_with_a_real_picture(tools: Tools, app: str, stage7_db: Engine, tmp_path: Path) -> None:
    (tmp_path / "bad.png").write_bytes(b"<svg onload=alert(1)>")
    with pytest.raises(ValueError, match="not a PNG"):
        mobile_app.picture(tmp_path / "bad.png", icon=True)
    words = ["add", TENANT, SCHOOL, "--name", "A", "--short-name", "A", "--icon", str(tmp_path / "icon.png"),
             "--language", "en-IN", "--platform", "android"]  # fmt: skip
    with pytest.raises(ValueError, match="already"):
        command(tools, *words, "--bundle-id", "org.example.two")
    with pytest.raises(ValueError, match="three parts"):
        command(tools, *words, "--bundle-id", 'org.example"')
    with stage7_db.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM mobile_app_signing_keys")) == 2


def test_the_vault_never_gives_the_key(tools: Tools) -> None:
    der, _ = run(make_key(tools.vault, TENANT, "x", "App"))
    assert b"PRIVATE" not in der and x509.load_der_x509_certificate(der).subject.rfc4514_string() == "CN=App"
