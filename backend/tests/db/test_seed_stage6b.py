"""Stage 6 part 2 demo seed tests."""

from collections import Counter
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.vault import Vault
from nexus.seed import demo
from nexus.seed.demo import load_fixtures, seed
from nexus.seed.stage3 import STAGE3_TABLES, Sealer, _snake
from nexus.seed.stage4 import STAGE4_TABLES
from nexus.seed.stage5 import STAGE5_TABLES
from nexus.seed.stage6 import STAGE6_TABLES
from nexus.seed.stage6b import STAGE6B_TABLES, _tenant_rows, seed_stage6b
from tests.db.conftest import DbUrls
from tests.db.test_seed import _assert_seeded_columns_are_sealed, _seeded_rows, _staff_session


def test_stage6b_seed_round_trips_and_matches_api(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    data = fixtures["stage6b"]
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    earlier_tables = (
        *(pair for pair in STAGE3_TABLES if pair[1] != "academic_calendars"),
        *STAGE4_TABLES,
        *STAGE5_TABLES,
        *STAGE6_TABLES,
    )
    all_tables = (*earlier_tables, *STAGE6B_TABLES)
    try:
        seed(test_db.owner_url, reset=True, data={**fixtures, "stage6b": {}}, vault=vault)
        with engine.connect() as conn:
            earlier = _seeded_rows(conn, vault, earlier_tables)
        seed(test_db.owner_url, vault=vault)
        with engine.connect() as conn:
            before = _seeded_rows(conn, vault, all_tables)
            assert {name: before[name] for name in earlier} == earlier
            for key, name in STAGE6B_TABLES:
                counts: Counter[str] = Counter()
                for tenant in fixtures["tenants"]:
                    tid = tenant["id"]
                    count = len(_tenant_rows(data, key, tid))
                    if count:
                        counts[tid] = count
                assert Counter(row["tenant_id"] for row in before[name]) == counts, name
            names = {name for _, name in STAGE6B_TABLES}
            _assert_seeded_columns_are_sealed(conn, names, require_all=True)
            for (name, field), _ in ENCRYPTED_COLUMNS.items():
                if name not in names:
                    continue
                key = next(key for key, table in STAGE6B_TABLES if table == name)
                plaintext = {
                    str(value)
                    for row in data[key]
                    for camel, value in row.items()
                    if _snake(camel) == field and value is not None
                }
                stored = conn.scalars(
                    text(f'SELECT "{field}" FROM {name} WHERE "{field}" IS NOT NULL')  # noqa: S608
                ).all()
                assert all(value.startswith("v1:") for value in stored)
                assert not (set(stored) & plaintext)
        seed(test_db.owner_url, vault=vault)
        with engine.connect() as conn:
            assert _seeded_rows(conn, vault, all_tables) == before
        _assert_append_only(engine)
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
            nb_session = _staff_session(conn, "ten-nb", "ses-nb-robert-1")
        client.cookies.set("nexus_session", nb_session)
        for route, key in {
            "hostel-blocks": "hostelBlocks",
            "campus-events": "campusEvents",
            "sport-teams": "sportTeams",
            "trips": "trips",
            "recruiters": "recruiters",
            "internships": "internships",
            "international-profiles": "internationalProfiles",
            "alumni": "alumni",
        }.items():
            if key == "trips":
                with engine.begin() as conn:
                    conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
                    session = _staff_session(conn, "ten-rv", "ses-rv-helen-1")
                client.cookies.set("nexus_session", session)
                tid = "ten-rv"
            else:
                client.cookies.set("nexus_session", nb_session)
                tid = "ten-nb"
            response = client.get(f"/api/v1/{route}")
            assert response.status_code == 200, route
            expected = {row["id"] for row in data[key] if row["tenantId"] == tid}
            assert expected & {row["id"] for row in response.json()["items"]}, route
        seed(test_db.owner_url, reset=True, vault=vault)
        _assert_append_only(engine)
    finally:
        client.cookies.clear()
        try:
            seed(test_db.owner_url, reset=True)
        finally:
            engine.dispose()


def _assert_append_only(engine: Engine) -> None:
    with engine.begin() as conn, pytest.raises(DBAPIError, match="append-only"):
        conn.execute(text("UPDATE house_points SET tenant_id = tenant_id"))
    with engine.begin() as conn, pytest.raises(DBAPIError, match="append-only"):
        conn.execute(text("UPDATE employer_reviews SET tenant_id = tenant_id"))


def test_stage6b_seed_rejects_cross_tenant_id(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    original = fixtures["stage6b"]["hostelBlocks"][0]
    other = next(row for row in fixtures["stage6b"]["hostelBlocks"] if row["tenantId"] == "ten-nb")
    conflict = {**other, "id": original["id"]}
    vault: Vault = cast(FastAPI, client.app).state.vault
    sealer = Sealer(vault)
    engine = create_engine(test_db.owner_url)
    try:
        seed(test_db.owner_url, reset=True, vault=vault)
        with engine.begin() as conn:
            demo._scope(conn, "ten-nb")
            with pytest.raises(ValueError, match="fixture ID belongs to a different tenant"):
                seed_stage6b(conn, {"hostelBlocks": [conflict]}, "ten-nb", sealer)
    finally:
        sealer.close()
        try:
            seed(test_db.owner_url, reset=True)
        finally:
            engine.dispose()
