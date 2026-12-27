"""Read stock counts, asset audits and reorder suggestions under tenant RLS."""

from sqlalchemy import select

from nexus.core.ordering import ranked
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m57.audit_models import (
    AssetAudit,
    AssetAuditLine,
    StockCount,
    StockCountLine,
    StockReorderSuggestion,
)
from nexus.modules.m57.audit_schemas import (
    AssetAuditLineOut,
    AssetAuditOut,
    StockCountLineOut,
    StockCountOut,
    StockReorderSuggestionOut,
)
from nexus.modules.m57.models import InventoryStore
from nexus.modules.m57.service import require_filter


async def _require_parent(
    auth: Authorized, model: type[StockCount] | type[AssetAudit], value: str | None
) -> str | None:
    row_id = (value or "").strip()
    if row_id and await auth.ctx.db.scalar(select(model.id).where(model.id == row_id)) is None:
        raise not_found()
    return row_id or None


async def counts(auth: Authorized, page: PageQuery, store_id: str | None) -> Page[StockCountOut]:
    statement = select(StockCount).order_by(StockCount.scheduled_on.desc(), StockCount.id)
    if store := await require_filter(auth, InventoryStore, store_id):
        statement = statement.where(StockCount.store_id == store)
    return await read_page(auth, statement, StockCountOut, page)


async def count_lines(auth: Authorized, page: PageQuery, count_id: str | None) -> Page[StockCountLineOut]:
    statement = select(StockCountLine).order_by(StockCountLine.id)
    if count := await _require_parent(auth, StockCount, count_id):
        statement = statement.where(StockCountLine.stock_count_id == count)
    return await read_page(auth, statement, StockCountLineOut, page)


async def audits(auth: Authorized, page: PageQuery) -> Page[AssetAuditOut]:
    return await read_page(
        auth, select(AssetAudit).order_by(AssetAudit.started_on.desc(), AssetAudit.id), AssetAuditOut, page
    )


async def audit_lines(auth: Authorized, page: PageQuery, audit_id: str | None) -> Page[AssetAuditLineOut]:
    statement = select(AssetAuditLine).order_by(AssetAuditLine.id)
    if audit := await _require_parent(auth, AssetAudit, audit_id):
        statement = statement.where(AssetAuditLine.asset_audit_id == audit)
    return await read_page(auth, statement, AssetAuditLineOut, page)


async def reorder_suggestions(
    auth: Authorized, page: PageQuery, store_id: str | None
) -> Page[StockReorderSuggestionOut]:
    """Those that wait for a decision first, then the newest."""
    model = StockReorderSuggestion
    statement = select(model).order_by(ranked(model.decision, ("pending",)), model.created_at.desc(), model.id)
    if store := await require_filter(auth, InventoryStore, store_id):
        statement = statement.where(StockReorderSuggestion.store_id == store)
    return await read_page(auth, statement, StockReorderSuggestionOut, page)
