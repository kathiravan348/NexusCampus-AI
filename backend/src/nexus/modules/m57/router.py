"""Read-only M57 inventory routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import forbidden, read_page
from nexus.modules.m57 import service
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


@router.get("/inventory-stores")
async def stores(auth: Read, page: Paging) -> Page[InventoryStoreOut]:
    return await read_page(auth, select(InventoryStore).order_by(InventoryStore.id), InventoryStoreOut, page)


@router.get("/stock-items")
async def stock_items(auth: Read, page: Paging) -> Page[StockItemOut]:
    return await read_page(auth, select(StockItem).order_by(StockItem.id), StockItemOut, page)


@router.get("/stock-movements")
async def movements(
    auth: Read, page: Paging, store_id: StoreFilter = None, stock_item_id: ItemFilter = None
) -> Page[StockMovementOut]:
    statement = select(StockMovement).order_by(StockMovement.id)
    if matched_store := await service.require_filter(auth, InventoryStore, store_id):
        statement = statement.where(StockMovement.store_id == matched_store)
    if matched_item := await service.require_filter(auth, StockItem, stock_item_id):
        statement = statement.where(StockMovement.stock_item_id == matched_item)
    return await read_page(auth, statement, StockMovementOut, page)


@router.get("/stock-levels")
async def levels(auth: Read, page: Paging, store_id: StoreFilter = None) -> Page[StockLevelOut]:
    return await service.levels(auth, page, await service.require_filter(auth, InventoryStore, store_id))


@router.get("/assets")
async def assets(auth: Read, page: Paging) -> Page[AssetOut]:
    return await read_page(auth, select(Asset).order_by(Asset.id), AssetOut, page)


@router.get("/assets/{asset_id}")
async def asset(auth: Read, asset_id: str) -> AssetOut:
    return AssetOut.model_validate(await service.asset_row(auth, asset_id), from_attributes=True)


@router.get("/asset-depreciations")
async def depreciations(auth: Manage, page: Paging, asset_id: AssetFilter = None) -> Page[AssetDepreciationOut]:
    return await service.depreciations(auth, page, await service.require_filter(auth, Asset, asset_id))
