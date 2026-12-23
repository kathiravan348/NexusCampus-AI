"""LTI 1.3 mappings (revision 0141, D293): a tool, the assessments it may fill in, and the scores it sent."""

from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.modules.m73.models import Row, _ref

_HTTPS = "{0} ~ '^https://' AND length({0}) <= 2048"


class LtiTool(Row, Base):
    """The tool of one connection. It reaches the listed subject offerings and nothing else; it holds no secret."""

    __tablename__ = "lti_tools"
    __table_args__ = (
        _ref("connection_id", "integration_connections"),
        _ref("responsible_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_lti_tools_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "connection_id", name="uq_lti_tools_connection"),
        sa.UniqueConstraint("client_id", name="uq_lti_tools_client_id"),
        sa.CheckConstraint("client_id ~ '^nxl_[a-z0-9]{16,40}$'", name="client_id"),
        sa.CheckConstraint(_HTTPS.format("login_url"), name="login_url"),
        sa.CheckConstraint(_HTTPS.format("launch_url"), name="launch_url"),
        sa.CheckConstraint(_HTTPS.format("jwks_url"), name="jwks_url"),
        sa.CheckConstraint("cardinality(redirect_urls) BETWEEN 1 AND 10", name="redirect_urls"),
        sa.CheckConstraint("cardinality(subject_offering_ids) BETWEEN 1 AND 500", name="offerings"),
    )

    connection_id: Mapped[str] = mapped_column(sa.String(128))
    client_id: Mapped[str] = mapped_column(sa.String(48))
    login_url: Mapped[str] = mapped_column(sa.Text())
    launch_url: Mapped[str] = mapped_column(sa.Text())
    jwks_url: Mapped[str] = mapped_column(sa.Text())
    redirect_urls: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    subject_offering_ids: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    #: Off unless the institution chose it: without it a tool gets ids and roles only.
    shares_names: Mapped[bool] = mapped_column(sa.Boolean())
    responsible_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class LtiLineItem(Row, Base):
    """An assessment a tool may send scores for."""

    __tablename__ = "lti_line_items"
    __table_args__ = (
        _ref("tool_id", "lti_tools"),
        _ref("assessment_id", "assessments"),
        sa.UniqueConstraint("tenant_id", "assessment_id", name="uq_lti_line_items_assessment"),
        sa.Index("ix_lti_line_items_tool", "tenant_id", "tool_id"),
    )

    tool_id: Mapped[str] = mapped_column(sa.String(128))
    assessment_id: Mapped[str] = mapped_column(sa.String(128))


class LtiScore(Base):
    """When a tool last scored a learner: an older score never wins, and a mark a person changed stays."""

    __tablename__ = "lti_scores"
    __table_args__ = (
        _ref("assessment_id", "assessments"),
        _ref("learner_id", "learners"),
        sa.PrimaryKeyConstraint("tenant_id", "assessment_id", "learner_id"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"))
    assessment_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    scored_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    entered_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
