"""Laboratory safety test records for two tenants."""

from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, Table, text

from nexus.modules.m89.models import EquipmentCalibration, LabRiskCheck, LabSafetyLogEntry

LOGS, RISKS, CALIBRATIONS = TABLES = tuple(
    cast(Table, model.__table__) for model in (LabSafetyLogEntry, LabRiskCheck, EquipmentCalibration)
)
NOW = datetime(2026, 12, 11, 9, 0, 0, 1, tzinfo=UTC)
ITEM = {"key": "ppe_ready", "label": "Protective equipment", "result": "pass"}


def seed(conn: Connection, tenant: str, staff_id: str) -> None:
    scope = {"tenant_id": f"ten-{tenant}", "institution_id": f"ins-{tenant}"}
    for suffix in ("a", "b"):
        refs = {"room": f"m89-{tenant}-room-{suffix}", "asset": f"m89-{tenant}-asset-{suffix}"}
        args = {**scope, **refs, "code": f"NEX-449-{suffix.upper()}"}
        conn.execute(
            text("""
                INSERT INTO rooms (id, tenant_id, institution_id, code, name, kind, active)
                VALUES (:room, :tenant_id, :institution_id, :code, 'Lab', 'lab', true)
                """),
            args,
        )
        conn.execute(
            text("""
                INSERT INTO assets (id, tenant_id, institution_id, tag, name, category,
                    purchased_on, purchase_cost, currency, depreciation_method, residual_value, status)
                VALUES (:asset, :tenant_id, :institution_id, :code, 'Scale', 'lab',
                    '2026-01-01', 100, 'INR', 'none', 0, 'in_use')
                """),
            args,
        )
    conn.execute(
        text("""
            INSERT INTO stock_items (id, tenant_id, sku, name, unit, reorder_level, reorder_quantity,
                unit_cost, currency, active)
            VALUES (:id, :tenant_id, 'NEX-449', 'Lab stock', 'litre', 1, 2, 100, 'INR', true)
            """),
        {"id": f"m89-{tenant}-stock", **scope},
    )
    for client_num, suffix in enumerate(("b", "a"), start=1):
        conn.execute(
            LOGS.insert().values(
                **scope,
                id=f"m89-{tenant}-log-{suffix}",
                client_id=UUID(int=client_num, version=4),
                room_id=f"m89-{tenant}-room-a",
                kind="inspection",
                logged_by_staff_profile_id=staff_id,
                occurred_at=NOW,
                created_at=NOW,
            )
        )
    row = {"tenant_id": scope["tenant_id"], "created_at": NOW}
    conn.execute(
        RISKS.insert().values(
            **row,
            id=f"m89-{tenant}-risk",
            room_id=f"m89-{tenant}-room-a",
            session_label="Equipment check",
            items=[ITEM],
            outcome="cleared",
            checked_by_staff_profile_id=staff_id,
            checked_at=NOW,
        )
    )
    conn.execute(
        CALIBRATIONS.insert().values(
            **row,
            id=f"m89-{tenant}-cal",
            asset_id=f"m89-{tenant}-asset-a",
            kind="calibration",
            performed_on=NOW.date(),
            result="pass",
            performed_by="External lab",
            certificate_file_id="file-m89-calibration",
            recorded_by_staff_profile_id=staff_id,
            updated_at=NOW,
        )
    )
