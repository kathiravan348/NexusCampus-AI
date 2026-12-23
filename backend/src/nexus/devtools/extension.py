"""`nexus-extension check|sign|publish|review|status`: how an extension gets into the marketplace (M76, D295).

`sign` runs where the platform's OpenBao is; `publish`, `review` and `status` run with the owner connection of a cell,
because the application itself may only read the marketplace. Nothing here gives an extension a right: that is done by a
person of each institution.
"""

import argparse
import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import httpx2
from sqlalchemy import Engine, create_engine, insert, select, update

from nexus.commands import load_public_keys, public_key_file
from nexus.core.ids import new_id
from nexus.core.timing import utf8_console
from nexus.core.vault import HttpVault
from nexus.modules.m76.models import Extension, PackageFile, Review, Version
from nexus.modules.m76.package import open_package, sign_package, signature_valid
from nexus.settings import Settings, get_settings

SIGNING_KEY = "nexus-extension"
CHECKS = {
    "malwareScanClean": "malware_scan_clean",
    "permissionsJustified": "permissions_justified",
    "accessible": "accessible",
}


def _number(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("-")[0].split("."))


def publish(engine: Engine, settings: Settings, content: bytes, signature: dict[str, str]) -> str:
    """Adds a version with a review that is still open; returns the version's id. A new extension is not listed yet."""
    package = open_package(content)
    manifest = package.manifest
    trusted = load_public_keys(settings.extension_public_keys)
    if not signature_valid(signature, trusted, manifest.slug, manifest.version, package.sha256):
        raise ValueError("the signature does not belong to this package, or its key is not trusted here")
    if _number(manifest.min_platform_version) > _number(settings.app_version):
        raise ValueError(f"the package needs platform {manifest.min_platform_version}")
    now, version_id = datetime.now(UTC), new_id("exv")
    with engine.begin() as conn:
        known = conn.execute(select(Extension).where(Extension.slug == manifest.slug).with_for_update()).one_or_none()
        if known is None:
            extension_id = new_id("mex")
            conn.execute(
                insert(Extension).values(
                    id=extension_id,
                    slug=manifest.slug,
                    kind=manifest.kind,
                    name=manifest.name,
                    publisher=manifest.publisher,
                    summary=manifest.summary,
                    status="unlisted",
                    created_at=now,
                )
            )
        elif (known.publisher, known.kind) != (manifest.publisher, manifest.kind):
            raise ValueError("this name belongs to another publisher or kind")
        else:
            extension_id = known.id
            taken = select(Version.id).where(Version.extension_id == extension_id, Version.version == manifest.version)
            if conn.scalar(taken) is not None:
                raise ValueError("this version is already published; a version never changes")
        conn.execute(
            insert(Version).values(
                id=version_id,
                extension_id=extension_id,
                version=manifest.version,
                package_file_id=new_id("fil"),
                sha256=package.sha256,
                signature={key: signature[key] for key in ("algorithm", "keyId", "value")},
                permissions=[item.model_dump() for item in manifest.permissions],
                api_scopes=manifest.api_scopes,
                locales=[],
                kind=manifest.kind,
                min_platform_version=manifest.min_platform_version,
                published_at=now,
            )
        )
        conn.execute(insert(PackageFile).values(version_id=version_id, content=content))
        checks = {"signatureValid": True, **dict.fromkeys(CHECKS, False)}
        conn.execute(insert(Review).values(id=new_id("exr"), version_id=version_id, status="pending", checks=checks))
    return version_id


def decide(
    engine: Engine, version_id: str, reviewer: str, status: str, passed: dict[str, bool], notes: str | None
) -> None:
    """A person's decision on an open review. Approving needs every check; the database refuses it otherwise."""
    if status == "approved" and not all(passed.values()):
        raise ValueError("approving needs every check to have passed")
    if status != "approved" and not (notes or "").strip():
        raise ValueError("say why with --notes")
    with engine.begin() as conn:
        done = conn.execute(
            update(Review)
            .where(Review.version_id == version_id, Review.status == "pending")
            .values(
                status=status,
                checks={"signatureValid": True, **passed},
                reviewer_id=reviewer,
                notes=(notes or "").strip() or None,
                decided_at=datetime.now(UTC),
            )
        )
        if done.rowcount != 1:
            raise ValueError("this version has no open review")


def set_status(engine: Engine, slug: str, status: str) -> None:
    """`withdrawn` also stops the extension wherever it is installed; installs stay until a person removes them."""
    with engine.begin() as conn:
        if conn.execute(update(Extension).where(Extension.slug == slug).values(status=status)).rowcount != 1:
            raise ValueError("no extension with this name")


async def _sign(settings: Settings, content: bytes) -> tuple[dict[str, str], dict[str, str]]:
    async with httpx2.AsyncClient(timeout=30) as http:
        vault = HttpVault(settings, http)
        await vault.create_signing_key(SIGNING_KEY)  # nothing happens when it is there
        return await sign_package(vault, SIGNING_KEY, open_package(content)), await public_key_file(vault, SIGNING_KEY)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Check, sign, publish and review marketplace extensions.")
    steps = parser.add_subparsers(dest="step", required=True)
    for name in ("check", "sign", "publish"):
        steps.add_parser(name).add_argument("package", type=Path)
    steps.choices["publish"].add_argument("signature", type=Path)
    review = steps.add_parser("review")
    review.add_argument("version_id")
    review.add_argument("status", choices=("approved", "rejected", "changes_requested"))
    review.add_argument("--reviewer", required=True)
    review.add_argument("--notes")
    for option in CHECKS.values():
        review.add_argument(f"--{option.replace('_', '-')}", action="store_true")
    status = steps.add_parser("status")
    status.add_argument("slug")
    status.add_argument("status", choices=("listed", "unlisted", "withdrawn"))
    return parser


def _run(args: argparse.Namespace, settings: Settings) -> str:
    if args.step == "check":
        return open_package(args.package.read_bytes()).manifest.model_dump_json(indent=2)
    if args.step == "sign":
        signature, keys = asyncio.run(_sign(settings, args.package.read_bytes()))
        print(f"NEXUS_EXTENSION_PUBLIC_KEYS={json.dumps(keys)}", file=sys.stderr)  # what cells must trust
        return json.dumps(signature)
    engine = create_engine(settings.migrate_database_url.get_secret_value())
    try:
        if args.step == "publish":
            signature = json.loads(args.signature.read_text(encoding="utf-8"))
            return publish(engine, settings, args.package.read_bytes(), signature)
        if args.step == "review":
            passed = {check: getattr(args, option) for check, option in CHECKS.items()}
            decide(engine, args.version_id, args.reviewer, args.status, passed, args.notes)
        else:
            set_status(engine, args.slug, args.status)
        return "done"
    finally:
        engine.dispose()


def main() -> None:
    utf8_console()
    try:
        print(_run(_parser().parse_args(), get_settings()))
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
