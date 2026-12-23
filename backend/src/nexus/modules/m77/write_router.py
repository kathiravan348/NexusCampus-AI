"""M77 changes (D275, D298): the app and its store texts, builds, sending a build to a store, replacing a key."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select

from nexus.core.ids import new_id
from nexus.core.permissions import Resource
from nexus.core.request_context import app_settings
from nexus.core.vault import Vault
from nexus.modules.m01.models import Institution
from nexus.modules.m77.models import UNDER_WAY, AppBuild, AppProfile, AppRelease, SigningKey, StoreListing
from nexus.modules.m77.router import MANAGE, SUBMIT
from nexus.modules.m77.schemas import (
    BuildIn,
    BuildOut,
    KeyReplaceIn,
    ListingIn,
    ListingOut,
    ProfileIn,
    ProfileOut,
    ProfileStatusIn,
    ReleaseIn,
    ReleaseOut,
    SigningKeyOut,
)
from nexus.modules.m77.signing import make_key
from nexus.modules.m78.pages import now
from nexus.modules.m83.keys import vault_of
from nexus.modules.online import Writer, conflict, forbidden, invalid_field, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m77"])
Manager = Annotated[Writer, Depends(online_writer("M77", MANAGE), scope="function")]
Sender = Annotated[Writer, Depends(online_writer("M77", SUBMIT), scope="function")]
KeyVault = Annotated[Vault, Depends(vault_of)]


async def _own_app(writer: Writer, permission: str, profile_id: str) -> AppProfile:
    """The right must cover the app's whole institution, as for its website (D296)."""
    app = await own_row(writer.auth, AppProfile, profile_id)
    stmt = select(Institution.group_id).where(Institution.id == app.institution_id)
    place = Resource(group_id=await writer.auth.ctx.db.scalar(stmt), institution_id=app.institution_id)
    if not writer.auth.grants.allows(permission, place):
        raise forbidden()
    return app


@router.patch("/mobile-app-profiles/{row_id}")
async def change(writer: Manager, request: Request, row_id: str) -> ProfileOut:
    app = await _own_app(writer, MANAGE, row_id)
    body = parse(ProfileIn, await request.body())
    if app.status == "retired":
        raise conflict()
    if body.default_locale not in app.locales:
        raise invalid_field("defaultLocale")
    app.app_name, app.short_name, app.default_locale = body.app_name, body.short_name, body.default_locale
    app.updated_at = now()
    await writer.audit("mobileAppProfile", app.id, "appName", "shortName", "defaultLocale")
    return out(ProfileOut, app)


@router.post("/mobile-app-profiles/{row_id}/status")
async def set_status(writer: Manager, request: Request, row_id: str) -> ProfileOut:
    """Draft → active → retired, never back. Retiring stops the builds that wait or run."""
    app = await _own_app(writer, MANAGE, row_id)
    status = parse(ProfileStatusIn, await request.body()).status
    if app.status != ("draft" if status == "active" else "active"):
        raise conflict()
    app.status, app.updated_at = status, now()
    await writer.audit("mobileAppProfile", app.id, "status")
    if status == "retired":
        waiting = select(AppBuild).where(AppBuild.profile_id == app.id, AppBuild.status.in_(UNDER_WAY))
        for build in (await writer.auth.ctx.db.scalars(waiting)).all():
            await _cancel(writer, build)
    return out(ProfileOut, app)


@router.patch("/mobile-app-listings/{row_id}")
async def change_listing(writer: Manager, request: Request, row_id: str) -> ListingOut:
    row = await own_row(writer.auth, StoreListing, row_id)
    app = await _own_app(writer, MANAGE, row.profile_id)
    body = parse(ListingIn, await request.body())
    if app.status == "retired":
        raise conflict()
    row.title, row.short_description, row.description = body.title, body.short_description, body.description
    row.privacy_policy_url, row.support_url, row.updated_at = body.privacy_policy_url, body.support_url, now()
    fields = ("title", "shortDescription", "description", "privacyPolicyUrl", "supportUrl")
    await writer.audit("mobileAppListing", row.id, *fields)
    return out(ListingOut, row)


def _number(version: str) -> tuple[int, ...]:
    """`1.10.0` is higher than `1.9.0`; a suffix does not count."""
    return tuple(int(part) for part in version.split("-")[0].split("."))


async def _active_key(writer: Writer, profile_id: str, platform: str) -> SigningKey | None:
    found: SigningKey | None = await writer.auth.ctx.db.scalar(
        select(SigningKey).where(
            SigningKey.profile_id == profile_id, SigningKey.platform == platform, SigningKey.status == "active"
        )
    )
    return found


@router.post("/mobile-app-builds", status_code=201)
async def ask_for_build(writer: Manager, request: Request) -> BuildOut:
    """The server gives the number, the web version and the key; the build worker takes it from here (NEX-699)."""
    body = parse(BuildIn, await request.body())
    app = await _own_app(writer, MANAGE, body.profile_id)
    key = await _active_key(writer, app.id, body.platform)
    db = writer.auth.ctx.db
    mine = select(AppBuild).where(AppBuild.profile_id == app.id, AppBuild.platform == body.platform)
    before = (await db.scalars(mine)).all()
    if (
        app.status != "active"
        or body.platform not in app.platforms
        or key is None
        or any(row.status in UNDER_WAY or _number(body.version) <= _number(row.version) for row in before)
    ):
        raise conflict()
    row = AppBuild(
        id=new_id("mab"),
        tenant_id=app.tenant_id,
        profile_id=app.id,
        platform=body.platform,
        version=body.version,
        build_number=max((row.build_number for row in before), default=0) + 1,
        pwa_version=app_settings(request).app_version,
        signing_key_id=key.id,
        requested_by_staff_profile_id=writer.staff_id,
        status="queued",
        requested_at=now(),
    )
    db.add(row)
    await db.flush()
    await writer.audit("mobileAppBuild", row.id, "platform", "version", "signingKeyId", "status")
    return out(BuildOut, row)


async def _cancel(writer: Writer, build: AppBuild) -> None:
    build.status, build.finished_at = "cancelled", now()
    await writer.audit("mobileAppBuild", build.id, "status", "finishedAt")


@router.post("/mobile-app-builds/{row_id}/cancel")
async def cancel(writer: Manager, row_id: str) -> BuildOut:
    build = await own_row(writer.auth, AppBuild, row_id)
    await _own_app(writer, MANAGE, build.profile_id)
    if build.status not in UNDER_WAY:
        raise conflict()
    await _cancel(writer, build)
    return out(BuildOut, build)


@router.post("/mobile-app-releases", status_code=201)
async def send(writer: Sender, request: Request) -> ReleaseOut:
    """Records who sends the build where (D275). Everyone gets only a build that testers had, and with a store page."""
    body = parse(ReleaseIn, await request.body())
    build = await own_row(writer.auth, AppBuild, body.build_id)
    app = await _own_app(writer, SUBMIT, build.profile_id)
    key = await own_row(writer.auth, SigningKey, build.signing_key_id)
    db = writer.auth.ctx.db
    listed = await db.scalar(
        select(func.count()).where(StoreListing.profile_id == app.id, StoreListing.platform == build.platform)
    )
    rows = (await db.scalars(select(AppRelease).where(AppRelease.build_id == build.id))).all()
    here = [row for row in rows if row.track == body.track]
    tested = any(row.track != "production" and row.status == "released" for row in rows)
    if (
        build.status != "succeeded"
        or app.status != "active"
        or key.status == "revoked"
        or any(row.status in ("submitted", "in_review", "released") for row in here)
        or (body.track == "production" and not (tested and listed))
    ):
        raise conflict()
    row = next((row for row in here if row.status == "ready"), None)
    if row is None:
        row = AppRelease(
            id=new_id("mar"),
            tenant_id=app.tenant_id,
            build_id=build.id,
            platform=build.platform,
            track=body.track,
            store_provider="app_store" if build.platform == "ios" else "play_store",
            created_at=now(),
        )
        db.add(row)
    row.status, row.submitted_by_staff_profile_id, row.submitted_at = "submitted", writer.staff_id, now()
    await db.flush()
    await writer.audit("mobileAppRelease", row.id, "buildId", "track", "status", "submittedByStaffProfileId")
    return out(ReleaseOut, row)


@router.post("/mobile-app-releases/{row_id}/withdraw")
async def withdraw(writer: Sender, row_id: str) -> ReleaseOut:
    row = await own_row(writer.auth, AppRelease, row_id)
    build = await own_row(writer.auth, AppBuild, row.build_id)
    await _own_app(writer, SUBMIT, build.profile_id)
    if row.status not in ("submitted", "in_review"):
        raise conflict()
    row.status = "withdrawn"
    await writer.audit("mobileAppRelease", row.id, "status")
    return out(ReleaseOut, row)


@router.post("/mobile-app-signing-keys/{row_id}/replace", status_code=201)
async def replace_key(writer: Sender, request: Request, row_id: str, vault: KeyVault) -> SigningKeyOut:
    """The new key is made in OpenBao; the answer is a reference. A leaked key is withdrawn: its builds go nowhere."""
    old = await own_row(writer.auth, SigningKey, row_id)
    app = await _own_app(writer, SUBMIT, old.profile_id)
    leaked = parse(KeyReplaceIn, await request.body()).leaked
    db = writer.auth.ctx.db
    waiting = select(AppBuild.id).where(AppBuild.signing_key_id == old.id, AppBuild.status.in_(UNDER_WAY))
    if old.status != "active" or await db.scalar(waiting.limit(1)) is not None:
        raise conflict()
    old.status, old.rotated_at = "revoked" if leaked else "rotated", now()
    await db.flush()  # its place must be free first
    key_id = new_id("mkr")
    certificate, fingerprint = await make_key(vault, app.tenant_id, key_id, app.app_name)
    row = SigningKey(
        id=new_id("mak"),
        tenant_id=app.tenant_id,
        profile_id=app.id,
        platform=old.platform,
        key_id=key_id,
        fingerprint_sha256=fingerprint,
        certificate=certificate,
        status="active",
        created_at=now(),
    )
    db.add(row)
    await db.flush()
    await writer.audit("mobileAppSigningKey", old.id, "status", "rotatedAt")
    await writer.audit("mobileAppSigningKey", row.id, "keyId", "status")
    return out(SigningKeyOut, row)
