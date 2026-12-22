"""Record stock movements caused by shop sales, returns and collections."""

from collections import Counter
from collections.abc import Iterable
from datetime import UTC, datetime
from typing import Literal, Protocol
from uuid import uuid4

from nexus.modules.m47.service import conflict, forbidden
from nexus.modules.m55 import service
from nexus.modules.m55.models import ShopVariant
from nexus.modules.m56.writes import Writer
from nexus.modules.m57.models import SAFE_INT, StockMovement
from nexus.modules.m57.writes import Writer as InventoryWriter
from nexus.modules.m57.writes import apply_movements


class StockLine(Protocol):
    @property
    def variant_id(self) -> str: ...

    @property
    def quantity(self) -> int: ...


async def move_stock(
    writer: Writer, lines: Iterable[StockLine], kind: Literal["issue", "receipt"], source_id: str, at: datetime
) -> None:
    quantities: Counter[tuple[str, str]] = Counter()
    for line in lines:
        variant = await service.own_row(writer.auth, ShopVariant, line.variant_id)
        if variant.stock_store_id is not None and variant.stock_item_id is not None:
            quantities[variant.stock_store_id, variant.stock_item_id] += abs(line.quantity)
    if not quantities:
        return
    if writer.staff_id is None:
        raise forbidden()
    if any(quantity > SAFE_INT for quantity in quantities.values()):
        raise conflict()
    inventory = InventoryWriter(writer.auth, writer.staff_id)
    now = datetime.now(UTC)
    movements = [
        StockMovement(
            id=str(uuid4()),
            client_id=uuid4(),
            tenant_id=inventory.tenant_id,
            store_id=store_id,
            stock_item_id=item_id,
            kind=kind,
            quantity=quantity,
            counterpart_store_id=None,
            issued_to_staff_profile_id=None,
            reason=source_id,
            recorded_by_staff_profile_id=inventory.staff_id,
            occurred_at=min(at, now),
            created_at=now,
        )
        for (store_id, item_id), quantity in sorted(quantities.items())
    ]
    writer.auth.ctx.db.add_all(movements)
    await apply_movements(inventory, movements)
    for movement in movements:
        await inventory.audit(
            "stockMovement",
            "recorded",
            movement.id,
            "storeId",
            "stockItemId",
            "kind",
            "quantity",
            "reason",
            "occurredAt",
            "stockLevels",
        )
