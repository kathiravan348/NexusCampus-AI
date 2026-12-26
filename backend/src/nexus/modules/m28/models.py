"""M28 mapping (revision 0200)."""

from datetime import date, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


class HomeView(Base):
    """One person's own numbers. `summary` holds a value and the one of the week before for each code, nothing else."""

    __tablename__ = "home_views"
    __table_args__ = (
        sa.ForeignKeyConstraint(["user_id", "tenant_id"], ["users.id", "users.tenant_id"], name="fk_home_views_user"),
        sa.CheckConstraint("cardinality(codes) <= 8", name="codes"),
        sa.CheckConstraint("NOT weekly OR cardinality(codes) > 0", name="weekly"),
        sa.CheckConstraint(
            "(week IS NULL) = (summary IS NULL) AND (weekly OR week IS NULL) "
            "AND (summary IS NULL OR jsonb_typeof(summary) = 'array')",
            name="summary",
        ),
    )
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True)
    user_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    codes: Mapped[list[str]] = mapped_column(ARRAY(sa.String(40)))
    weekly: Mapped[bool]
    week: Mapped[date | None]
    summary: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
