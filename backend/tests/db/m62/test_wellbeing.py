"""M62 database fixtures and read guard checks."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import (
    API,
    GUARDIAN,
    MANAGER,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def wellbeing_db(test_db: DbUrls) -> Iterator[dict[str, Any]]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
    try:
        yield {"engine": engine, "ids": ids, "urls": test_db}
    finally:
        with engine.begin() as conn:
            for table in ("behaviour_points", "safeguarding_chronology_entries"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            for table in (
                "behaviour_incident_learners",
                "behaviour_incidents",
                "counselling_sessions",
                "safeguarding_cases",
                "risk_signals",
                "risk_signal_settings",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            for key in set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'"))) - keys:
                conn.execute(
                    text("DELETE FROM idempotency_keys WHERE tenant_id = 'ten-nb' AND key = :key"), {"key": key}
                )
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_read_guards(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    paths = (
        "behaviour-points",
        "behaviour-incidents",
        "counselling-sessions",
        "safeguarding-cases",
        "risk-signals",
        "risk-signal-setting",
    )
    sign_in(client, kc, **MANAGER)
    with wellbeing_db["engine"].begin() as conn:
        before = conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm62.wellbeing.read'"))
    for path in paths:
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        if path == "risk-signal-setting":
            assert response.json()["enabled"] is False
        else:
            assert response.json()["items"] == []
    for path in (
        "behaviour-incidents/missing",
        "safeguarding-cases/missing",
        "safeguarding-cases/missing/chronology",
        "behaviour-points?learnerId=missing",
    ):
        assert client.get(API + path).status_code == 404
    for path in (
        "behaviour-points?kind=bad",
        "behaviour-incidents?severity=bad",
        "safeguarding-cases?status=bad",
        "risk-signals?decision=bad",
    ):
        assert client.get(API + path).status_code == 422
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "behaviour-points").status_code == 200
    for path in paths[1:]:
        assert client.get(API + path).status_code == 403
    with wellbeing_db["engine"].begin() as conn:
        revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.record")
    try:
        sign_in(client, kc, **TEACHER)
        for path in paths:
            assert client.get(API + path).status_code == 403
    finally:
        with wellbeing_db["engine"].begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m62.behaviour.record")
    sign_in(client, kc, **GUARDIAN)
    for path in paths:
        assert client.get(API + path).status_code == 403
    with wellbeing_db["engine"].begin() as conn:
        learner = conn.execute(
            text("""
            SELECT u.email, u.idp_subject
            FROM users u JOIN role_profiles p ON p.person_id = u.person_id AND p.tenant_id = u.tenant_id
            WHERE u.tenant_id = 'ten-nb' AND p.kind = 'learner' AND u.status = 'active'
            ORDER BY u.id LIMIT 1
            """)
        ).one()
    sign_in(client, kc, organization=[TENANT_A], email=learner.email, sub=learner.idp_subject or "kc-m62-learner")
    for path in paths:
        assert client.get(API + path).status_code == 403
    with wellbeing_db["engine"].begin() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm62.wellbeing.read'"))
            == before + len(paths) + 1
        )
        assert (
            conn.scalar(
                text("SELECT count(*) FROM audit_events WHERE action = 'm62.wellbeing.read' AND changes <> '[]'::jsonb")
            )
            == 0
        )


def test_privileges(wellbeing_db: dict[str, Any]) -> None:
    app = create_engine(wellbeing_db["urls"].app_url)
    try:
        with app.connect() as conn:
            for statement in (
                "UPDATE behaviour_points SET note = NULL",
                "UPDATE safeguarding_chronology_entries SET text = 'bad'",
                "DELETE FROM behaviour_points",
                "DELETE FROM behaviour_incidents",
                "DELETE FROM behaviour_incident_learners",
                "DELETE FROM counselling_sessions",
                "DELETE FROM safeguarding_cases",
                "DELETE FROM safeguarding_chronology_entries",
                "DELETE FROM risk_signals",
                "DELETE FROM risk_signal_settings",
                "TRUNCATE behaviour_points",
                "TRUNCATE safeguarding_chronology_entries",
                "INSERT INTO risk_signals (id) VALUES ('bad')",
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(statement))
    finally:
        app.dispose()
    for statement in ("TRUNCATE behaviour_points", "TRUNCATE safeguarding_chronology_entries"):
        with pytest.raises(ProgrammingError, match="append-only"), wellbeing_db["engine"].begin() as conn:
            conn.execute(text(statement))


def test_tenant_scope_and_entitlement(client: TestClient, kc: FakeKeycloak, wellbeing_db: dict[str, Any]) -> None:
    engine = wellbeing_db["engine"]
    with engine.begin() as conn:
        other = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO safeguarding_cases
                    (id, tenant_id, learner_id, category, level, status, lead_staff_profile_id,
                     opened_at, created_at, updated_at)
                VALUES ('case-other', :tenant, :learner, 'other', 'concern', 'open', :lead, now(), now(), now())
                """),
            {"tenant": TENANT_B, "learner": other["learner"], "lead": other["staff1"]},
        )
    sign_in(client, kc, **MANAGER)
    assert client.get(API + "safeguarding-cases").json()["items"] == []
    assert client.get(API + "safeguarding-cases/case-other").status_code == 404
    assert client.get(API + "safeguarding-cases/case-other/chronology").status_code == 404
    assert client.get(API + "behaviour-points", params={"learnerId": other["learner"]}).status_code == 404
    for statement in (
        "UPDATE safeguarding_cases SET status = 'closed'",
        "UPDATE safeguarding_cases SET category = 'bad'",
        "UPDATE safeguarding_cases SET level = 'bad'",
        "UPDATE safeguarding_cases SET status = 'bad'",
        "UPDATE safeguarding_cases SET external_reference_last4 = '12345'",
        "UPDATE safeguarding_cases SET status = 'closed', closed_at = opened_at - interval '1 minute'",
        "UPDATE safeguarding_cases SET updated_at = created_at - interval '1 minute'",
        "INSERT INTO risk_signal_settings (tenant_id, enabled) VALUES ('ten-nb', true)",
    ):
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text(statement))
    with engine.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M62'"))
    try:
        sign_in(client, kc, **MANAGER)
        result = client.get(API + "behaviour-points")
        assert result.status_code == 403 and result.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M62'")
            )


def assert_point_constraints(engine: Engine, row_id: str) -> None:
    for invalid in (
        {"kind": "bad"},
        {"points": 0},
        {"points": -1},
        {"points": 51},
        {"kind": "negative", "points": -51},
        {"category": ""},
        {"category": "a" * 61},
        {"note": "plaintext"},
    ):
        values = {"kind": "positive", "points": 1, "category": "Participation", "note": None}
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO behaviour_points
                        (id, tenant_id, learner_id, kind, category, points, awarded_at, awarded_by_staff_profile_id,
                         note, client_id, device_id)
                    SELECT :id, tenant_id, learner_id, :kind, :category, :points, awarded_at,
                           awarded_by_staff_profile_id, :note, :client, device_id
                    FROM behaviour_points WHERE id = :original
                    """),
                {**values, **invalid, "id": str(uuid4()), "client": str(uuid4()), "original": row_id},
            )
