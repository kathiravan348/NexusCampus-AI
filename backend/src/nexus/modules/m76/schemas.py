"""M76 response and input contracts (`frontend/packages/contracts/src/extensions.ts`)."""

import re
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BeforeValidator, Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import WriteInput, _trimmed

ExtensionKind = Literal["module", "theme", "language_pack"]
InstallStatus = Literal["requested", "approved", "installed", "rejected", "removed"]
_CODE = re.compile(r"[mp](0[1-9]|[1-9][0-9])\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*")


def _code(value: str) -> str:
    if not _CODE.fullmatch(value) or "sealed" in value or "secret" in value:
        raise ValueError("Sealed data and secrets are forbidden")
    return value


def _unique(values: list[str]) -> list[str]:
    if len(set(values)) != len(values):
        raise ValueError("Values must be unique")
    return values


class ExtensionOut(Contract):
    id: str
    slug: str
    kind: ExtensionKind
    name: str
    publisher: str
    summary: str
    status: Literal["listed", "unlisted", "withdrawn"]
    created_at: datetime


class ExtensionPermission(Contract):
    permission: str
    reason: str


class ExtensionSignature(Contract):
    algorithm: Literal["ed25519"]
    key_id: str
    value: str


class ExtensionVersionOut(Contract):
    id: str
    extension_id: str
    version: str
    package_file_id: str
    sha256: str
    signature: ExtensionSignature
    permissions: list[ExtensionPermission]
    api_scopes: list[str]
    locales: list[str]
    kind: ExtensionKind
    min_platform_version: str
    published_at: datetime


class ReviewChecks(Contract):
    signature_valid: bool
    malware_scan_clean: bool
    permissions_justified: bool
    accessible: bool


class ExtensionReviewOut(Contract):
    id: str
    version_id: str
    status: Literal["pending", "approved", "rejected", "changes_requested"]
    checks: ReviewChecks
    reviewer_id: str | None
    notes: str | None
    decided_at: datetime | None


class ExtensionInstallOut(Contract):
    id: str
    tenant_id: str
    extension_id: str
    version_id: str
    status: InstallStatus
    granted_permissions: list[str]
    requested_by_staff_profile_id: str
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    installed_at: datetime | None
    removed_at: datetime | None
    rejection_reason: str | None
    created_at: datetime


class ExtensionRequestIn(WriteInput):
    version_id: Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]


class ExtensionApprovalIn(WriteInput):
    granted_permissions: Annotated[
        list[Annotated[str, AfterValidator(_code)]], Field(max_length=50), AfterValidator(_unique)
    ]


class ExtensionRejectionIn(WriteInput):
    reason: Annotated[str, BeforeValidator(_trimmed(300))]
