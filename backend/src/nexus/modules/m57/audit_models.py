"""Tenant-owned stock counts, asset audits and reorder decisions."""

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base, id_column
from nexus.modules.m47.models import StaffRow
from nexus.modules.m57.models import SAFE_INT, InventoryRow, _ref, _updated

_SUBMITTED = "status IN ('submitted', 'approved')"
_APPROVED = "status = 'approved'"
_DECIDED = "decision <> 'pending'"
# Match the whitespace removed by the frozen contract's JavaScript trim().
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_NOTE = f"note IS NULL OR (note <> '' AND note = btrim(note, {_WHITESPACE}))"


class StockCount(InventoryRow, Base):
    __tablename__ = "stock_counts"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_stock_counts_ref_tenant"),
        _ref("inventory_stores", "store_id"),
        _ref("role_profiles", "submitted_by_staff_profile_id"),
        _ref("role_profiles", "approved_by_staff_profile_id"),
        CheckConstraint("status IN ('planned', 'counting', 'submitted', 'approved', 'cancelled')", name="status_valid"),
        CheckConstraint("status = 'cancelled' OR (status = 'planned') = (started_at IS NULL)", name="started_valid"),
        CheckConstraint(
            f"({_SUBMITTED}) = (submitted_by_staff_profile_id IS NOT NULL) "
            f"AND ({_SUBMITTED}) = (submitted_at IS NOT NULL) AND started_at <= submitted_at",
            name="submitted_valid",
        ),
        CheckConstraint(
            f"({_APPROVED}) = (approved_by_staff_profile_id IS NOT NULL) "
            f"AND ({_APPROVED}) = (approved_at IS NOT NULL) AND submitted_at <= approved_at "
            "AND (approved_by_staff_profile_id IS NULL "
            "OR approved_by_staff_profile_id <> submitted_by_staff_profile_id)",
            name="approved_valid",
        ),
        _updated(),
        Index("ix_stock_counts_store", "tenant_id", "store_id", "id"),
    )

    store_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(9))
    scheduled_on: Mapped[date] = mapped_column(Date)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    submitted_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StockCountLine(StaffRow, Base):
    __tablename__ = "stock_count_lines"
    __table_args__ = (
        UniqueConstraint("tenant_id", "client_id", name="uq_stock_count_lines_tenant_client"),
        UniqueConstraint("stock_count_id", "stock_item_id", name="uq_stock_count_lines_count_item"),
        _ref("stock_counts", "stock_count_id"),
        _ref("stock_items", "stock_item_id"),
        _ref("role_profiles", "counted_by_staff_profile_id"),
        CheckConstraint(f"expected_quantity BETWEEN 0 AND {SAFE_INT}", name="expected_valid"),
        CheckConstraint(f"counted_quantity BETWEEN 0 AND {SAFE_INT}", name="counted_valid"),
        CheckConstraint("variance = counted_quantity - expected_quantity", name="variance_valid"),
        CheckConstraint(f"(variance = 0 OR note IS NOT NULL) AND ({_NOTE})", name="note_valid"),
        CheckConstraint("counted_at <= created_at", name="counted_at_valid"),
        Index("ix_stock_count_lines_count", "tenant_id", "stock_count_id", "id"),
    )

    client_id: Mapped[UUID] = mapped_column(Uuid)
    stock_count_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    stock_item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    expected_quantity: Mapped[int] = mapped_column(BigInteger)
    counted_quantity: Mapped[int] = mapped_column(BigInteger)
    variance: Mapped[int] = mapped_column(BigInteger)
    note: Mapped[str | None] = mapped_column(String(300))
    counted_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    counted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AssetAudit(InventoryRow, Base):
    __tablename__ = "asset_audits"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_asset_audits_ref_tenant"),
        _ref("institutions", "institution_id"),
        CheckConstraint("status IN ('open', 'closed')", name="status_valid"),
        CheckConstraint(
            "(status = 'closed') = (closed_on IS NOT NULL) AND closed_on >= started_on", name="closed_valid"
        ),
        _updated(),
    )

    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(6))
    started_on: Mapped[date] = mapped_column(Date)
    closed_on: Mapped[date | None] = mapped_column(Date)


class AssetAuditLine(Base):
    __tablename__ = "asset_audit_lines"
    __table_args__ = (
        UniqueConstraint("asset_audit_id", "asset_id", name="uq_asset_audit_lines_audit_asset"),
        _ref("asset_audits", "asset_audit_id"),
        _ref("assets", "asset_id"),
        _ref("role_profiles", "checked_by_staff_profile_id"),
        CheckConstraint("result IN ('found', 'missing', 'damaged', 'moved')", name="result_valid"),
        CheckConstraint(
            "(result = 'moved') = (found_location_text IS NOT NULL) "
            "AND found_location_text <> '' "
            f"AND found_location_text = btrim(found_location_text, {_WHITESPACE})",
            name="location_valid",
        ),
        CheckConstraint(f"(result NOT IN ('missing', 'damaged') OR note IS NOT NULL) AND ({_NOTE})", name="note_valid"),
        CheckConstraint("photo_file_id IS NULL OR length(photo_file_id) >= 1", name="photo_valid"),
        Index("ix_asset_audit_lines_audit", "tenant_id", "asset_audit_id", "id"),
    )

    id: Mapped[str] = id_column(primary_key=True)
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)
    asset_audit_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    asset_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    result: Mapped[str] = mapped_column(String(7))
    found_location_text: Mapped[str | None] = mapped_column(String(200))
    note: Mapped[str | None] = mapped_column(String(300))
    photo_file_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    checked_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class StockReorderSuggestion(StaffRow, Base):
    __tablename__ = "stock_reorder_suggestions"
    __table_args__ = (
        _ref("inventory_stores", "store_id"),
        _ref("stock_items", "stock_item_id"),
        _ref("role_profiles", "decided_by_staff_profile_id"),
        CheckConstraint("suggested_quantity BETWEEN 1 AND 100000", name="quantity_valid"),
        CheckConstraint("m57_reasons_ok(reasons)", name="reasons_valid"),
        CheckConstraint("decision IN ('pending', 'accepted', 'edited', 'rejected')", name="decision_valid"),
        CheckConstraint(
            "(decision = 'edited') = (decided_quantity IS NOT NULL) AND decided_quantity BETWEEN 1 AND 100000",
            name="decided_quantity_valid",
        ),
        CheckConstraint(
            f"({_DECIDED}) = (decided_by_staff_profile_id IS NOT NULL) "
            f"AND ({_DECIDED}) = (decided_at IS NOT NULL) AND decided_at >= created_at",
            name="decided_valid",
        ),
        Index("ix_stock_reorder_suggestions_store", "tenant_id", "store_id", "id"),
    )

    store_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    stock_item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    suggested_quantity: Mapped[int] = mapped_column(Integer)
    reasons: Mapped[list[str]] = mapped_column(ARRAY(Text))
    decision: Mapped[str] = mapped_column(String(8))
    decided_quantity: Mapped[int | None] = mapped_column(Integer)
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    @property
    def ai_generated(self) -> bool:
        """Every reorder suggestion is AI output (D180); the label is not stored."""
        return True
