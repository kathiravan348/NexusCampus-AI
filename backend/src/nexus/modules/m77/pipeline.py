"""The steps of one app build (NEX-699, D299): take the next request, write its project, sign the result, keep it.

They run with the owner's database address, by the build commands only. Whoever compiles the project never sees a key.
"""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import timedelta
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.ids import new_id
from nexus.core.storage import ObjectStore
from nexus.core.tenancy import TENANT_SETTING, TenantContext
from nexus.core.vault import Vault
from nexus.modules.m01.models import Institution
from nexus.modules.m03.contrast import DEFAULT_COLORS
from nexus.modules.m03.service import site_theme
from nexus.modules.m77.bundle import sign_bundle
from nexus.modules.m77.models import UNDER_WAY, AppBuild, AppFile, AppProfile, SigningKey
from nexus.modules.m77.project import AppProject, write_project
from nexus.modules.m77.signing import vault_key
from nexus.modules.m78.pages import now

BUNDLE = "application/octet-stream"
STUCK_AFTER = timedelta(days=1)
FAILURES = {
    "signing": "m77.build.failure.signing",
    "compile": "m77.build.failure.compile",
    "platform": "m77.build.failure.platform",
    "other": "m77.build.failure.other",
}


@dataclass(frozen=True)
class Tools:
    owner_url: str
    store: ObjectStore
    vault: Vault


@asynccontextmanager
async def tenant_session(owner_url: str, tenant: str) -> AsyncIterator[AsyncSession]:
    engine = create_async_engine(owner_url)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db, db.begin():
            await db.execute(text("SELECT set_config(:n, :t, true)"), {"n": TENANT_SETTING, "t": tenant})
            yield db
    finally:
        await engine.dispose()


async def tenant_of(owner_url: str, table: str, row_id: str) -> str:
    """The tenant of a row somebody named on the command line."""
    engine = create_async_engine(owner_url)
    try:
        async with engine.connect() as conn:
            stmt = text(f"SELECT tenant_id FROM {table} WHERE id = :id")  # noqa: S608  # a fixed name
            found = await conn.scalar(stmt, {"id": row_id})
    finally:
        await engine.dispose()
    if found is None:
        raise ValueError(f"{row_id} is not known")
    return str(found)


async def note(db: AsyncSession, tenant: str, action: str, target: tuple[str, str], *fields: str) -> None:
    kind, row_id = target
    event = AuditInput(action=action, actor_kind="system", target_type=kind, target_id=row_id, changes=changes(*fields))
    await record_audit(db, TenantContext(tenant), event)


async def keep(
    db: AsyncSession, store: ObjectStore, tenant: str, kind: str, content_type: str, content: bytes
) -> AppFile:
    key = store.new_key(tenant, "m77")
    await asyncio.to_thread(store.put, tenant, key, BytesIO(content), content_type)
    row = AppFile(
        id=new_id("maf"),
        tenant_id=tenant,
        kind=kind,
        object_key=key,
        content_type=content_type,
        size_bytes=len(content),
        sha256=sha256(content).hexdigest(),
        created_at=now(),
    )
    db.add(row)
    await db.flush()
    return row


async def _end(db: AsyncSession, build: AppBuild, reason: str) -> None:
    build.status, build.failure_key, build.finished_at = "failed", FAILURES[reason], now()
    await note(db, build.tenant_id, "m77.build.failed", ("mobileAppBuild", build.id), "status", "failureKey")


async def _claim(owner_url: str) -> AppBuild | None:
    """The oldest waiting request. One nobody finished within a day is given up first, so its app is not blocked."""
    engine = create_async_engine(owner_url)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db, db.begin():
            waiting = (
                select(AppBuild).where(AppBuild.status.in_(UNDER_WAY)).order_by(AppBuild.requested_at, AppBuild.id)
            )
            chosen = None
            for build in (await db.scalars(waiting.with_for_update(skip_locked=True))).all():
                await db.execute(text("SELECT set_config(:n, :t, true)"), {"n": TENANT_SETTING, "t": build.tenant_id})
                if build.platform != "android":
                    await _end(db, build, "platform")
                elif build.status == "building":
                    if build.requested_at < now() - STUCK_AFTER:
                        await _end(db, build, "other")
                elif chosen is None:
                    chosen, build.status = build, "building"
                    await note(db, build.tenant_id, "m77.build.started", ("mobileAppBuild", build.id), "status")
                await db.flush()
            return chosen
    finally:
        await engine.dispose()


async def take_next(tools: Tools, address: str, folder: Path) -> AppBuild | None:
    """Writes the project of the next build to `folder`; `None` when nobody waits."""
    if await asyncio.to_thread(folder.exists):
        raise ValueError(f"{folder} is already there")
    build = await _claim(tools.owner_url)
    if build is None:
        return None
    try:
        async with tenant_session(tools.owner_url, build.tenant_id) as db:
            app = await db.get_one(AppProfile, build.profile_id)
            icon = await db.get_one(AppFile, app.icon_file_id)
            institution = await db.get_one(Institution, app.institution_id)
            theme = await site_theme(db, institution.group_id, app.theme_id)
        content = await asyncio.to_thread(lambda: tools.store.open_read(build.tenant_id, icon.object_key).read())
        if sha256(content).hexdigest() != icon.sha256:
            raise ValueError("the icon is not the one that was kept")
        light, dark = ({**DEFAULT_COLORS["light"], **theme.light}, {**DEFAULT_COLORS["dark"], **theme.dark})
        project = AppProject(
            bundle_id=app.bundle_id,
            app_name=app.app_name,
            short_name=app.short_name,
            version=build.version,
            number=build.build_number,
            address=address,
            theme=(light["brand-primary"], dark["brand-primary"]),
            background=(light["bg-surface"], dark["bg-surface"]),
            icon=content,
        )
        await asyncio.to_thread(write_project, project, folder)
    except BaseException:
        await give_up(tools.owner_url, build.id, "other")
        raise
    return build


async def give_up(owner_url: str, build_id: str, reason: str) -> None:
    async with tenant_session(owner_url, await tenant_of(owner_url, "mobile_app_builds", build_id)) as db:
        await _end(db, await _running(db, build_id), reason)


async def _running(db: AsyncSession, build_id: str) -> AppBuild:
    """Locked, so nobody stops the build while its result is kept."""
    build = await db.get_one(AppBuild, build_id, with_for_update=True)
    if build.status != "building":
        raise ValueError(f"the build is {build.status}, not building")
    return build


async def finish(tools: Tools, build_id: str, unsigned: Path) -> AppFile:
    """Signs the compiled bundle in OpenBao, keeps it and marks the build as done."""
    tenant = await tenant_of(tools.owner_url, "mobile_app_builds", build_id)
    with TemporaryDirectory() as folder:
        signed = Path(folder) / "app.aab"
        async with tenant_session(tools.owner_url, tenant) as db:
            build = await _running(db, build_id)
            key = await db.get_one(SigningKey, build.signing_key_id)
            if key.status == "revoked":
                raise ValueError("the signing key was withdrawn")
            name = vault_key(tenant, key.key_id)
            await sign_bundle(unsigned, signed, tools.vault, name, key.certificate)
            row = await keep(db, tools.store, tenant, "build", BUNDLE, signed.read_bytes())
            build.status, build.artifact_file_id, build.finished_at = "succeeded", row.id, now()
            await note(
                db, tenant, "m77.build.finished", ("mobileAppBuild", build.id), "status", "artifactFileId", "finishedAt"
            )
    return row
