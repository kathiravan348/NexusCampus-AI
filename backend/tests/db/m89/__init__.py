"""Laboratory safety test records for two tenants."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, Table, text

from nexus.modules.m89.models import (
    EquipmentCalibration,
    LabRiskCheck,
    LabSafetyLogEntry,
    PracticalCompetency,
    PracticalLogEntry,
)

LOGS, RISKS, CALIBRATIONS = TABLES = tuple(
    cast(Table, model.__table__) for model in (LabSafetyLogEntry, LabRiskCheck, EquipmentCalibration)
)
NOW = datetime(2026, 12, 11, 9, 0, 0, 1, tzinfo=UTC)
ITEM = {"key": "ppe_ready", "label": "Protective equipment", "result": "pass"}
COMPETENCIES = cast(Table, PracticalCompetency.__table__)
PRACTICAL_ENTRIES = cast(Table, PracticalLogEntry.__table__)


def practical_learners(conn: Connection, tenant: str, count: int) -> list[str]:
    return list(
        conn.scalars(
            text("""
            WITH profiles AS (
                SELECT *, 'practical-' || tenant_id || '-' || row_number() OVER (ORDER BY id) AS learner_id
                FROM role_profiles WHERE tenant_id = :tenant AND kind = 'learner' ORDER BY id LIMIT :count
            )
            INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id,
                learner_number, status, admission_date, retention_state, custom_fields)
            SELECT learner_id, tenant_id, institution_id, campus_id, person_id, id,
                learner_id, 'enrolled', '2026-01-01', 'active', '{}'::jsonb FROM profiles
            RETURNING id
            """),
            {"tenant": f"ten-{tenant}", "count": count},
        )
    )


def practical_competency(tenant: str, kind: str) -> dict[str, object]:
    return {
        "id": f"practical-{tenant}-{kind}",
        "tenant_id": f"ten-{tenant}",
        "institution_id": f"ins-{tenant}",
        "code": f"COMP-{kind.upper()}",
        "title": "Simulator competency",
        "kind": kind,
        "required_signoffs": 2,
        "required_hours": Decimal("1.1") if kind == "flight" else None,
        "active": True,
        "created_at": NOW,
        "updated_at": NOW,
    }


def practical_entry(
    tenant: str,
    learner: str,
    staff: str,
    number: int,
    *,
    competency: str = "flight",
    status: str = "submitted",
    seconds: int = 1890,
) -> dict[str, object]:
    return {
        "id": f"practical-{tenant}-entry-{number}",
        "tenant_id": f"ten-{tenant}",
        "client_id": UUID(int=number, version=4),
        "competency_id": f"practical-{tenant}-{competency}",
        "learner_id": learner,
        "started_at": NOW - timedelta(seconds=seconds),
        "ended_at": NOW,
        "supervisor_staff_profile_id": staff,
        "evidence_file_ids": ["file-practical"],
        "status": status,
        "decided_at": None if status == "submitted" else NOW,
        "rejection_note": "Repeat the session" if status == "rejected" else None,
        "created_at": NOW,
        "updated_at": NOW,
    }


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
