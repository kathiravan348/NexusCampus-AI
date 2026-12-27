"""Read-only M57 inventory routes."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m57 import audit_service, service
from nexus.modules.m57.audit_schemas import (
    AssetAuditLineOut,
    AssetAuditOut,
    StockCountLineOut,
    StockCountOut,
    StockReorderSuggestionOut,
)
from nexus.modules.m57.models import Asset, InventoryStore, StockItem, StockMovement
from nexus.modules.m57.schemas import (
    AssetDepreciationOut,
    AssetOut,
    InventoryStoreOut,
    StockItemOut,
    StockLevelOut,
    StockMovementOut,
)

router = APIRouter(prefix="/api/v1", tags=["m57"])
Entitled = Annotated[Authorized, Depends(require(None, "M57"), scope="function")]


def _reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.MANAGE)):
        raise forbidden()
    return auth


Read = Annotated[Authorized, Depends(_reader)]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M57"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
StoreFilter = Annotated[str | None, Query(alias="storeId")]
ItemFilter = Annotated[str | None, Query(alias="stockItemId")]
AssetFilter = Annotated[str | None, Query(alias="assetId")]
CountFilter = Annotated[str | None, Query(alias="stockCountId")]
AuditFilter = Annotated[str | None, Query(alias="assetAuditId")]
CategoryFilter = Literal["furniture", "it", "lab", "vehicle", "sports", "building", "other"] | None
StatusFilter = Literal["in_use", "in_store", "under_repair", "disposed", "lost"] | None


@router.get("/inventory-stores")
async def stores(auth: Read, page: Paging) -> Page[InventoryStoreOut]:
    return await read_page(
        auth, select(InventoryStore).order_by(InventoryStore.name, InventoryStore.id), InventoryStoreOut, page
    )


@router.get("/stock-items")
async def stock_items(auth: Read, page: Paging) -> Page[StockItemOut]:
    return await read_page(auth, select(StockItem).order_by(StockItem.name, StockItem.id), StockItemOut, page)


@router.get("/stock-movements")
async def movements(
    auth: Read, page: Paging, store_id: StoreFilter = None, stock_item_id: ItemFilter = None
) -> Page[StockMovementOut]:
    """The latest movement first."""
    statement = select(StockMovement).order_by(StockMovement.occurred_at.desc(), StockMovement.id)
    if matched_store := await service.require_filter(auth, InventoryStore, store_id):
        statement = statement.where(StockMovement.store_id == matched_store)
    if matched_item := await service.require_filter(auth, StockItem, stock_item_id):
        statement = statement.where(StockMovement.stock_item_id == matched_item)
    return await read_page(auth, statement, StockMovementOut, page)


@router.get("/stock-levels")
async def levels(auth: Read, page: Paging, store_id: StoreFilter = None) -> Page[StockLevelOut]:
    return await service.levels(auth, page, await service.require_filter(auth, InventoryStore, store_id))


@router.get("/assets")
async def assets(
    auth: Read, page: Paging, category: CategoryFilter = None, status: StatusFilter = None
) -> Page[AssetOut]:
    statement = select(Asset).order_by(Asset.tag, Asset.id)
    if category is not None:
        statement = statement.where(Asset.category == category)
    if status is not None:
        statement = statement.where(Asset.status == status)
    return await read_page(auth, statement, AssetOut, page)


@router.get("/assets/{asset_id}")
async def asset(auth: Read, asset_id: str) -> AssetOut:
    return AssetOut.model_validate(await service.asset_row(auth, asset_id), from_attributes=True)


@router.get("/asset-depreciations")
async def depreciations(auth: Manage, page: Paging, asset_id: AssetFilter = None) -> Page[AssetDepreciationOut]:
    return await service.depreciations(auth, page, await service.require_filter(auth, Asset, asset_id))


@router.get("/stock-counts")
async def stock_counts(auth: Read, page: Paging, store_id: StoreFilter = None) -> Page[StockCountOut]:
    return await audit_service.counts(auth, page, store_id)


@router.get("/stock-count-lines")
async def stock_count_lines(auth: Read, page: Paging, stock_count_id: CountFilter = None) -> Page[StockCountLineOut]:
    return await audit_service.count_lines(auth, page, stock_count_id)


@router.get("/asset-audits")
async def asset_audits(auth: Read, page: Paging) -> Page[AssetAuditOut]:
    return await audit_service.audits(auth, page)


@router.get("/asset-audit-lines")
async def asset_audit_lines(auth: Read, page: Paging, asset_audit_id: AuditFilter = None) -> Page[AssetAuditLineOut]:
    return await audit_service.audit_lines(auth, page, asset_audit_id)


@router.get("/stock-reorder-suggestions")
async def stock_reorder_suggestions(
    auth: Manage, page: Paging, store_id: StoreFilter = None
) -> Page[StockReorderSuggestionOut]:
    return await audit_service.reorder_suggestions(auth, page, store_id)
