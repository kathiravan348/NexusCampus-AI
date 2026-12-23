"""M77 response and input contracts (`frontend/packages/contracts/src/mobile-apps.ts`). None carries key material."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BeforeValidator, Field

from nexus.core.schemas import Contract
from nexus.modules.m08.schemas import Locale
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m78.schemas import HttpsUrl

Platform = Literal["ios", "android"]
Track = Literal["internal", "beta", "production"]
ProfileStatus = Literal["draft", "active", "retired"]
KeyStatus = Literal["active", "rotated", "revoked"]
BuildStatus = Literal["queued", "building", "succeeded", "failed", "cancelled"]
ReleaseStatus = Literal["ready", "submitted", "in_review", "released", "rejected", "withdrawn"]


class ProfileOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    app_name: str
    short_name: str
    bundle_id: str
    theme_id: str
    icon_file_id: str
    site_id: str | None
    default_locale: str
    locales: list[str]
    platforms: list[Platform]
    status: ProfileStatus
    created_at: datetime
    updated_at: datetime


class SigningKeyOut(Contract):
    id: str
    tenant_id: str
    profile_id: str
    platform: Platform
    key_id: str
    fingerprint_sha256: str
    status: KeyStatus
    created_at: datetime
    rotated_at: datetime | None


class BuildOut(Contract):
    id: str
    tenant_id: str
    profile_id: str
    platform: Platform
    version: str
    build_number: int
    pwa_version: str
    signing_key_id: str
    requested_by_staff_profile_id: str
    status: BuildStatus
    artifact_file_id: str | None
    failure_key: str | None
    requested_at: datetime
    finished_at: datetime | None


class ListingOut(Contract):
    id: str
    profile_id: str
    platform: Platform
    locale: str
    title: str
    short_description: str
    description: str
    privacy_policy_url: str
    support_url: str
    screenshot_file_ids: list[str]
    updated_at: datetime


class ReleaseOut(Contract):
    id: str
    tenant_id: str
    build_id: str
    platform: Platform
    track: Track
    store_provider: str
    external_release_id: str | None
    status: ReleaseStatus
    submitted_by_staff_profile_id: str | None
    submitted_at: datetime | None
    released_at: datetime | None
    rejection_reason: str | None
    created_at: datetime


class ProfileIn(WriteInput):
    app_name: Annotated[str, BeforeValidator(_trimmed(30))]
    short_name: Annotated[str, BeforeValidator(_trimmed(12))]
    default_locale: Locale


class ProfileStatusIn(WriteInput):
    status: Literal["active", "retired"]


class ListingIn(WriteInput):
    title: Annotated[str, BeforeValidator(_trimmed(30))]
    short_description: Annotated[str, BeforeValidator(_trimmed(80))]
    description: Annotated[str, BeforeValidator(_trimmed(4000))]
    privacy_policy_url: HttpsUrl
    support_url: HttpsUrl


class BuildIn(WriteInput):
    profile_id: RecordId
    platform: Platform
    version: Annotated[str, Field(pattern=r"^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}\z")]


class ReleaseIn(WriteInput):
    build_id: RecordId
    track: Track


class KeyReplaceIn(WriteInput):
    leaked: bool
