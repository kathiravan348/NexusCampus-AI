"""M82 mappings (revision 0137). Platform content only, the same for everyone: no tenant id, no person."""

from datetime import datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base


class TrustCopy(Base):
    """What Nexus Control published last (`PublicTrust`); one row."""

    __tablename__ = "trust_copy"
    __table_args__ = (sa.CheckConstraint("id = 1", name="one_row"),)

    id: Mapped[int] = mapped_column(sa.SmallInteger(), primary_key=True, autoincrement=False)
    content: Mapped[dict[str, Any]] = mapped_column(JSONB())
    fetched_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class TrustReport(Base):
    """A public certificate report that was copied to this installation's file storage."""

    __tablename__ = "trust_reports"

    file_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    storage_key: Mapped[str] = mapped_column(sa.Text())
