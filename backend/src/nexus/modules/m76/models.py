"""M76 mappings (revision 0142). The catalogue is platform content shared by all tenants: the app may only read it.
An install belongs to one tenant (D242, D272, D294)."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

EXTENSION_KINDS = ("module", "theme", "language_pack")
INSTALL_STATES = ("requested", "approved", "installed", "rejected", "removed")
_SEMVER = r"{0} ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' AND length({0}) <= 64"
_CHECKS = " AND ".join(
    f"jsonb_typeof(checks->'{name}') = 'boolean'"
    for name in ("signatureValid", "malwareScanClean", "permissionsJustified", "accessible")
)


class Extension(Base):
    __tablename__ = "marketplace_extensions"
    __table_args__ = (
        sa.UniqueConstraint("slug", name="uq_marketplace_extensions_slug"),
        sa.CheckConstraint("slug ~ '^[a-z][a-z0-9-]{2,63}$'", name="slug"),
        sa.CheckConstraint(_one_of("kind", EXTENSION_KINDS), name="kind"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint(_label("publisher", 200), name="publisher"),
        sa.CheckConstraint(_label("summary", 500), name="summary"),
        sa.CheckConstraint("status IN ('listed', 'unlisted', 'withdrawn')", name="status"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    slug: Mapped[str] = mapped_column(sa.String(64))
    kind: Mapped[str] = mapped_column(sa.String(16))
    name: Mapped[str] = mapped_column(sa.Text())
    publisher: Mapped[str] = mapped_column(sa.Text())
    summary: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.String(16))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Version(Base):
    """One signed package; it never changes after it was published."""

    __tablename__ = "extension_versions"
    __table_args__ = (
        sa.ForeignKeyConstraint(["extension_id"], ["marketplace_extensions.id"]),
        sa.UniqueConstraint("id", "extension_id", name="uq_extension_versions_ref_extension"),
        sa.UniqueConstraint("extension_id", "version", name="uq_extension_versions_version"),
        sa.CheckConstraint(_SEMVER.format("version"), name="version"),
        sa.CheckConstraint(_SEMVER.format("min_platform_version"), name="min_platform_version"),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name="sha256"),
        sa.CheckConstraint("signature->>'algorithm' = 'ed25519'", name="signature"),
        sa.CheckConstraint(_one_of("kind", EXTENSION_KINDS), name="kind"),
        sa.CheckConstraint(
            "jsonb_typeof(permissions) = 'array' AND jsonb_array_length(permissions) <= 50", name="permissions"
        ),
        sa.CheckConstraint("cardinality(api_scopes) <= 50", name="api_scopes"),
        sa.CheckConstraint("cardinality(locales) <= 20", name="locales"),
        sa.CheckConstraint("(kind = 'language_pack') = (cardinality(locales) > 0)", name="language_pack"),
        sa.CheckConstraint(
            "kind <> 'theme' OR (permissions = '[]'::jsonb AND cardinality(api_scopes) = 0)", name="theme"
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    extension_id: Mapped[str] = mapped_column(sa.String(128))
    version: Mapped[str] = mapped_column(sa.String(64))
    package_file_id: Mapped[str] = mapped_column(sa.String(128))
    sha256: Mapped[str] = mapped_column(sa.String(64))
    signature: Mapped[dict[str, str]] = mapped_column(JSONB())
    permissions: Mapped[list[dict[str, str]]] = mapped_column(JSONB())
    api_scopes: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    locales: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    kind: Mapped[str] = mapped_column(sa.String(16))
    min_platform_version: Mapped[str] = mapped_column(sa.String(64))
    published_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class PackageFile(Base):
    """The signed ZIP itself (revision 0143). It never changes; its digest stands in the version."""

    __tablename__ = "extension_packages"
    __table_args__ = (
        sa.ForeignKeyConstraint(["version_id"], ["extension_versions.id"]),
        sa.CheckConstraint("octet_length(content) BETWEEN 1 AND 5000000", name="content"),
    )

    version_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    content: Mapped[bytes] = mapped_column(sa.LargeBinary())


class Review(Base):
    __tablename__ = "extension_reviews"
    __table_args__ = (
        sa.ForeignKeyConstraint(["version_id"], ["extension_versions.id"]),
        sa.CheckConstraint("status IN ('pending', 'approved', 'rejected', 'changes_requested')", name="status"),
        sa.CheckConstraint(_CHECKS, name="checks"),
        sa.CheckConstraint(
            "(status = 'pending') = (reviewer_id IS NULL) AND (status = 'pending') = (decided_at IS NULL)",
            name="decided",
        ),
        sa.CheckConstraint(
            "status <> 'approved' OR NOT jsonb_path_exists(checks, '$.* ? (@ != true)')", name="all_checks"
        ),
        sa.CheckConstraint("status NOT IN ('rejected', 'changes_requested') OR notes IS NOT NULL", name="has_notes"),
        sa.CheckConstraint(_label("notes", 2000), name="notes"),
        sa.Index("ix_extension_reviews_version", "version_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    version_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(24))
    checks: Mapped[dict[str, bool]] = mapped_column(JSONB())
    reviewer_id: Mapped[str | None] = mapped_column(sa.String(128))
    notes: Mapped[str | None] = mapped_column(sa.Text())
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class Install(Row, Base):
    """`grants` holds each given right with the places the approver held it at, so outside code never passes them."""

    __tablename__ = "extension_installs"
    __table_args__ = (
        _ref("requested_by_staff_profile_id", "role_profiles"),
        _ref("approved_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(
            ["version_id", "extension_id"], ["extension_versions.id", "extension_versions.extension_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_extension_installs_ref_tenant"),
        sa.CheckConstraint(_one_of("status", INSTALL_STATES), name="status"),
        sa.CheckConstraint("cardinality(granted_permissions) <= 50", name="granted"),
        sa.CheckConstraint("jsonb_typeof(grants) = 'array'", name="grants"),
        sa.CheckConstraint(
            "status IN ('approved', 'installed') OR (cardinality(granted_permissions) = 0 AND grants = '[]'::jsonb)",
            name="rights_end",
        ),
        sa.CheckConstraint(
            "(status IN ('approved', 'installed', 'removed')) = (approved_by_staff_profile_id IS NOT NULL) "
            "AND (approved_by_staff_profile_id IS NULL) = (approved_at IS NULL)",
            name="approved",
        ),
        sa.CheckConstraint("(status IN ('installed', 'removed')) = (installed_at IS NOT NULL)", name="installed"),
        sa.CheckConstraint("(status = 'removed') = (removed_at IS NOT NULL)", name="removed"),
        sa.CheckConstraint("removed_at >= installed_at", name="removed_order"),
        sa.CheckConstraint("(status = 'rejected') = (rejection_reason IS NOT NULL)", name="rejected"),
        sa.CheckConstraint(_label("rejection_reason", 300), name="rejection_reason"),
        sa.Index(
            "uq_extension_installs_open",
            "tenant_id",
            "extension_id",
            unique=True,
            postgresql_where=sa.text("status IN ('requested', 'approved', 'installed')"),
        ),
    )

    extension_id: Mapped[str] = mapped_column(sa.String(128))
    version_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    granted_permissions: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    grants: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    requested_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    installed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    removed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    rejection_reason: Mapped[str | None] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
