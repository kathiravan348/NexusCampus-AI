"""M78 response and input contracts (`frontend/packages/contracts/src/website.ts`)."""

import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import AfterValidator, BeforeValidator, ConfigDict, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m08.schemas import Locale
from nexus.modules.m12.schemas import Email
from nexus.modules.m60.write_router import RecordId, UtcInstant, WriteInput, _trimmed
from nexus.modules.m78.models import HOST, PATH

SiteStatus = Literal["draft", "published", "offline"]
PageStatus = Literal["draft", "published", "archived"]
PageKind = Literal["standard", "admissions_landing", "news"]
Decision = Literal["pending", "accepted", "dismissed"]
_URL = re.compile(r"https://[^\s\\<>\"`{}|^\x00-\x1f\x7f-\x9f]{1,2040}", re.IGNORECASE)


def _path(value: str) -> str:
    if len(value) > 200 or not re.fullmatch(PATH.strip("^$"), value):
        raise ValueError("Expected / or one to four slug segments")
    return value


def https_url(value: str) -> str:
    """An address a visitor may be sent to: `https`, a host, and no name or password in it."""
    if not _URL.fullmatch(value):
        raise ValueError("HTTPS required")
    parts = urlsplit(value)
    if not parts.hostname or parts.username is not None or parts.password is not None:
        raise ValueError("No credentials in the URL")
    if parts.port == 0:  # reading it also refuses one that is no number
        raise ValueError("Invalid port")
    return value


def _href(value: str) -> str:
    return _path(value) if value.startswith("/") else https_url(value)


def _host(value: str) -> str:
    if not 4 <= len(value) <= 253 or not re.fullmatch(HOST.strip("^$"), value):
        raise ValueError("Expected a host name")
    return value


PagePath = Annotated[str, AfterValidator(_path)]
HttpsUrl = Annotated[str, AfterValidator(https_url)]


class HeadingBlock(WriteInput):
    id: RecordId
    type: Literal["heading"]
    text: Annotated[str, BeforeValidator(_trimmed(200))]
    level: Literal[2, 3]


class TextBlock(WriteInput):
    id: RecordId
    type: Literal["text"]
    markdown: Annotated[str, BeforeValidator(_trimmed(5000))]


class ImageBlock(WriteInput):
    id: RecordId
    type: Literal["image"]
    file_id: RecordId
    alt: Annotated[str, BeforeValidator(_trimmed(300))]


class LinkBlock(WriteInput):
    id: RecordId
    type: Literal["link"]
    label: Annotated[str, BeforeValidator(_trimmed(100))]
    href: Annotated[str, AfterValidator(_href)]


class EnquiryFormBlock(WriteInput):
    id: RecordId
    type: Literal["enquiry_form"]
    enquiry_form_id: RecordId


class ContactBlock(WriteInput):
    model_config = ConfigDict(regex_engine="python-re")

    id: RecordId
    type: Literal["contact"]
    email: Email | None
    phone: Annotated[str | None, Field(pattern=r"^\+[1-9][0-9]{6,14}\Z")]
    address: Annotated[str | None, BeforeValidator(_trimmed(500))]

    @model_validator(mode="after")
    def _some(self) -> "ContactBlock":
        if self.email is None and self.phone is None and self.address is None:
            raise ValueError("At least one contact field must be set")
        return self


Block = Annotated[
    HeadingBlock | TextBlock | ImageBlock | LinkBlock | EnquiryFormBlock | ContactBlock, Field(discriminator="type")
]


def _unique(blocks: list[Block]) -> list[Block]:
    if len({block.id for block in blocks}) != len(blocks):
        raise ValueError("Block ids must be unique")
    return blocks


Blocks = Annotated[list[Block], Field(max_length=100), AfterValidator(_unique)]


class Seo(WriteInput):
    title: Annotated[str, BeforeValidator(_trimmed(70))]
    description: Annotated[str, BeforeValidator(_trimmed(160))]
    canonical_url: HttpsUrl | None
    no_index: bool


class SiteOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    name: str
    default_locale: str
    locales: list[str]
    custom_domain: str | None
    theme_id: str
    status: SiteStatus
    published_at: datetime | None
    created_at: datetime


class PageOut(Contract):
    id: str
    site_id: str
    locale: str
    kind: PageKind
    path: str
    title: str
    blocks: list[Block]
    seo: Seo
    status: PageStatus
    version: int
    published_at: datetime | None
    published_by_staff_profile_id: str | None
    updated_at: datetime


class PageDraftOut(Contract):
    id: str
    tenant_id: str
    site_id: str
    page_id: str | None
    locale: str
    target: Literal["page", "block_copy", "seo"]
    proposed_title: str | None
    proposed_blocks: list[Block]
    proposed_seo: Seo | None
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class SiteStatusIn(WriteInput):
    status: Literal["published", "offline"]


class SiteDomainIn(WriteInput):
    custom_domain: Annotated[str, AfterValidator(_host)] | None


class DraftDecisionIn(WriteInput):
    decision: Literal["accepted", "dismissed"]
    path: PagePath | None = None

    @model_validator(mode="after")
    def _only_accepting(self) -> "DraftDecisionIn":
        if "path" in self.model_fields_set and (self.path is None or self.decision == "dismissed"):
            raise ValueError("A path belongs to accepting")
        return self


class PageCreateIn(WriteInput):
    site_id: RecordId
    locale: Locale
    kind: PageKind
    path: PagePath
    title: Annotated[str, BeforeValidator(_trimmed(200))]
    blocks: Blocks
    seo: Seo


class PageChangeIn(WriteInput):
    updated_at: UtcInstant
    title: Annotated[str, BeforeValidator(_trimmed(200))]
    blocks: Blocks
    seo: Seo
