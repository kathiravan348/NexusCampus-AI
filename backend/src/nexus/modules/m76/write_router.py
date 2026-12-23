"""M76 asking for, approving, installing and removing an extension (NEX-767, D272)."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.modules.m75.service import grantable
from nexus.modules.m76.models import Extension, Install, Version
from nexus.modules.m76.router import APPROVE, INSTALL, PASSED
from nexus.modules.m76.schemas import (
    ExtensionApprovalIn,
    ExtensionInstallOut,
    ExtensionRejectionIn,
    ExtensionRequestIn,
)
from nexus.modules.online import Writer, conflict, invalid_field, not_found, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m76"])
Asker = Annotated[Writer, Depends(online_writer("M76", INSTALL), scope="function")]
Approver = Annotated[Writer, Depends(online_writer("M76", APPROVE), scope="function")]


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


async def _offered(writer: Writer, version_id: str) -> Version | None:
    """The version, while its extension is offered and this very version passed its review."""
    stmt = select(Version).join(Extension, Extension.id == Version.extension_id)
    found: Version | None = await writer.auth.ctx.db.scalar(
        stmt.where(Version.id == version_id, Extension.status == "listed", Version.id.in_(PASSED))
    )
    return found


async def _done(writer: Writer, row: Install, *fields: str) -> ExtensionInstallOut:
    await writer.audit("extensionInstall", row.id, *fields)
    return out(ExtensionInstallOut, row)


@router.post("/extension-installs", status_code=201)
async def ask(writer: Asker, request: Request) -> ExtensionInstallOut:
    body = parse(ExtensionRequestIn, await request.body())
    version = await _offered(writer, body.version_id)
    if version is None:
        raise not_found()  # unknown, withdrawn and unreviewed look the same: a tenant learns nothing about it
    db = writer.auth.ctx.db
    open_states = ("requested", "approved", "installed")
    if await db.scalar(
        select(Install.id).where(Install.extension_id == version.extension_id, Install.status.in_(open_states))
    ):
        raise conflict()
    assert writer.staff_id is not None
    row = Install(
        id=new_id("exi"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        extension_id=version.extension_id,
        version_id=version.id,
        status="requested",
        granted_permissions=[],
        grants=[],
        requested_by_staff_profile_id=writer.staff_id,
        created_at=_now(),
    )
    db.add(row)
    return await _done(writer, row, "versionId", "status")


@router.post("/extension-installs/{row_id}/approve")
async def approve(writer: Approver, request: Request, row_id: str) -> ExtensionInstallOut:
    """Only rights the version declares and this person can hand on; each keeps the places the person holds it at."""
    row = await own_row(writer.auth, Install, row_id)
    wanted = parse(ExtensionApprovalIn, await request.body()).granted_permissions
    version = await _offered(writer, row.version_id) if row.status == "requested" else None
    if version is None:
        raise conflict()
    allowed = {item.code: item.places for item in await grantable(writer.auth)}
    if not set(wanted) <= allowed.keys() & {entry["permission"] for entry in version.permissions}:
        raise invalid_field("grantedPermissions")
    row.status, row.granted_permissions = "approved", wanted
    row.grants = [
        {"code": code, "kind": place.kind, "targetId": place.target_id} for code in wanted for place in allowed[code]
    ]
    row.approved_by_staff_profile_id, row.approved_at = writer.staff_id, _now()
    return await _done(writer, row, "status", "grantedPermissions", "approvedByStaffProfileId", "approvedAt")


@router.post("/extension-installs/{row_id}/reject")
async def reject(writer: Approver, request: Request, row_id: str) -> ExtensionInstallOut:
    """Refuses a request, or takes an approval back until it is installed."""
    row = await own_row(writer.auth, Install, row_id)
    body = parse(ExtensionRejectionIn, await request.body())
    if row.status not in ("requested", "approved"):
        raise conflict()
    row.status, row.rejection_reason = "rejected", body.reason
    row.granted_permissions, row.grants = [], []
    row.approved_by_staff_profile_id, row.approved_at = None, None
    return await _done(
        writer, row, "status", "grantedPermissions", "approvedByStaffProfileId", "approvedAt", "rejectionReason"
    )


@router.post("/extension-installs/{row_id}/install")
async def install(writer: Asker, row_id: str) -> ExtensionInstallOut:
    row = await own_row(writer.auth, Install, row_id)
    if row.status != "approved" or await _offered(writer, row.version_id) is None:
        raise conflict()
    row.status, row.installed_at = "installed", _now()
    return await _done(writer, row, "status", "installedAt")


@router.post("/extension-installs/{row_id}/remove")
async def remove(writer: Asker, row_id: str) -> ExtensionInstallOut:
    """Works whatever became of the extension in the marketplace: what is installed can always be removed."""
    row = await own_row(writer.auth, Install, row_id)
    if row.status != "installed":
        raise conflict()
    row.status, row.removed_at = "removed", _now()
    row.granted_permissions, row.grants = [], []
    return await _done(writer, row, "status", "grantedPermissions", "removedAt")
