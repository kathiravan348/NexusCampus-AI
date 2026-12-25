"""Stage 6 (part 1) demo fixtures (M60, M85, M61, M62, M56, M54, M55, M52), under the caller's tenant scope."""

from collections.abc import Callable
from hashlib import sha256
from typing import cast
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, and_, column, select, table
from sqlalchemy.dialects.postgresql import JSONB, insert

from nexus.seed.stage3 import _JSON, Row, Sealer, _columns, _snake

# Parents first. All 56 tables of migrations 0100_visitors .. 0107_transport.
STAGE6_TABLES: tuple[tuple[str, str], ...] = (
    # M60 visitors and gate (0100)
    ("visitorPasses", "visitor_passes"),
    ("gateLogEntries", "gate_log_entries"),
    ("gateRestrictions", "gate_restrictions"),
    # M85 emergency (0101): broadcasts reference emergency_ai_drafts
    ("emergencyEvents", "emergency_events"),
    ("emergencyAiDrafts", "emergency_ai_drafts"),
    ("emergencyBroadcasts", "emergency_broadcasts"),
    ("musterEntries", "muster_entries"),
    ("reunifications", "reunifications"),
    ("crisisLogEntries", "crisis_log_entries"),
    # M61 health (0102): health_incidents reference emergency_events and clinic_visits
    ("healthFiles", "health_files"),
    ("clinicVisits", "clinic_visits"),
    ("medicationOrders", "medication_orders"),
    ("medicationAdministrations", "medication_administrations"),
    ("immunisations", "immunisations"),
    ("allergies", "allergies"),
    ("healthIncidents", "health_incidents"),
    # M62 wellbeing and safeguarding (0103): behaviour_incidents reference safeguarding_cases
    ("safeguardingCases", "safeguarding_cases"),
    ("behaviourPoints", "behaviour_points"),
    ("behaviourIncidents", "behaviour_incidents"),
    ("behaviourIncidentLearners", "behaviour_incident_learners"),
    ("counsellingSessions", "counselling_sessions"),
    ("safeguardingChronology", "safeguarding_chronology_entries"),
    ("riskSignals", "risk_signals"),
    ("riskSignalSettings", "risk_signal_settings"),
    # M56 campus card and wallet (0104)
    ("campusCards", "campus_cards"),
    ("wallets", "wallets"),
    ("walletEntries", "wallet_entries"),
    ("topUps", "top_ups"),
    ("spendingLimits", "spending_limits"),
    ("accessTaps", "access_taps"),
    # M54 canteen (0105): pos_sales reference wallet_entries
    ("menuItems", "menu_items"),
    ("dailyMenus", "daily_menus"),
    ("dailyMenuItems", "daily_menu_items"),
    ("mealPlans", "meal_plans"),
    ("preOrders", "pre_orders"),
    ("preOrderItems", "pre_order_items"),
    ("posSales", "pos_sales"),
    ("posSaleLines", "pos_sale_lines"),
    ("demandForecasts", "demand_forecasts"),
    # M55 campus shop (0106): shop_orders and shop_sales reference wallet_entries
    ("shopProducts", "shop_products"),
    ("shopVariants", "shop_variants"),
    ("shopOrders", "shop_orders"),
    ("shopOrderLines", "shop_order_lines"),
    ("shopSales", "shop_sales"),
    ("shopSaleLines", "shop_sale_lines"),
    ("restockSuggestions", "restock_suggestions"),
    # M52 transport (0107)
    ("transportRoutes", "transport_routes"),
    ("transportRouteStops", "transport_route_stops"),
    ("vehicles", "vehicles"),
    ("driverAssignments", "driver_assignments"),
    ("stopAssignments", "stop_assignments"),
    ("transportTrips", "transport_trips"),
    ("vehiclePositions", "vehicle_positions"),
    ("boardingScans", "boarding_scans"),
    ("delayAlerts", "delay_alerts"),
    ("routeSuggestions", "route_suggestions"),
)
STAGE6_TABLES_CHILD_FIRST: tuple[str, ...] = tuple(name for _, name in reversed(STAGE6_TABLES))

_COMPOSITE_KEYS: dict[str, tuple[str, ...]] = {
    "risk_signal_settings": ("tenant_id",),
    "daily_menu_items": ("daily_menu_id", "position"),
    "pre_order_items": ("pre_order_id", "position"),
    "pos_sale_lines": ("pos_sale_id", "position"),
    "shop_order_lines": ("order_id", "position"),
    "shop_sale_lines": ("sale_id", "position"),
    "transport_route_stops": ("tenant_id", "route_id", "id"),
    "vehicle_positions": ("tenant_id", "trip_id", "vehicle_id", "at"),
}
_PARENT_TENANT: dict[str, tuple[str, str]] = {
    "vehiclePositions": ("transportTrips", "tripId"),
}
# Append-only tables with `<table_name>_append_only` triggers across migrations 0100..0107 (D208 rule 3).
_APPEND_ONLY: frozenset[str] = frozenset(
    {
        "gate_log_entries",
        "muster_entries",
        "reunifications",
        "crisis_log_entries",
        "medication_administrations",
        "behaviour_points",
        "safeguarding_chronology_entries",
        "wallet_entries",
        "access_taps",
        "pos_sales",
        "pos_sale_lines",
        "shop_sales",
        "shop_sale_lines",
        "boarding_scans",
    }
)
# Dev-only reset: disable and re-enable each append-only trigger inside the reset's single transaction.
RESET_SQL: dict[str, tuple[str, ...]] = {
    name: (
        f"ALTER TABLE {name} DISABLE TRIGGER {name}_append_only",
        f"DELETE FROM {name} WHERE tenant_id = :t",  # noqa: S608
        f"ALTER TABLE {name} ENABLE TRIGGER {name}_append_only",
    )
    for name in sorted(_APPEND_ONLY)
}


def row_tenant(data: Row, key: str, row: Row) -> str | None:
    """The tenant a fixture row belongs to (its own `tenantId`, else its parent's)."""
    if "tenantId" in row:
        return cast(str | None, row["tenantId"])
    if key not in _PARENT_TENANT:
        return None
    parent_key, field = _PARENT_TENANT[key]
    return next((parent["tenantId"] for parent in data.get(parent_key, []) if parent["id"] == row[field]), None)


def _pos_sale(row: Row) -> Row:
    override = row.get("allergyOverride")
    rest = {k: v for k, v in row.items() if k not in ("allergyOverride", "lines")}
    return {
        **rest,
        "overrideReason": override["reason"] if override else None,
        "overrideByStaffProfileId": override["byStaffProfileId"] if override else None,
    }


def _health_files(data: Row, tenant_id: str) -> list[Row]:
    """Metadata-only rows for file IDs referenced by M61 fixtures (no file bytes)."""
    seen: dict[str, Row] = {}

    def register(file_id: str | None, purpose: str, learner_id: str, staff_id: str, at: str) -> None:
        if not file_id or file_id in seen:
            return
        seen[file_id] = {
            "id": file_id,
            "tenantId": tenant_id,
            "purpose": purpose,
            "learnerId": learner_id,
            "contentType": "application/pdf",
            "sizeBytes": 1024,
            "sha256": sha256(f"nexus-demo:health_files:{file_id}".encode()).hexdigest(),
            "objectKey": f"demo/{tenant_id}/health/{file_id}.pdf",
            "uploadedByStaffProfileId": staff_id,
            "completedAt": at,
        }

    for row in data.get("allergies", []):
        if row.get("tenantId") == tenant_id:
            register(
                row.get("emergencyPlanFileId"),
                "allergy_plan",
                row["learnerId"],
                row["verifiedByStaffProfileId"],
                row["createdAt"],
            )
    for row in data.get("immunisations", []):
        if row.get("tenantId") == tenant_id:
            register(
                row.get("evidenceFileId"),
                "immunisation_evidence",
                row["learnerId"],
                row["recordedByStaffProfileId"],
                row["createdAt"],
            )
    for row in data.get("medicationOrders", []):
        if row.get("tenantId") == tenant_id:
            register(
                row.get("consentFileId"),
                "allergy_plan",
                row["learnerId"],
                row["createdByStaffProfileId"],
                row["createdAt"],
            )
    return list(seen.values())


def _tenant_rows(data: Row, key: str, tenant_id: str) -> list[Row]:
    if key == "healthFiles":
        return _health_files(data, tenant_id)
    if key == "behaviourIncidentLearners":
        return [
            {
                "id": str(uuid5(NAMESPACE_URL, f"nexus-demo:behaviour_incident_learners:{row['id']}:{pos}")),
                "tenantId": tenant_id,
                "incidentId": row["id"],
                "learnerId": learner_id,
                "position": pos,
            }
            for row in data.get("behaviourIncidents", [])
            if row.get("tenantId") == tenant_id
            for pos, learner_id in enumerate(row.get("learnerIds", []))
        ]
    if key == "dailyMenuItems":
        return [
            {"tenantId": tenant_id, "dailyMenuId": row["id"], "position": pos, "itemId": item_id}
            for row in data.get("dailyMenus", [])
            if row.get("tenantId") == tenant_id
            for pos, item_id in enumerate(row.get("itemIds", []))
        ]
    if key == "preOrderItems":
        return [
            {"tenantId": tenant_id, "preOrderId": row["id"], "position": pos, "itemId": item_id}
            for row in data.get("preOrders", [])
            if row.get("tenantId") == tenant_id
            for pos, item_id in enumerate(row.get("itemIds", []))
        ]
    if key == "posSaleLines":
        return [
            {"tenantId": tenant_id, "posSaleId": row["id"], "position": pos, **line}
            for row in data.get("posSales", [])
            if row.get("tenantId") == tenant_id
            for pos, line in enumerate(row.get("lines", []))
        ]
    if key == "shopOrderLines":
        return [
            {"tenantId": tenant_id, "orderId": row["id"], "position": pos, **line}
            for row in data.get("shopOrders", [])
            if row.get("tenantId") == tenant_id
            for pos, line in enumerate(row.get("lines", []))
        ]
    if key == "shopSaleLines":
        return [
            {"tenantId": tenant_id, "saleId": row["id"], "position": pos, **line}
            for row in data.get("shopSales", [])
            if row.get("tenantId") == tenant_id
            for pos, line in enumerate(row.get("lines", []))
        ]
    if key == "transportRouteStops":
        return [
            {
                "tenantId": tenant_id,
                "routeId": row["id"],
                "id": stop["id"],
                "name": stop["name"],
                "stopOrder": stop["order"],
                "scheduledTime": stop["scheduledTime"],
                "latitude": stop["latitude"],
                "longitude": stop["longitude"],
            }
            for row in data.get("transportRoutes", [])
            if row.get("tenantId") == tenant_id
            for stop in row.get("stops", [])
        ]
    reshape = _RESHAPE.get(key, dict)
    rows = [
        reshape({**row, "tenantId": tenant_id}) for row in data.get(key, []) if row_tenant(data, key, row) == tenant_id
    ]
    if key == "gateLogEntries":
        return sorted(rows, key=lambda r: r.get("correctsEntryId") is not None)
    if key == "shopSales":
        return sorted(rows, key=lambda r: r.get("returnsSaleId") is not None)
    return rows


_RESHAPE: dict[str, Callable[[Row], Row]] = {
    "posSales": _pos_sale,
}


def seed_stage6(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert one tenant's Stage 6 (part 1) demo rows and return counts written per table."""
    counts: dict[str, int] = {}
    for key, table_name in STAGE6_TABLES:
        rows = _tenant_rows(data, key, tenant_id)
        if not rows:
            continue
        columns = _columns(conn, table_name)
        destination = table(
            table_name,
            *(column(name, JSONB(none_as_null=True) if kind in _JSON else None) for name, kind in columns.items()),
        )
        keys = _COMPOSITE_KEYS.get(table_name, ("id",))
        for row in rows:
            record = {
                name: sealer.seal(tenant_id, table_name, name, value)
                for name, value in ((_snake(field), value) for field, value in row.items())
                if name in columns
            }
            if "client_id" in columns and "client_id" not in record:
                record["client_id"] = str(uuid5(NAMESPACE_URL, f"nexus-demo:{table_name}:{row['id']}"))
            insertion = insert(destination).values(record)
            if table_name in _APPEND_ONLY:
                owner = conn.scalar(
                    select(destination.c.tenant_id).where(and_(*(destination.c[k] == record[k] for k in keys)))
                )
                if owner is not None:
                    if owner != tenant_id:
                        raise ValueError(f"Cannot seed {table_name}: a fixture ID belongs to a different tenant")
                    continue
                conn.execute(insertion.on_conflict_do_nothing(index_elements=keys))
                continue
            # Only the trip scheduler can substitute vehicles. Preserve the existing bus on seed replay.
            protected = (*keys, "tenant_id", "vehicle_id") if table_name == "transport_trips" else (*keys, "tenant_id")
            statement = insertion.on_conflict_do_update(
                index_elements=keys,
                set_={name: insertion.excluded[name] for name in record if name not in protected},
                where=destination.c.tenant_id == insertion.excluded.tenant_id,
            ).returning(destination.c.tenant_id)
            if conn.scalar(statement) is None:
                raise ValueError(f"Cannot seed {table_name}: a fixture ID belongs to a different tenant")
        counts[table_name] = len(rows)
    return counts
