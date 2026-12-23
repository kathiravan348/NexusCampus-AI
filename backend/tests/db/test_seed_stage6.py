"""Stage 6 (part 1) demo seed tests (NEX-643): counts, idempotency, sealing, append-only, tenant guard, API reads."""

from collections import Counter
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.vault import Vault
from nexus.seed import demo
from nexus.seed.demo import load_fixtures, seed
from nexus.seed.stage3 import STAGE3_TABLES, Sealer
from nexus.seed.stage4 import STAGE4_TABLES
from nexus.seed.stage5 import STAGE5_TABLES
from nexus.seed.stage6 import _APPEND_ONLY, STAGE6_TABLES, _tenant_rows, seed_stage6
from tests.db.conftest import DbUrls
from tests.db.test_seed import _assert_seeded_columns_are_sealed, _seeded_rows, _staff_session


def test_stage6_seed_round_trips_and_matches_the_api(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    stage6 = fixtures["stage6"]
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    earlier_tables = (
        *(pair for pair in STAGE3_TABLES if pair[1] != "academic_calendars"),
        *STAGE4_TABLES,
        *STAGE5_TABLES,
    )
    all_tables = (*earlier_tables, *STAGE6_TABLES)
    tenant_ids = [t["id"] for t in fixtures["tenants"]]
    try:
        seed(test_db.owner_url, reset=True, data={**fixtures, "stage6": {}, "stage7": {}}, vault=vault)
        with engine.connect() as conn:
            earlier_rows = _seeded_rows(conn, vault, earlier_tables)
        seed(test_db.owner_url, vault=vault)
        with engine.connect() as conn:
            before = _seeded_rows(conn, vault, all_tables)
            # Stage 3-5 rows are unchanged by seeding Stage 6.
            assert {name: before[name] for name in earlier_rows} == earlier_rows
            # Every Stage 6 table holds its expected row count per tenant (risk_signal_settings stays empty).
            for key, table_name in STAGE6_TABLES:
                expected_counts: Counter[str] = Counter()
                for tid in tenant_ids:
                    n = len(_tenant_rows(stage6, key, tid))
                    if n:
                        expected_counts[tid] = n
                actual_counts = Counter(row["tenant_id"] for row in before[table_name])
                assert actual_counts == expected_counts, table_name
            assert before["risk_signal_settings"] == []
            # Every ENCRYPTED_COLUMNS column in Stage 6 tables holds only ciphertext (`v1:`).
            stage6_table_names = {name for _, name in STAGE6_TABLES}
            _assert_seeded_columns_are_sealed(conn, stage6_table_names, require_all=True)
            # Verify no sealed column matches the fixture plaintext.
            for (table_name, column_name), spec in ENCRYPTED_COLUMNS.items():
                if table_name not in stage6_table_names:
                    continue
                assert spec.purpose in {"field_health", "tenant_data"}
                raw_values = conn.scalars(
                    text(f'SELECT "{column_name}" FROM {table_name} WHERE "{column_name}" IS NOT NULL')  # noqa: S608
                ).all()
                assert all(v.startswith("v1:") for v in raw_values), (table_name, column_name)
                if table_name == "clinic_visits" and column_name == "complaint":
                    plain_values = {r["complaint"] for r in stage6["clinicVisits"]}
                    assert not (set(raw_values) & plain_values)
                if table_name == "visitor_passes" and column_name == "denied_reason":
                    plain_values = {r["deniedReason"] for r in stage6["visitorPasses"] if r["deniedReason"]}
                    assert not (set(raw_values) & plain_values)
                if table_name == "gate_restrictions" and column_name == "note":
                    plain_values = {r["note"] for r in stage6["gateRestrictions"]}
                    assert not (set(raw_values) & plain_values)

        # Second run is idempotent.
        seed(test_db.owner_url, vault=vault)
        with engine.begin() as conn:
            assert _seeded_rows(conn, vault, all_tables) == before
            # Append-only trigger refuses UPDATE after a seed.
            sample_id = conn.scalar(text("SELECT id FROM gate_log_entries LIMIT 1"))
            with pytest.raises(DBAPIError, match="append-only"):
                conn.execute(
                    text("UPDATE gate_log_entries SET gate_id = 'tampered' WHERE id = :id"),
                    {"id": sample_id},
                )
        # Re-open a clean transaction after the expected DBAPIError rollback.
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
            session = _staff_session(conn, "ten-rv", "ses-rv-helen-1")
        # One read per module returns a seeded demo row through the API.
        client.cookies.set("nexus_session", session)
        reads = {
            "visitor-passes": ("visitorPasses", stage6["visitorPasses"][0]["tenantId"]),
            "emergency-events": ("emergencyEvents", "ten-rv"),
            "clinic-visits": ("clinicVisits", "ten-rv"),
            "behaviour-points": ("behaviourPoints", "ten-rv"),
            "campus-cards": ("campusCards", "ten-rv"),
            "menu-items": ("menuItems", "ten-rv"),
            "shop-products": ("shopProducts", "ten-rv"),
            "transport-routes": ("transportRoutes", "ten-rv"),
        }
        for route, (key, _) in reads.items():
            response = client.get(f"/api/v1/{route}")
            assert response.status_code == 200, (route, response.text)
            expected_ids = {row["id"] for row in stage6[key] if row["tenantId"] == "ten-rv"}
            returned_ids = {row["id"] for row in response.json()["items"]}
            assert expected_ids & returned_ids, (route, expected_ids, returned_ids)
        # Reset keeps append-only triggers active afterwards.
        seed(test_db.owner_url, reset=True, vault=vault)
        with engine.begin() as conn:
            for tbl in sorted(_APPEND_ONLY):
                row_id = conn.scalar(text(f"SELECT id FROM {tbl} LIMIT 1"))  # noqa: S608
                if row_id is None:
                    continue
                with pytest.raises(DBAPIError, match="append-only"):
                    conn.execute(
                        text(f"UPDATE {tbl} SET tenant_id = tenant_id WHERE id = :id"),  # noqa: S608
                        {"id": row_id},
                    )
                break
    finally:
        client.cookies.clear()
        try:
            seed(test_db.owner_url, reset=True)
        finally:
            engine.dispose()


def test_stage6_seed_rejects_a_cross_tenant_fixture_id(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    original = next(row for row in fixtures["stage6"]["visitorPasses"] if row["tenantId"] == "ten-rv")
    rv_campus = original["campusId"]
    nb_campus = next(row for row in fixtures["campuses"] if row["tenantId"] == "ten-nb")["id"]
    nb_staff = next(row for row in fixtures["stage6"]["visitorPasses"] if row["tenantId"] == "ten-nb")[
        "createdByStaffProfileId"
    ]
    conflicting = {
        **original,
        "tenantId": "ten-nb",
        "campusId": nb_campus,
        "hostStaffProfileId": nb_staff,
        "createdByStaffProfileId": nb_staff,
    }
    vault: Vault = cast(FastAPI, client.app).state.vault
    sealer = Sealer(vault)
    engine = create_engine(test_db.owner_url)
    try:
        seed(test_db.owner_url, reset=True, data={**fixtures, "stage6": {}, "stage7": {}}, vault=vault)
        with engine.begin() as conn:
            demo._scope(conn, "ten-rv")
            seed_stage6(conn, {"visitorPasses": [{**original, "campusId": rv_campus}]}, "ten-rv", sealer)
        with engine.begin() as conn:
            demo._scope(conn, "ten-nb")
            with pytest.raises(ValueError, match="fixture ID belongs to a different tenant"):
                seed_stage6(conn, {"visitorPasses": [conflicting]}, "ten-nb", sealer)
        with engine.connect() as conn:
            assert (
                conn.scalar(text("SELECT tenant_id FROM visitor_passes WHERE id = :id"), {"id": original["id"]})
                == "ten-rv"
            )
    finally:
        sealer.close()
        seed(test_db.owner_url, reset=True)
        engine.dispose()
