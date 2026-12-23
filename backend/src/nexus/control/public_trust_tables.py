"""Tables of the public trust centre (revision c0022)."""

from sqlalchemy import ARRAY, Column, Date, DateTime, ForeignKey, Integer, LargeBinary, String, Table, Text
from sqlalchemy.dialects.postgresql import JSONB

from nexus.control.staff import metadata

ID = 128

components = Table(
    "public_components",
    metadata,
    Column("code", String(64), primary_key=True),
    Column("name_key", String(128), nullable=False),
    Column("region", String(8), nullable=False),
    Column("status", String(16), nullable=False),
    Column("position", Integer, nullable=False),
)
incidents = Table(
    "public_incidents",
    metadata,
    Column("id", String(ID), primary_key=True),
    Column("title", String(200), nullable=False),
    Column("impact", String(16), nullable=False),
    Column("component_codes", ARRAY(Text), nullable=False),
    Column("status", String(16), nullable=False),
    Column("started_at", DateTime(timezone=True), nullable=False),
    Column("resolved_at", DateTime(timezone=True)),
    Column("updates", JSONB, nullable=False),
)
certificates = Table(
    "public_certificates",
    metadata,
    Column("id", String(ID), primary_key=True),
    Column("standard", String(16), nullable=False),
    Column("name", String(200), nullable=False),
    Column("issuer", String(200), nullable=False),
    Column("status", String(16), nullable=False),
    Column("valid_from", Date),
    Column("valid_until", Date),
    Column("report_file_id", String(ID)),
    Column("report_access", String(8), nullable=False),
    Column("position", Integer, nullable=False, server_default="1000"),
)
report_files = Table(
    "public_report_files",
    metadata,
    Column("id", String(ID), primary_key=True),
    Column("certificate_id", String(ID), ForeignKey(certificates.c.id), nullable=False, unique=True),
    Column("content", LargeBinary, nullable=False),
    Column("added_at", DateTime(timezone=True), nullable=False),
)
sub_processors = Table(
    "public_sub_processors",
    metadata,
    Column("id", String(ID), primary_key=True),
    Column("name", String(200), nullable=False),
    Column("purpose", String(300), nullable=False),
    Column("data_categories", ARRAY(Text), nullable=False),
    Column("countries", ARRAY(Text), nullable=False),
    Column("regions", ARRAY(Text), nullable=False),
    Column("since", Date, nullable=False),
    Column("until", Date),
    Column("position", Integer, nullable=False),
)
