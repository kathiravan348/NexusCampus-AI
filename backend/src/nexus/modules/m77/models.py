"""M77 mappings (revision 0146, D244, D275, D298). Of a signing key it keeps a reference and a certificate."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

PLATFORMS = ("ios", "android")
PROFILE_STATES = ("draft", "active", "retired")
KEY_STATES = ("active", "rotated", "revoked")
BUILD_STATES = ("queued", "building", "succeeded", "failed", "cancelled")
UNDER_WAY = ("queued", "building")
TRACKS = ("internal", "beta", "production")
RELEASE_STATES = ("ready", "submitted", "in_review", "released", "rejected", "withdrawn")
FILE_KINDS = ("icon", "screenshot", "build")
BUNDLE_ID = r"^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){2,}$"
SEMVER = r"^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$"
_at = sa.DateTime(timezone=True)


class AppFile(Row, Base):
    """An icon, a store picture or a finished app in the private store. Only the build commands add them (NEX-699)."""

    __tablename__ = "mobile_app_files"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobile_app_files_ref_tenant"),
        sa.CheckConstraint(_one_of("kind", FILE_KINDS), name="kind"),
        sa.CheckConstraint("sha256 ~ '^[0-9a-f]{64}$' AND size_bytes > 0", name="content"),
    )

    kind: Mapped[str] = mapped_column(sa.String(16))
    object_key: Mapped[str] = mapped_column(sa.String(300))
    content_type: Mapped[str] = mapped_column(sa.String(100))
    size_bytes: Mapped[int] = mapped_column(sa.BigInteger())
    sha256: Mapped[str] = mapped_column(sa.String(64))
    created_at: Mapped[datetime] = mapped_column(_at)


class AppProfile(Row, Base):
    """One app per institution. Its app id is known to the stores, so it is used once anywhere and never changes."""

    __tablename__ = "mobile_app_profiles"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        _ref("site_id", "websites"),
        _ref("icon_file_id", "mobile_app_files"),
        sa.ForeignKeyConstraint(["theme_id"], ["themes.id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobile_app_profiles_ref_tenant"),
        sa.UniqueConstraint("institution_id", name="uq_mobile_app_profiles_institution"),
        sa.UniqueConstraint("bundle_id", name="uq_mobile_app_profiles_bundle"),
        sa.CheckConstraint(_label("app_name", 30), name="app_name"),
        sa.CheckConstraint(_label("short_name", 12), name="short_name"),
        sa.CheckConstraint(f"bundle_id ~ '{BUNDLE_ID}' AND length(bundle_id) <= 155", name="bundle_id"),
        sa.CheckConstraint("cardinality(locales) BETWEEN 1 AND 10 AND default_locale = ANY (locales)", name="locales"),
        sa.CheckConstraint(
            "cardinality(platforms) BETWEEN 1 AND 2 AND platforms <@ ARRAY['ios', 'android']::text[] "
            "AND (cardinality(platforms) = 1 OR platforms[1] <> platforms[2])",
            name="platforms",
        ),
        sa.CheckConstraint("store_fingerprint_sha256 ~ '^[0-9a-f]{64}$'", name="store_fingerprint"),
        sa.CheckConstraint(_one_of("status", PROFILE_STATES), name="status"),
        sa.CheckConstraint("updated_at >= created_at", name="times"),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    app_name: Mapped[str] = mapped_column(sa.Text())
    short_name: Mapped[str] = mapped_column(sa.Text())
    bundle_id: Mapped[str] = mapped_column(sa.String(155))
    theme_id: Mapped[str] = mapped_column(sa.String(128))
    icon_file_id: Mapped[str] = mapped_column(sa.String(128))
    site_id: Mapped[str | None] = mapped_column(sa.String(128))
    #: The certificate a store signs the app with again, when it does; the operator enters it (NEX-699).
    store_fingerprint_sha256: Mapped[str | None] = mapped_column(sa.String(64))
    default_locale: Mapped[str] = mapped_column(sa.String(35))
    locales: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    platforms: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    status: Mapped[str] = mapped_column(sa.String(16))
    created_at: Mapped[datetime] = mapped_column(_at)
    updated_at: Mapped[datetime] = mapped_column(_at)


class SigningKey(Row, Base):
    """`key_id` names the key in OpenBao. The certificate is public: every copy of the app carries it."""

    __tablename__ = "mobile_app_signing_keys"
    __table_args__ = (
        _ref("profile_id", "mobile_app_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobile_app_signing_keys_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "key_id", name="uq_mobile_app_signing_keys_key"),
        sa.CheckConstraint(_one_of("platform", PLATFORMS), name="platform"),
        sa.CheckConstraint("fingerprint_sha256 ~ '^[0-9a-f]{64}$'", name="fingerprint"),
        sa.CheckConstraint(_one_of("status", KEY_STATES), name="status"),
        sa.CheckConstraint("(status = 'active') = (rotated_at IS NULL) AND rotated_at >= created_at", name="ended"),
        sa.Index(
            "uq_mobile_app_signing_keys_active",
            "profile_id",
            "platform",
            unique=True,
            postgresql_where=sa.text("status = 'active'"),
        ),
    )

    profile_id: Mapped[str] = mapped_column(sa.String(128))
    platform: Mapped[str] = mapped_column(sa.String(16))
    key_id: Mapped[str] = mapped_column(sa.String(128))
    fingerprint_sha256: Mapped[str] = mapped_column(sa.String(64))
    certificate: Mapped[bytes] = mapped_column(sa.LargeBinary())
    status: Mapped[str] = mapped_column(sa.String(16))
    created_at: Mapped[datetime] = mapped_column(_at)
    rotated_at: Mapped[datetime | None] = mapped_column(_at)


class AppBuild(Row, Base):
    __tablename__ = "mobile_app_builds"
    __table_args__ = (
        _ref("profile_id", "mobile_app_profiles"),
        _ref("signing_key_id", "mobile_app_signing_keys"),
        _ref("requested_by_staff_profile_id", "role_profiles"),
        _ref("artifact_file_id", "mobile_app_files"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobile_app_builds_ref_tenant"),
        sa.UniqueConstraint("profile_id", "platform", "build_number", name="uq_mobile_app_builds_number"),
        sa.CheckConstraint(_one_of("platform", PLATFORMS), name="platform"),
        sa.CheckConstraint(f"version ~ '{SEMVER}' AND pwa_version ~ '{SEMVER}'", name="versions"),
        sa.CheckConstraint("build_number >= 1", name="build_number"),
        sa.CheckConstraint(_one_of("status", BUILD_STATES), name="status"),
        sa.CheckConstraint(
            "(status = 'succeeded') = (artifact_file_id IS NOT NULL) "
            "AND (status = 'failed') = (failure_key IS NOT NULL) "
            f"AND ({_one_of('status', UNDER_WAY)}) = (finished_at IS NULL) AND finished_at >= requested_at",
            name="finished",
        ),
        sa.Index(
            "uq_mobile_app_builds_under_way",
            "profile_id",
            "platform",
            unique=True,
            postgresql_where=sa.text("status IN ('queued', 'building')"),
        ),
    )

    profile_id: Mapped[str] = mapped_column(sa.String(128))
    platform: Mapped[str] = mapped_column(sa.String(16))
    version: Mapped[str] = mapped_column(sa.String(64))
    build_number: Mapped[int] = mapped_column(sa.Integer())
    pwa_version: Mapped[str] = mapped_column(sa.String(64))
    signing_key_id: Mapped[str] = mapped_column(sa.String(128))
    requested_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    artifact_file_id: Mapped[str | None] = mapped_column(sa.String(128))
    failure_key: Mapped[str | None] = mapped_column(sa.String(200))
    requested_at: Mapped[datetime] = mapped_column(_at)
    finished_at: Mapped[datetime | None] = mapped_column(_at)


class StoreListing(Row, Base):
    """The contract has no tenant id here; the table has one, so row security covers it too (D244)."""

    __tablename__ = "mobile_app_listings"
    __table_args__ = (
        _ref("profile_id", "mobile_app_profiles"),
        sa.UniqueConstraint("profile_id", "platform", "locale", name="uq_mobile_app_listings_place"),
        sa.CheckConstraint(_one_of("platform", PLATFORMS), name="platform"),
        sa.CheckConstraint(
            f"{_label('title', 30)} AND {_label('short_description', 80)} AND {_label('description', 4000)}",
            name="texts",
        ),
        sa.CheckConstraint("privacy_policy_url ~* '^https://' AND support_url ~* '^https://'", name="urls"),
        sa.CheckConstraint("cardinality(screenshot_file_ids) BETWEEN 2 AND 10", name="screenshots"),
    )

    profile_id: Mapped[str] = mapped_column(sa.String(128))
    platform: Mapped[str] = mapped_column(sa.String(16))
    locale: Mapped[str] = mapped_column(sa.String(35))
    title: Mapped[str] = mapped_column(sa.Text())
    short_description: Mapped[str] = mapped_column(sa.Text())
    description: Mapped[str] = mapped_column(sa.Text())
    privacy_policy_url: Mapped[str] = mapped_column(sa.Text())
    support_url: Mapped[str] = mapped_column(sa.Text())
    screenshot_file_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    updated_at: Mapped[datetime] = mapped_column(_at)


class AppRelease(Row, Base):
    """Whoever sends a build to a store is on the row; nothing is sent without a person (D216 rule 7)."""

    __tablename__ = "mobile_app_releases"
    __table_args__ = (
        _ref("build_id", "mobile_app_builds"),
        _ref("submitted_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(_one_of("platform", PLATFORMS), name="platform"),
        sa.CheckConstraint(_one_of("track", TRACKS), name="track"),
        sa.CheckConstraint("store_provider ~ '^[a-z][a-z0-9_]{1,39}$'", name="store_provider"),
        sa.CheckConstraint(_one_of("status", RELEASE_STATES), name="status"),
        sa.CheckConstraint(
            "(status = 'ready') = (submitted_by_staff_profile_id IS NULL) "
            "AND (status = 'ready') = (submitted_at IS NULL)",
            name="submitted",
        ),
        sa.CheckConstraint(
            "(status = 'released') = (released_at IS NOT NULL) AND released_at >= submitted_at", name="released"
        ),
        sa.CheckConstraint("(status = 'rejected') = (rejection_reason IS NOT NULL)", name="rejected"),
        sa.Index(
            "uq_mobile_app_releases_track",
            "build_id",
            "track",
            unique=True,
            postgresql_where=sa.text("status IN ('ready', 'submitted', 'in_review', 'released')"),
        ),
    )

    build_id: Mapped[str] = mapped_column(sa.String(128))
    platform: Mapped[str] = mapped_column(sa.String(16))
    track: Mapped[str] = mapped_column(sa.String(16))
    store_provider: Mapped[str] = mapped_column(sa.String(40))
    external_release_id: Mapped[str | None] = mapped_column(sa.String(200))
    status: Mapped[str] = mapped_column(sa.String(16))
    submitted_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    submitted_at: Mapped[datetime | None] = mapped_column(_at)
    released_at: Mapped[datetime | None] = mapped_column(_at)
    rejection_reason: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(_at)
