"""M70 alumni and giving mappings."""

from datetime import date, datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m52.models import _label


class Alumnus(Base):
    __tablename__ = "alumni"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_alumni_ref_tenant"),
        sa.ForeignKeyConstraint(["person_id", "tenant_id"], ["people.id", "people.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint(_label("name", 200), name="rule_1"),
        sa.CheckConstraint("graduation_year BETWEEN 1900 AND 2100", name="rule_2"),
        sa.CheckConstraint(_label("email", 254), name="rule_3"),
        sa.CheckConstraint(
            'email COLLATE "C" ~ '
            "'^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name="rule_4",
        ),
        sa.CheckConstraint("phone ~ '^\\+[1-9][0-9]{6,14}$'", name="rule_5"),
        sa.CheckConstraint("consent_to_contact = (consent_at IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("NOT consent_to_contact OR status = 'active'", name="rule_7"),
        sa.CheckConstraint(_label("city", 80), name="rule_8"),
        sa.CheckConstraint("country COLLATE \"C\" ~ '^[A-Z]{2}$'", name="rule_9"),
        sa.CheckConstraint(_label("employer", 120), name="rule_10"),
        sa.CheckConstraint("status IN ('active','unsubscribed','deceased')", name="rule_11"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_12"),
        sa.Index("ix_alumni_tenant_name", "tenant_id", "name"),
        sa.Index(
            "uq_alumni_learner",
            "tenant_id",
            "learner_id",
            unique=True,
            postgresql_where=sa.text("learner_id IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    person_id: Mapped[str | None] = mapped_column(sa.String(128))
    learner_id: Mapped[str | None] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    graduation_year: Mapped[int] = mapped_column(sa.Integer())
    programme_id: Mapped[str | None] = mapped_column(sa.String(128))
    email: Mapped[str | None] = mapped_column(sa.Text())
    phone: Mapped[str | None] = mapped_column(sa.Text())
    consent_to_contact: Mapped[bool] = mapped_column(sa.Boolean())
    consent_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    city: Mapped[str | None] = mapped_column(sa.Text())
    country: Mapped[str | None] = mapped_column(sa.Text())
    employer: Mapped[str | None] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Event(Base):
    __tablename__ = "alumni_events"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_alumni_events_ref_tenant"),
        sa.CheckConstraint(_label("title", 200), name="rule_1"),
        sa.CheckConstraint("mode IN ('in_person','online','hybrid')", name="rule_2"),
        sa.CheckConstraint("ends_at > starts_at", name="rule_3"),
        sa.CheckConstraint(_label("venue", 200), name="rule_4"),
        sa.CheckConstraint("mode = 'online' OR venue IS NOT NULL", name="rule_5"),
        sa.CheckConstraint("capacity BETWEEN 1 AND 5000", name="rule_6"),
        sa.CheckConstraint("status IN ('draft','published','cancelled','completed')", name="rule_7"),
        sa.Index("ix_alumni_events_tenant_starts_at", "tenant_id", "starts_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    title: Mapped[str] = mapped_column(sa.Text())
    mode: Mapped[str] = mapped_column(sa.Text())
    starts_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    venue: Mapped[str | None] = mapped_column(sa.Text())
    capacity: Mapped[int | None] = mapped_column(sa.Integer())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Fund(Base):
    __tablename__ = "endowment_funds"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_endowment_funds_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name="rule_1"),
        sa.CheckConstraint(_label("purpose", 300), name="rule_2"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_3"),
        sa.CheckConstraint("corpus BETWEEN 0 AND 9007199254740991", name="rule_4"),
        sa.Index("ix_endowment_funds_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    name: Mapped[str] = mapped_column(sa.Text())
    purpose: Mapped[str] = mapped_column(sa.Text())
    restricted: Mapped[bool] = mapped_column(sa.Boolean())
    currency: Mapped[str] = mapped_column(sa.Text())
    corpus: Mapped[int] = mapped_column(sa.BigInteger())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Campaign(Base):
    __tablename__ = "campaigns"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_campaigns_ref_tenant"),
        sa.ForeignKeyConstraint(["fund_id", "tenant_id"], ["endowment_funds.id", "endowment_funds.tenant_id"]),
        sa.CheckConstraint(_label("title", 200), name="rule_1"),
        sa.CheckConstraint("goal BETWEEN 1 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_3"),
        sa.CheckConstraint("ends_on >= starts_on", name="rule_4"),
        sa.CheckConstraint("status IN ('draft','live','closed')", name="rule_5"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_6"),
        sa.Index("ix_campaigns_tenant_starts_on", "tenant_id", "starts_on"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    title: Mapped[str] = mapped_column(sa.Text())
    fund_id: Mapped[str | None] = mapped_column(sa.String(128))
    goal: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date] = mapped_column(sa.Date())
    status: Mapped[str] = mapped_column(sa.Text())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Donation(Base):
    __tablename__ = "donations"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_donations_ref_tenant"),
        sa.ForeignKeyConstraint(["alumnus_id", "tenant_id"], ["alumni.id", "alumni.tenant_id"]),
        sa.ForeignKeyConstraint(["campaign_id", "tenant_id"], ["campaigns.id", "campaigns.tenant_id"]),
        sa.ForeignKeyConstraint(["fund_id", "tenant_id"], ["endowment_funds.id", "endowment_funds.tenant_id"]),
        sa.CheckConstraint(_label("donor_name", 200), name="rule_1"),
        sa.CheckConstraint("(alumnus_id IS NULL) = (donor_name IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name="rule_3"),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name="rule_4"),
        sa.CheckConstraint("method IN ('online','bank_transfer','cheque','cash')", name="rule_5"),
        sa.CheckConstraint(_label("provider_reference", 100), name="rule_6"),
        sa.CheckConstraint("(method = 'online') = (provider_reference IS NOT NULL)", name="rule_7"),
        sa.CheckConstraint(_label("receipt_number", 40), name="rule_8"),
        sa.CheckConstraint("refunded_at >= received_at", name="rule_9"),
        sa.CheckConstraint("refund_entry_id IS NULL OR refunded_at IS NOT NULL", name="rule_10"),
        sa.ForeignKeyConstraint(
            ["refund_entry_id", "tenant_id"],
            ["journal_entries.id", "journal_entries.tenant_id"],
            name="fk_donations_refund_entry",
        ),
        sa.UniqueConstraint("refund_entry_id", name="uq_donations_refund_entry"),
        sa.Index("ix_donations_tenant_received_at", "tenant_id", "received_at"),
        sa.Index("ix_donations_tenant_campaign_id", "tenant_id", "campaign_id"),
        sa.Index("ix_donations_tenant_fund_id", "tenant_id", "fund_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    alumnus_id: Mapped[str | None] = mapped_column(sa.String(128))
    donor_name: Mapped[str | None] = mapped_column(sa.Text())
    campaign_id: Mapped[str | None] = mapped_column(sa.String(128))
    fund_id: Mapped[str | None] = mapped_column(sa.String(128))
    amount: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    method: Mapped[str] = mapped_column(sa.Text())
    provider_reference: Mapped[str | None] = mapped_column(sa.Text())
    anonymous: Mapped[bool] = mapped_column(sa.Boolean())
    receipt_number: Mapped[str | None] = mapped_column(sa.Text())
    received_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    refunded_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    refund_entry_id: Mapped[str | None] = mapped_column(sa.String(128))


class Segment(Base):
    __tablename__ = "donor_segments"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_donor_segments_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("name", 80), name="rule_1"),
        sa.CheckConstraint(
            "cardinality(alumnus_ids) BETWEEN 1 AND 5000 AND m67_ids(alumnus_ids) AND "
            "m67_unique(alumnus_ids) AND m70_opaque_ids(alumnus_ids)",
            name="rule_2",
        ),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m67_labels(reasons, 300)", name="rule_3"),
        sa.CheckConstraint("decision IN ('pending','accepted','dismissed')", name="rule_4"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_5"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_7"),
        sa.Index("ix_donor_segments_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    name: Mapped[str] = mapped_column(sa.Text())
    alumnus_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Draft(Base):
    __tablename__ = "appeal_drafts"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_appeal_drafts_ref_tenant"),
        sa.ForeignKeyConstraint(["campaign_id", "tenant_id"], ["campaigns.id", "campaigns.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("locale COLLATE \"C\" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'", name="rule_1"),
        sa.CheckConstraint(_label("subject", 120), name="rule_2"),
        sa.CheckConstraint(_label("body", 5000), name="rule_3"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m67_labels(reasons, 300)", name="rule_4"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_5"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name="rule_7"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_8"),
        sa.ForeignKeyConstraint(
            ["sent_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["sent_segment_id", "tenant_id"], ["donor_segments.id", "donor_segments.tenant_id"]),
        sa.CheckConstraint(
            "num_nonnulls(sent_at, sent_by_staff_profile_id, recipients, not_reachable) IN (0, 4)", name="rule_9"
        ),
        sa.CheckConstraint(
            "sent_at IS NULL OR (decision IN ('accepted','edited') AND sent_at >= decided_at)", name="rule_10"
        ),
        sa.CheckConstraint("sent_segment_id IS NULL OR sent_at IS NOT NULL", name="rule_11"),
        sa.CheckConstraint("recipients >= 1 AND not_reachable >= 0", name="rule_12"),
        sa.Index("ix_appeal_drafts_tenant_created_at", "tenant_id", "created_at"),
        sa.Index("ix_appeal_drafts_tenant_campaign_id", "tenant_id", "campaign_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    campaign_id: Mapped[str] = mapped_column(sa.String(128))
    locale: Mapped[str] = mapped_column(sa.Text())
    subject: Mapped[str] = mapped_column(sa.Text())
    body: Mapped[str] = mapped_column(sa.Text())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    sent_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    sent_segment_id: Mapped[str | None] = mapped_column(sa.String(128))
    recipients: Mapped[int | None] = mapped_column(sa.Integer())
    not_reachable: Mapped[int | None] = mapped_column(sa.Integer())
