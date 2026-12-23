"""M78 mappings (revision 0144, D243, D273, D296). A page knows its tenant itself, so row security covers it too."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label
from nexus.modules.m73.models import Row, _one_of, _ref

SITE_STATES = ("draft", "published", "offline")
PAGE_STATES = ("draft", "published", "archived")
PAGE_KINDS = ("standard", "admissions_landing", "news")
PATH = r"^/([a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*){0,3})?$"
HOST = r"^([a-z0-9-]{1,63}\.)+[a-z]{2,63}$"


class Site(Row, Base):
    """`domain_verified_at` is set by the domain check only; the site answers at its own name only while it is set."""

    __tablename__ = "websites"
    __table_args__ = (
        _ref("institution_id", "institutions"),
        sa.ForeignKeyConstraint(["theme_id"], ["themes.id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_websites_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "custom_domain", name="uq_websites_domain"),
        sa.CheckConstraint(_label("name", 200), name="name"),
        sa.CheckConstraint("cardinality(locales) BETWEEN 1 AND 10 AND default_locale = ANY (locales)", name="locales"),
        sa.CheckConstraint(f"custom_domain ~ '{HOST}' AND length(custom_domain) BETWEEN 4 AND 253", name="domain"),
        sa.CheckConstraint("domain_verified_at IS NULL OR custom_domain IS NOT NULL", name="domain_verified"),
        sa.CheckConstraint(_one_of("status", SITE_STATES), name="status"),
        sa.CheckConstraint("(status = 'published') = (published_at IS NOT NULL)", name="published"),
        # Only one site anywhere may answer at a name; a claim without proof keeps nobody else out.
        sa.Index(
            "uq_websites_verified_domain",
            "custom_domain",
            unique=True,
            postgresql_where=sa.text("domain_verified_at IS NOT NULL"),
        ),
    )

    institution_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    default_locale: Mapped[str] = mapped_column(sa.String(35))
    locales: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    custom_domain: Mapped[str | None] = mapped_column(sa.String(253))
    domain_verified_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    theme_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.String(16))
    published_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class WebPage(Row, Base):
    """At most one published page and one draft per site, language and path; the draft is its next version (D273)."""

    __tablename__ = "website_pages"
    __table_args__ = (
        _ref("site_id", "websites"),
        _ref("published_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_website_pages_ref_tenant"),
        sa.UniqueConstraint("site_id", "locale", "path", "version", name="uq_website_pages_version"),
        sa.CheckConstraint(_one_of("kind", PAGE_KINDS), name="kind"),
        sa.CheckConstraint(f"path ~ '{PATH}' AND length(path) <= 200", name="path"),
        sa.CheckConstraint(_label("title", 200), name="title"),
        sa.CheckConstraint("jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks) <= 100", name="blocks"),
        sa.CheckConstraint(
            "jsonb_array_length(jsonb_path_query_array(blocks, '$[*] ? (@.type == \"enquiry_form\")')) "
            "= CASE WHEN kind = 'admissions_landing' THEN 1 ELSE 0 END",
            name="form",
        ),
        sa.CheckConstraint("jsonb_typeof(seo) = 'object'", name="seo"),
        sa.CheckConstraint(_one_of("status", PAGE_STATES), name="status"),
        sa.CheckConstraint("version >= 1", name="version"),
        sa.CheckConstraint(
            "(status = 'published') = (published_at IS NOT NULL) "
            "AND (status = 'published') = (published_by_staff_profile_id IS NOT NULL)",
            name="published",
        ),
        sa.Index(
            "uq_website_pages_place",
            "site_id",
            "locale",
            "path",
            "status",
            unique=True,
            postgresql_where=sa.text("status <> 'archived'"),
        ),
    )

    site_id: Mapped[str] = mapped_column(sa.String(128))
    locale: Mapped[str] = mapped_column(sa.String(35))
    kind: Mapped[str] = mapped_column(sa.String(24))
    path: Mapped[str] = mapped_column(sa.String(200))
    title: Mapped[str] = mapped_column(sa.Text())
    blocks: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    seo: Mapped[dict[str, Any]] = mapped_column(JSONB())
    status: Mapped[str] = mapped_column(sa.String(16))
    version: Mapped[int] = mapped_column(sa.Integer())
    published_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    published_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class PageDraft(Row, Base):
    """An AI suggestion. `page_id` is no foreign key: its page may be a draft that was thrown away since."""

    __tablename__ = "website_page_drafts"
    __table_args__ = (
        _ref("site_id", "websites"),
        _ref("decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("target IN ('page', 'block_copy', 'seo')", name="target"),
        sa.CheckConstraint(_label("proposed_title", 200), name="title"),
        sa.CheckConstraint(
            "jsonb_typeof(proposed_blocks) = 'array' AND jsonb_array_length(proposed_blocks) <= 50", name="blocks"
        ),
        sa.CheckConstraint(
            "CASE WHEN target = 'seo' THEN proposed_seo IS NOT NULL ELSE proposed_blocks <> '[]'::jsonb END",
            name="content",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5", name="reasons"),
        sa.CheckConstraint("decision IN ('pending', 'accepted', 'dismissed')", name="decision"),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_by_staff_profile_id IS NULL) "
            "AND (decision = 'pending') = (decided_at IS NULL)",
            name="decided",
        ),
        sa.CheckConstraint("decided_at >= created_at", name="decided_order"),
        sa.Index("ix_website_page_drafts_site", "site_id"),
    )

    site_id: Mapped[str] = mapped_column(sa.String(128))
    page_id: Mapped[str | None] = mapped_column(sa.String(128))
    locale: Mapped[str] = mapped_column(sa.String(35))
    target: Mapped[str] = mapped_column(sa.String(16))
    proposed_title: Mapped[str | None] = mapped_column(sa.Text())
    proposed_blocks: Mapped[list[dict[str, Any]]] = mapped_column(JSONB())
    proposed_seo: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.String(16))
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
