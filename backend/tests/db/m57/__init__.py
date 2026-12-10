"""Database tests for M57 inventory and assets."""

from datetime import UTC, date, datetime
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, Table

from nexus.modules.m57.models import Asset, InventoryStore, StockItem, StockLevel, StockMovement

PRIYA, HELEN = "rp-ls-priya-staff", "rp-rv-helen-staff"
INSTANT = datetime(2026, 12, 10, 20, tzinfo=UTC)
CLIENT_ID = UUID("c7aa1868-8b3e-4a87-8691-956ef5732cec")
TABLES = tuple(cast(Table, model.__table__) for model in (InventoryStore, StockItem, StockMovement, StockLevel, Asset))
STORES, ITEMS, MOVEMENTS, LEVELS, ASSETS = TABLES


def seed_inventory(conn: Connection, tenant: str, staff: str) -> None:
    prefix = f"m57-{tenant}"
    scope = {"tenant_id": f"ten-{tenant}"}
    store = {"institution_id": f"ins-{tenant}", "name": "Store", "active": True}
    conn.execute(
        STORES.insert(),
        [
            {**scope, **store, "id": f"{prefix}-store", "code": "MAIN", "custodian_staff_profile_id": staff},
            {**scope, **store, "id": f"{prefix}-annex", "code": "ANNEX", "custodian_staff_profile_id": None},
        ],
    )
    item = {
        "name": "Tape",
        "unit": "each",
        "reorder_level": 10,
        "reorder_quantity": 20,
        "unit_cost": 80,
        "currency": "INR",
        "active": True,
    }
    conn.execute(ITEMS.insert().values(**scope, **item, id=f"{prefix}-item", sku="TAPE"))
    conn.execute(ITEMS.insert().values(**scope, **item, id=f"{prefix}-other", sku="PENS"))
    conn.execute(
        MOVEMENTS.insert().values(
            **scope,
            id=f"{prefix}-receipt",
            client_id=CLIENT_ID,
            store_id=f"{prefix}-store",
            stock_item_id=f"{prefix}-item",
            kind="receipt",
            quantity=7,
            recorded_by_staff_profile_id=staff,
            occurred_at=INSTANT,
            created_at=INSTANT,
        )
    )
    conn.execute(LEVELS.insert().values(**scope, store_id=f"{prefix}-store", stock_item_id=f"{prefix}-item", on_hand=7))
    defaults = {
        **scope,
        "institution_id": f"ins-{tenant}",
        "name": "Desk",
        "category": "furniture",
        "purchase_cost": 1100,
        "residual_value": 100,
        "currency": "INR",
        "depreciation_method": "straight_line",
        "useful_life_months": 10,
        "status": "in_use",
        "disposed_on": None,
        "photo_file_id": "opaque-photo-file-id",
    }
    cases: dict[str, tuple[date, dict[str, int | str | date | None]]] = {
        "mid": (date(2026, 10, 11), {}),
        "zero": (date(2026, 11, 12), {}),
        "capped": (date(2025, 1, 1), {}),
        "disposed": (date(2026, 2, 1), {"status": "disposed", "disposed_on": date(2026, 5, 1)}),
        "none": (date(2026, 2, 1), {"depreciation_method": "none", "useful_life_months": None}),
        "half": (date(2026, 11, 1), {"purchase_cost": 105, "useful_life_months": 2}),
    }
    for name, (purchased, overrides) in cases.items():
        row = {**defaults, **overrides, "id": f"{prefix}-{name}", "tag": name.upper(), "purchased_on": purchased}
        conn.execute(ASSETS.insert().values(row))
