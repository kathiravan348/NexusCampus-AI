"""M57 inventory mutations under tenant RLS."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m57.audit_models import StockCount, StockCountLine, StockReorderSuggestion
from nexus.modules.m57.audit_schemas import StockCountLineOut, StockCountOut, StockReorderSuggestionOut
from nexus.modules.m57.models import SAFE_INT, Asset, InventoryStore, StockItem, StockLevel, StockMovement
from nexus.modules.m57.schemas import AssetOut, StockMovementOut

if TYPE_CHECKING:
    from nexus.modules.m57.write_router import AssetStatusIn, CountIn, CountLineIn, CountStatusIn, MovementIn, ReorderIn


def invalid(*paths: str) -> ApiError:
    return ApiError(
        422,
        "invalid_request",
        "The request is not valid.",
        [ApiErrorDetail(path=path, message="Invalid inventory field") for path in paths],
    )


type OfflineRow = StockMovement | StockCountLine


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    async def row[Row](self, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
        if "\x00" in row_id:
            raise not_found()
        row = await self.auth.ctx.db.get(model, row_id, with_for_update=lock, populate_existing=lock)
        if row is None:
            raise not_found()
        return row

    async def prior[Row: OfflineRow](self, model: type[Row], client_id: UUID) -> Row | None:
        return await self.auth.ctx.db.scalar(select(model).where(model.client_id == client_id))

    async def insert_offline[Row: OfflineRow](
        self, model: type[Row], client_id: UUID, **values: object
    ) -> tuple[Row, bool]:
        # Claim a client id before modifying balances. A concurrent retry returns the winning row.
        stmt = insert(model).values(id=str(uuid4()), tenant_id=self.tenant_id, client_id=client_id, **values)
        row = await self.auth.ctx.db.scalar(
            stmt.on_conflict_do_nothing(index_elements=["tenant_id", "client_id"]).returning(model)
        )
        if row is None:
            prior = await self.prior(model, client_id)
            if prior is None:
                raise conflict()
            return prior, False
        return row, True

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m57.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


async def _require_store(writer: Writer, store_id: str, field: str) -> None:
    store = await writer.auth.ctx.db.get(InventoryStore, store_id)
    if store is None or not store.active:
        raise invalid(field)


async def _apply_movements(writer: Writer, movements: list[StockMovement]) -> None:
    db = writer.auth.ctx.db
    deltas: Counter[tuple[str, str]] = Counter()
    for move in movements:
        sign = -1 if move.kind in {"issue", "transfer_out"} else 1
        deltas[move.store_id, move.stock_item_id] += sign * move.quantity
    for (store_id, item_id), delta in sorted(deltas.items()):
        key = (writer.tenant_id, store_id, item_id)
        await db.execute(
            insert(StockLevel)
            .values(tenant_id=key[0], store_id=store_id, stock_item_id=item_id, on_hand=0)
            .on_conflict_do_nothing()
        )
        level = await db.get(StockLevel, key, with_for_update=True, populate_existing=True)
        assert level is not None
        level.on_hand += delta
        if not 0 <= level.on_hand <= SAFE_INT:
            raise conflict()
    try:
        await db.flush()
    except IntegrityError as exc:
        name = getattr(getattr(exc.orig, "diag", None), "constraint_name", "")
        if name == "ck_stock_levels_on_hand_valid":
            raise conflict() from None
        raise


async def record_movement(writer: Writer, data: MovementIn) -> tuple[StockMovementOut, bool]:
    if prior := await writer.prior(StockMovement, data.client_id):
        return StockMovementOut.model_validate(prior, from_attributes=True), False
    await _require_store(writer, data.store_id, "storeId")
    db = writer.auth.ctx.db
    item = await db.get(StockItem, data.stock_item_id)
    if item is None or not item.active:
        raise invalid("stockItemId")
    if data.counterpart_store_id is not None:
        await _require_store(writer, data.counterpart_store_id, "counterpartStoreId")
    if data.issued_to_staff_profile_id is not None:
        recipient = await db.get(RoleProfile, data.issued_to_staff_profile_id)
        if recipient is None or recipient.kind != "staff":
            raise invalid("issuedToStaffProfileId")
    at = datetime.now(UTC)
    if data.occurred_at > at:
        raise invalid("occurredAt")
    values = data.model_dump(exclude={"client_id"})
    values.update(recorded_by_staff_profile_id=writer.staff_id, created_at=at)
    row, created = await writer.insert_offline(StockMovement, data.client_id, **values)
    if created:
        moves = [row]
        if data.counterpart_store_id is not None:
            values.update(kind="transfer_in", store_id=data.counterpart_store_id, counterpart_store_id=data.store_id)
            moves.append(StockMovement(id=str(uuid4()), tenant_id=writer.tenant_id, client_id=uuid4(), **values))
            db.add(moves[-1])
        await _apply_movements(writer, moves)
        await writer.audit(
            "stockMovement", "recorded", row.id, *data.model_dump(by_alias=True, exclude={"client_id"}), "stockLevels"
        )
    return StockMovementOut.model_validate(row, from_attributes=True), created


async def create_count(writer: Writer, data: CountIn) -> StockCountOut:
    await _require_store(writer, data.store_id, "storeId")
    at = datetime.now(UTC)
    row = StockCount(
        id=str(uuid4()),
        tenant_id=writer.tenant_id,
        store_id=data.store_id,
        status="planned",
        scheduled_on=data.scheduled_on,
        created_at=at,
        updated_at=at,
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("stockCount", "created", row.id, "storeId", "scheduledOn", "status")
    return StockCountOut.model_validate(row, from_attributes=True)


async def set_count_status(writer: Writer, row: StockCount, data: CountStatusIn) -> StockCountOut:
    status = data.status
    allowed = {
        "counting": {"planned"},
        "submitted": {"counting"},
        "approved": {"submitted"},
        "cancelled": {"planned", "counting"},
    }
    if row.status not in allowed[status]:
        raise conflict()
    at = timestamp(row.updated_at, row.submitted_at or row.started_at)
    fields = ["status", "updatedAt"]
    if status == "counting":
        row.started_at = at
        fields.append("startedAt")
    elif status == "submitted":
        row.submitted_at, row.submitted_by_staff_profile_id = at, writer.staff_id
        fields.extend(("submittedAt", "submittedByStaffProfileId"))
    elif status == "approved":
        if row.submitted_by_staff_profile_id == writer.staff_id:
            raise conflict()
        db = writer.auth.ctx.db
        lines = await db.scalars(
            select(StockCountLine).where(StockCountLine.stock_count_id == row.id, StockCountLine.variance != 0)
        )
        moves = [
            StockMovement(
                id=str(uuid4()),
                tenant_id=writer.tenant_id,
                client_id=uuid4(),
                store_id=row.store_id,
                stock_item_id=line.stock_item_id,
                kind="count_correction",
                quantity=line.variance,
                reason="count",
                recorded_by_staff_profile_id=writer.staff_id,
                occurred_at=at,
                created_at=at,
            )
            for line in lines
        ]
        db.add_all(moves)
        await _apply_movements(writer, moves)
        row.approved_at, row.approved_by_staff_profile_id = at, writer.staff_id
        fields.extend(("approvedAt", "approvedByStaffProfileId", "stockMovements", "stockLevels"))
    row.status, row.updated_at = status, at
    await writer.audit("stockCount", status, row.id, *fields)
    return StockCountOut.model_validate(row, from_attributes=True)


async def record_line(writer: Writer, data: CountLineIn) -> tuple[StockCountLineOut, bool]:
    if prior := await writer.prior(StockCountLine, data.client_id):
        return StockCountLineOut.model_validate(prior, from_attributes=True), False
    db = writer.auth.ctx.db
    count = await db.get(StockCount, data.stock_count_id, with_for_update=True)
    if prior := await writer.prior(StockCountLine, data.client_id):
        return StockCountLineOut.model_validate(prior, from_attributes=True), False
    if count is None:
        raise invalid("stockCountId")
    if count.status != "counting":
        raise conflict()
    if await db.get(StockItem, data.stock_item_id) is None:
        raise invalid("stockItemId")
    if await db.scalar(
        select(StockCountLine.id).where(
            StockCountLine.stock_count_id == count.id, StockCountLine.stock_item_id == data.stock_item_id
        )
    ):
        raise conflict()
    level = await db.get(StockLevel, (writer.tenant_id, count.store_id, data.stock_item_id))
    expected = level.on_hand if level is not None else 0
    variance = data.counted_quantity - expected
    if variance and data.note is None:
        raise invalid("note")
    at = datetime.now(UTC)
    if data.counted_at > at:
        raise invalid("countedAt")
    row, created = await writer.insert_offline(
        StockCountLine,
        data.client_id,
        **data.model_dump(exclude={"client_id"}),
        expected_quantity=expected,
        variance=variance,
        counted_by_staff_profile_id=writer.staff_id,
        created_at=at,
    )
    if created:
        await writer.audit(
            "stockCountLine",
            "recorded",
            row.id,
            *data.model_dump(by_alias=True, exclude={"client_id"}),
            "expectedQuantity",
            "variance",
        )
    return StockCountLineOut.model_validate(row, from_attributes=True), created


async def decide_reorder(writer: Writer, row: StockReorderSuggestion, data: ReorderIn) -> StockReorderSuggestionOut:
    if row.decision != "pending":
        raise conflict()
    row.decision, row.decided_quantity = data.decision, data.decided_quantity
    row.decided_by_staff_profile_id, row.decided_at = writer.staff_id, timestamp(row.created_at)
    await writer.audit(
        "stockReorderSuggestion",
        "decided",
        row.id,
        *data.model_dump(by_alias=True),
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return StockReorderSuggestionOut.model_validate(row, from_attributes=True)


async def set_asset_status(writer: Writer, row: Asset, data: AssetStatusIn) -> AssetOut:
    if row.status == "disposed":
        raise conflict()
    if data.disposed_on is not None and data.disposed_on < row.purchased_on:
        raise invalid("disposedOn")
    row.status, row.disposed_on, row.updated_at = data.status, data.disposed_on, timestamp(row.updated_at)
    await writer.audit("asset", "statusChanged", row.id, "status", "disposedOn", "updatedAt")
    return AssetOut.model_validate(row, from_attributes=True)
