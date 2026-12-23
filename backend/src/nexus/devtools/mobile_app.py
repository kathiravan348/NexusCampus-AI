"""`nexus-app …`: the operator's side of the institutions' apps (NEX-699, D299).

add          makes an app with its first signing keys
listing      adds a store page with its pictures
next FOLDER  takes the oldest waiting build and writes its Android project
finish       signs the compiled bundle and keeps it          fail  gives a build up
fetch        copies a finished bundle to a file, for the person who uploads it
release      records what the store said about a release     store-key  the store's own certificate
"""

import argparse
import asyncio
import re
import sys
from collections.abc import Awaitable, Callable
from io import BytesIO
from pathlib import Path

import httpx2
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.core.storage import S3Store
from nexus.core.timing import utf8_console
from nexus.core.validation import is_locale
from nexus.core.vault import HttpVault
from nexus.modules.m01.models import Institution
from nexus.modules.m03.models import Theme
from nexus.modules.m77 import pipeline
from nexus.modules.m77.models import BUNDLE_ID, AppBuild, AppFile, AppProfile, AppRelease, SigningKey, StoreListing
from nexus.modules.m77.pipeline import Tools, keep, note, tenant_of, tenant_session
from nexus.modules.m77.signing import make_key
from nexus.modules.m78.models import Site
from nexus.modules.m78.pages import now
from nexus.modules.m78.schemas import https_url
from nexus.settings import get_settings

NEXT_STATES = {
    "in_review": ("submitted",),
    "released": ("submitted", "in_review"),
    "rejected": ("submitted", "in_review"),
}


def picture(path: Path, *, icon: bool) -> bytes:
    """Read and written again as PNG, so nothing but the picture is kept."""
    try:
        with Image.open(path, formats=("PNG", "JPEG")) as image:
            width, height = image.size
            if icon and (width != height or not 512 <= width <= 2048):
                raise ValueError("the icon must be a square of 512 to 2048 pixels")
            if not icon and not (min(width, height) >= 320 and max(width, height) <= 3840):
                raise ValueError("a picture must be 320 to 3840 pixels on each side")
            result = BytesIO()
            (image.convert("RGBA").resize((512, 512)) if icon else image.convert("RGB")).save(result, "PNG")
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError(f"{path} is not a PNG or JPEG picture") from exc
    return result.getvalue()


async def add(tools: Tools, args: argparse.Namespace) -> str:
    locales, platforms = args.language, sorted(set(args.platform))
    if not 1 <= len(locales) <= 10 or len(set(locales)) != len(locales) or not all(map(is_locale, locales)):
        raise ValueError("name 1 to 10 different languages, such as en-IN")
    if not re.fullmatch(BUNDLE_ID.strip("^$"), args.bundle_id) or len(args.bundle_id) > 155:
        raise ValueError("the app id needs at least three parts, such as org.example.school")
    icon = picture(args.icon, icon=True)
    async with tenant_session(tools.owner_url, args.tenant) as db:
        institution = await db.get(Institution, args.institution)
        if institution is None or institution.tenant_id != args.tenant:
            raise ValueError("this tenant has no such institution")
        if await db.scalar(select(AppProfile.id).where(AppProfile.institution_id == institution.id)):
            raise ValueError("this institution has an app already")
        site = await db.scalar(select(Site).where(Site.institution_id == institution.id))
        targets = [("institution", institution.id), ("group", institution.group_id), ("platform", None)]
        themes = (await db.scalars(select(Theme).where(Theme.tenant_id == args.tenant))).all()
        fits = [t.id for target in targets for t in themes if (t.scope_kind, t.scope_target_id) == target]
        if not fits:
            raise ValueError("this tenant has no theme")
        file = await keep(db, tools.store, args.tenant, "icon", "image/png", icon)
        app = AppProfile(
            id=new_id("map"),
            tenant_id=args.tenant,
            institution_id=institution.id,
            app_name=args.name.strip(),
            short_name=args.short_name.strip(),
            bundle_id=args.bundle_id,
            theme_id=site.theme_id if site is not None else fits[0],
            icon_file_id=file.id,
            site_id=site.id if site is not None else None,
            default_locale=locales[0],
            locales=locales,
            platforms=platforms,
            status="draft",
            created_at=now(),
            updated_at=now(),
        )
        db.add(app)
        await db.flush()
        await note(db, args.tenant, "m77.app.created", ("mobileAppProfile", app.id), "bundleId", "platforms", "locales")
        for platform in platforms:
            key_id = new_id("mkr")
            certificate, fingerprint = await make_key(tools.vault, args.tenant, key_id, app.app_name)
            key = SigningKey(
                id=new_id("mak"),
                tenant_id=args.tenant,
                profile_id=app.id,
                platform=platform,
                key_id=key_id,
                fingerprint_sha256=fingerprint,
                certificate=certificate,
                status="active",
                created_at=now(),
            )
            db.add(key)
            await db.flush()
            await note(db, args.tenant, "m77.signingKey.created", ("mobileAppSigningKey", key.id), "keyId", "status")
    return app.id


async def listing(tools: Tools, args: argparse.Namespace) -> str:
    if not 2 <= len(args.picture) <= 10:
        raise ValueError("a store page needs 2 to 10 pictures")
    pictures = [picture(path, icon=False) for path in args.picture]
    tenant = await tenant_of(tools.owner_url, "mobile_app_profiles", args.app)
    async with tenant_session(tools.owner_url, tenant) as db:
        app = await db.get_one(AppProfile, args.app)
        if args.platform not in app.platforms or args.language not in app.locales or app.status == "retired":
            raise ValueError("the app does not have this platform or language, or is retired")
        place = (StoreListing.profile_id == app.id, StoreListing.platform == args.platform)
        if await db.scalar(select(StoreListing.id).where(*place, StoreListing.locale == args.language)):
            raise ValueError("this store page is there already")
        files = [await keep(db, tools.store, tenant, "screenshot", "image/png", content) for content in pictures]
        row = StoreListing(
            id=new_id("mal"),
            tenant_id=tenant,
            profile_id=app.id,
            platform=args.platform,
            locale=args.language,
            title=args.title.strip(),
            short_description=args.short.strip(),
            description=args.text.read_text(encoding="utf-8").strip(),
            privacy_policy_url=https_url(args.privacy_url),
            support_url=https_url(args.support_url),
            screenshot_file_ids=[file.id for file in files],
            updated_at=now(),
        )
        db.add(row)
        await db.flush()
        await note(db, tenant, "m77.listing.created", ("mobileAppListing", row.id), "platform", "locale")
    return row.id


async def take_next(tools: Tools, args: argparse.Namespace) -> str:
    build = await pipeline.take_next(tools, get_settings().app_public_url, args.folder)
    if build is None:
        return "nothing to build"
    return f"{build.id}  {build.version}  compile with: gradle bundleRelease (in {args.folder})"


async def finish(tools: Tools, args: argparse.Namespace) -> str:
    return (await pipeline.finish(tools, args.build, args.bundle)).id


async def fail(tools: Tools, args: argparse.Namespace) -> str:
    await pipeline.give_up(tools.owner_url, args.build, args.reason)
    return "failed"


async def fetch(tools: Tools, args: argparse.Namespace) -> str:
    tenant = await tenant_of(tools.owner_url, "mobile_app_builds", args.build)
    async with tenant_session(tools.owner_url, tenant) as db:
        build = await db.get_one(AppBuild, args.build)
        file = await db.get(AppFile, build.artifact_file_id) if build.artifact_file_id else None
        key = await db.get_one(SigningKey, build.signing_key_id)
        if file is None or key.status == "revoked":
            raise ValueError("this build has no app that may be used")
    content = await asyncio.to_thread(lambda: tools.store.open_read(tenant, file.object_key).read())
    with args.target.open("xb") as target:  # never over a file that is there
        target.write(content)
    return str(args.target)


async def release(tools: Tools, args: argparse.Namespace) -> str:
    if (args.state == "rejected") != (args.reason is not None):
        raise ValueError("a reason belongs to a rejected release, and only there")
    tenant = await tenant_of(tools.owner_url, "mobile_app_releases", args.release)
    async with tenant_session(tools.owner_url, tenant) as db:
        row = await db.get_one(AppRelease, args.release, with_for_update=True)
        if row.status not in NEXT_STATES[args.state]:
            raise ValueError(f"the release is {row.status}")
        row.status, row.rejection_reason = args.state, args.reason.strip()[:500] if args.reason else None
        row.released_at = now() if args.state == "released" else None
        row.external_release_id = args.store_id or row.external_release_id
        fields = ("status", "externalReleaseId", "releasedAt", "rejectionReason")
        await note(db, tenant, "m77.release.updated", ("mobileAppRelease", row.id), *fields)
    return str(args.state)


async def store_key(tools: Tools, args: argparse.Namespace) -> str:
    """A store may sign the app again with its own key; phones then see that certificate."""
    fingerprint = args.fingerprint.replace(":", "").lower()
    if not re.fullmatch(r"[0-9a-f]{64}", fingerprint):
        raise ValueError("expected the SHA-256 fingerprint of the store's certificate")
    tenant = await tenant_of(tools.owner_url, "mobile_app_profiles", args.app)
    async with tenant_session(tools.owner_url, tenant) as db:
        app = await db.get_one(AppProfile, args.app)
        app.store_fingerprint_sha256 = fingerprint
        await note(db, tenant, "m77.app.storeKeySet", ("mobileAppProfile", app.id), "storeFingerprintSha256")
    return "saved"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Apps of institutions.")
    steps = parser.add_subparsers(dest="step", required=True)

    def step(
        name: str, run: Callable[[Tools, argparse.Namespace], Awaitable[str]], *words: str
    ) -> argparse.ArgumentParser:
        made = steps.add_parser(name)
        made.set_defaults(run=run)
        for word in words:
            made.add_argument(word)
        return made

    new = step("add", add, "tenant", "institution")
    for name in ("--name", "--short-name", "--bundle-id"):
        new.add_argument(name, required=True)
    new.add_argument("--icon", type=Path, required=True)
    new.add_argument("--language", action="append", required=True)
    new.add_argument("--platform", action="append", required=True, choices=("android", "ios"))
    page = step("listing", listing, "app")
    page.add_argument("--platform", required=True, choices=("android", "ios"))
    for name in ("--language", "--title", "--short", "--privacy-url", "--support-url"):
        page.add_argument(name, required=True)
    page.add_argument("--text", type=Path, required=True, help="a file with the long description")
    page.add_argument("--picture", type=Path, action="append", required=True)
    step("next", take_next).add_argument("folder", type=Path)
    step("finish", finish, "build").add_argument("bundle", type=Path)
    step("fail", fail, "build").add_argument("reason", choices=sorted(pipeline.FAILURES))
    step("fetch", fetch, "build").add_argument("target", type=Path)
    said = step("release", release, "release")
    said.add_argument("state", choices=sorted(NEXT_STATES))
    said.add_argument("--reason")
    said.add_argument("--store-id")
    step("store-key", store_key, "app", "fingerprint")
    return parser


async def _run(args: argparse.Namespace) -> str:
    settings = get_settings()
    async with httpx2.AsyncClient(timeout=30) as http:
        url = settings.migrate_database_url.get_secret_value()
        return await args.run(Tools(url, S3Store(settings), HttpVault(settings, http)), args)  # type: ignore[no-any-return]


def main() -> None:
    utf8_console()
    try:
        print(asyncio.run(_run(_parser().parse_args()), loop_factory=asyncio.SelectorEventLoop))
    except ValueError as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
