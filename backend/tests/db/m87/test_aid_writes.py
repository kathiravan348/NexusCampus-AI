"""Real PostgreSQL tests for M87 aid application and eligibility match writes."""

import asyncio
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, select, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import Vault
from tests.db import m87 as fx
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

APPS = "/api/v1/aid-applications"
MATCHES = "/api/v1/aid-eligibility-matches"
GRACE = ("grace.bennett@family.test", "kc-grace")
OLIVER = ("oliver.bennett@riverside.example.edu", "kc-oliver")
HELEN = ("helen.carter@riverside.example.edu", "kc-helen")
PRIVATE_STATEMENT = "Private household hardship details for testing"
PRIVATE_NOTE = "Private rejection rationale for testing"


def _vault(client: TestClient) -> Vault:
    return cast(Vault, cast(FastAPI, client.app).state.vault)


def _sign_in(client: TestClient, kc: FakeKeycloak, user: tuple[str, str]) -> None:
    sign_in(client, kc, organization=["ten-rv"], email=user[0], sub=user[1])


def _post(
    client: TestClient,
    path: str,
    body: dict[str, object] | None = None,
    *,
    key: str | None = None,
    include_key: bool = True,
) -> Any:
    headers: dict[str, str] = {}
    if CSRF_COOKIE in client.cookies:
        headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    if include_key:
        headers["Idempotency-Key"] = key if key is not None else f"m87-{uuid4()}"
    return client.post(path, json=body, headers=headers) if body is not None else client.post(path, headers=headers)


def _today(engine: Engine) -> date:
    with engine.begin() as conn:
        zone = conn.scalar(text("SELECT time_zone FROM institutions WHERE tenant_id = 'ten-rv' ORDER BY id LIMIT 1"))
    assert isinstance(zone, str)
    return datetime.now(UTC).astimezone(ZoneInfo(zone)).date()


@pytest.fixture
def writes_db(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    cipher = FieldCipher(_vault(client))
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
            for suffix in ("rv", "nb"):
                fx.seed(conn, suffix, asyncio.run(fx.seal(cipher, f"ten-{suffix}")))
                fx.seed_awards(conn, suffix, asyncio.run(fx.seal_reasons(cipher, f"ten-{suffix}")))
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id = 'ten-rv'"))
            for table in reversed(fx.AWARD_TABLES):
                conn.execute(table.delete().where(table.c.id.like("m87-%")))
            conn.execute(fx.INVOICES.delete().where(fx.INVOICES.c.id.like("m87-%")))
            for table in reversed(fx.TABLES):
                conn.execute(table.delete().where(table.c.id.like("m87-%") | table.c.id.like("aid-app-%")))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm87-%'"))
            conn.execute(text("UPDATE tenants SET region = 'eu' WHERE id = 'ten-rv'"))
        engine.dispose()


def _payload(
    *,
    client_id: str | None = None,
    programme_id: str = "m87-rv-open",
    learner_id: str = "m87-rv-oliver",
    academic_year_id: str = "cal-rv-2026",
    statement: str | None = PRIVATE_STATEMENT,
    document_file_ids: list[str] | None = None,
) -> dict[str, object]:
    return {
        "clientId": client_id or str(uuid4()),
        "programmeId": programme_id,
        "learnerId": learner_id,
        "academicYearId": academic_year_id,
        "statement": statement,
        "documentFileIds": ["doc-001"] if document_file_ids is None else document_file_ids,
    }


def test_apply_submit_review_approve_and_sealed_audit(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    today = _today(writes_db)
    with writes_db.begin() as conn:
        fx.add_programme(conn, "m87-rv-open", opens_on=today, closes_on=today, code="AID-OPEN")
    _sign_in(client, kc, GRACE)
    key = f"m87-apply-{uuid4()}"
    body = _payload()
    created = _post(client, APPS, body, key=key)
    assert created.status_code == 201, created.text
    app_data = created.json()
    app_id = app_data["id"]
    assert app_data["status"] == "draft" and app_data["statement"] == PRIVATE_STATEMENT
    assert app_data["submittedAt"] is None and app_data["documentFileIds"] == ["doc-001"]

    replayed = _post(client, APPS, body, key=key)
    assert replayed.status_code == 201 and replayed.headers["Idempotent-Replay"] == "true"
    assert replayed.json()["id"] == app_id and replayed.json()["statement"] == PRIVATE_STATEMENT
    assert _post(client, APPS, _payload()).status_code == 409

    sub_key = f"m87-sub-{uuid4()}"
    submitted = _post(client, f"{APPS}/{app_id}/submit", key=sub_key)
    assert submitted.status_code == 200 and submitted.json()["status"] == "submitted"
    assert submitted.json()["submittedAt"] is not None
    assert _post(client, f"{APPS}/{app_id}/submit", key=sub_key).headers["Idempotent-Replay"] == "true"
    assert _post(client, f"{APPS}/{app_id}/submit").status_code == 409

    by_client = _post(client, APPS, body)
    assert by_client.status_code == 200 and by_client.json()["status"] == "submitted"

    _sign_in(client, kc, OLIVER)
    assert _post(client, APPS, body, key=key).status_code == 409
    assert _post(client, f"{APPS}/{app_id}/submit", key=sub_key).status_code == 409

    _sign_in(client, kc, HELEN)
    rev_key = f"m87-rev-{uuid4()}"
    reviewed = _post(client, f"{APPS}/{app_id}/review", key=rev_key)
    assert reviewed.status_code == 200 and reviewed.json()["status"] == "under_review"
    assert _post(client, f"{APPS}/{app_id}/review", key=rev_key).headers["Idempotent-Replay"] == "true"
    assert _post(client, f"{APPS}/{app_id}/review").status_code == 409

    dec_key = f"m87-dec-{uuid4()}"
    approve_body: dict[str, object] = {"decision": "approved", "note": None}
    approved = _post(client, f"{APPS}/{app_id}/decision", approve_body, key=dec_key)
    assert approved.status_code == 200 and approved.json()["status"] == "approved"
    assert approved.json()["decidedByStaffProfileId"] == "rp-rv-helen-staff"
    assert _post(client, f"{APPS}/{app_id}/decision", approve_body, key=dec_key).headers["Idempotent-Replay"] == "true"
    assert _post(client, f"{APPS}/{app_id}/decision", approve_body).status_code == 409

    with writes_db.begin() as conn:
        stored = conn.scalar(select(fx.APPLICATIONS.c.statement).where(fx.APPLICATIONS.c.id == app_id))
        assert isinstance(stored, str) and stored.startswith("v1:") and PRIVATE_STATEMENT not in stored
        responses = conn.scalars(text("SELECT response FROM idempotency_keys WHERE tenant_id = 'ten-rv'")).all()
        assert all(item is None for item in responses)
        audits = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE tenant_id = 'ten-rv' AND action LIKE 'm87.%'")
        ).all()
        assert {row.action for row in audits} >= {
            "m87.aidApplication.created",
            "m87.aidApplication.submitted",
            "m87.aidApplication.reviewed",
            "m87.aidApplication.decided",
        }
        assert all(PRIVATE_STATEMENT not in row.changes for row in audits)


def test_withdraw_reject_reapply_and_match_decision(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    today = _today(writes_db)
    with writes_db.begin() as conn:
        fx.add_programme(conn, "m87-rv-open", opens_on=today, closes_on=today, code="AID-OPEN")
    _sign_in(client, kc, GRACE)
    draft_id = _post(client, APPS, _payload(learner_id="m87-rv-mia")).json()["id"]
    withdrawn = _post(client, f"{APPS}/{draft_id}/withdraw")
    assert withdrawn.status_code == 200 and withdrawn.json()["status"] == "withdrawn"
    assert withdrawn.json()["submittedAt"] is not None
    assert _post(client, f"{APPS}/{draft_id}/withdraw").status_code == 409

    mia_body = _payload(learner_id="m87-rv-mia")
    second_id = _post(client, APPS, mia_body).json()["id"]
    assert _post(client, f"{APPS}/{second_id}/submit").status_code == 200

    _sign_in(client, kc, OLIVER)
    assert _post(client, APPS, mia_body).status_code == 409

    _sign_in(client, kc, HELEN)
    assert _post(client, f"{APPS}/{second_id}/review").status_code == 200
    no_note = _post(client, f"{APPS}/{second_id}/decision", {"decision": "rejected", "note": None})
    assert no_note.status_code == 422 and no_note.json()["error"]["details"][0]["path"] == "note"
    rejected = _post(client, f"{APPS}/{second_id}/decision", {"decision": "rejected", "note": PRIVATE_NOTE})
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert rejected.json()["decisionNote"] == PRIVATE_NOTE
    with writes_db.begin() as conn:  # sealed under tenant_data (D190)
        stored = conn.scalar(text("SELECT decision_note FROM aid_applications WHERE id = :id"), {"id": second_id})
    assert stored is not None and stored.startswith("v1:") and PRIVATE_NOTE not in stored

    _sign_in(client, kc, GRACE)
    assert _post(client, f"{APPS}/{second_id}/withdraw").status_code == 409
    assert _post(client, APPS, _payload(learner_id="m87-rv-mia")).status_code == 201

    _sign_in(client, kc, HELEN)
    m_key = f"m87-match-{uuid4()}"
    accepted = _post(client, f"{MATCHES}/m87-rv-match/decision", {"decision": "accepted"}, key=m_key)
    assert accepted.status_code == 200 and accepted.json()["decision"] == "accepted"
    assert accepted.json()["decidedByStaffProfileId"] == "rp-rv-helen-staff"
    replay_m = _post(client, f"{MATCHES}/m87-rv-match/decision", {"decision": "accepted"}, key=m_key)
    assert replay_m.headers["Idempotent-Replay"] == "true"
    assert _post(client, f"{MATCHES}/m87-rv-match/decision", {"decision": "rejected"}).status_code == 409
    assert client.get(f"{APPS}/m87-rv-application-1").json()["status"] == "submitted"
    with writes_db.begin() as conn:
        audits = conn.scalars(text("SELECT changes::text FROM audit_events WHERE tenant_id = 'ten-rv'")).all()
        assert all(PRIVATE_NOTE not in item for item in audits)


def test_scope_window_edges_validation_and_guards(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    today = _today(writes_db)
    with writes_db.begin() as conn:
        fx.add_programme(
            conn, "m87-rv-future", opens_on=today + timedelta(days=1), closes_on=today + timedelta(days=5), code="FUT"
        )
        fx.add_programme(
            conn, "m87-rv-past", opens_on=today - timedelta(days=5), closes_on=today - timedelta(days=1), code="PST"
        )
        fx.add_programme(conn, "m87-rv-off", opens_on=today, closes_on=today, active=False, code="AID-OFF")
        fx.add_programme(conn, "m87-rv-open", opens_on=today, closes_on=today, code="AID-OPEN")

    for path in (
        APPS,
        f"{APPS}/m87-rv-application-1/submit",
        f"{APPS}/m87-rv-application-1/withdraw",
        f"{APPS}/m87-rv-application-1/review",
        f"{APPS}/m87-rv-application-1/decision",
        f"{MATCHES}/m87-rv-match/decision",
    ):
        assert _post(client, path).status_code == 401

    _sign_in(client, kc, GRACE)
    assert _post(client, APPS, _payload(), include_key=False).status_code == 400
    assert _post(client, APPS, _payload(), key="   ").status_code == 400
    assert _post(client, APPS, {"extra": True}).status_code == 422
    for bad_learner in ("m87-rv-ella", "m87-nb-jordan"):
        res = _post(client, APPS, _payload(learner_id=bad_learner))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == "learnerId"
    for bad_app in ("m87-rv-application-3", "m87-nb-application-1", "missing"):
        assert _post(client, f"{APPS}/{bad_app}/submit").status_code == 404
        assert _post(client, f"{APPS}/{bad_app}/withdraw").status_code == 404
    for bad_prog in ("m87-rv-future", "m87-rv-past", "m87-rv-off", "m87-nb-programme"):
        res = _post(client, APPS, _payload(programme_id=bad_prog))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == "programmeId"
    for bad_year in ("cal-nb-2026", "missing"):
        res = _post(client, APPS, _payload(academic_year_id=bad_year))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == "academicYearId"
    assert _post(client, f"{APPS}/m87-rv-application-1/review").status_code == 403
    assert _post(client, f"{MATCHES}/m87-rv-match/decision", {"decision": "accepted"}).status_code == 403

    _sign_in(client, kc, HELEN)
    assert _post(client, f"{APPS}/m87-nb-application-1/review").status_code == 404
    assert _post(client, f"{MATCHES}/m87-nb-match/decision", {"decision": "accepted"}).status_code == 404
    with writes_db.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = 'rp-rv-helen-staff'"))
    try:
        assert _post(client, f"{APPS}/m87-rv-application-1/review").status_code == 403
        assert (
            _post(client, f"{APPS}/m87-rv-application-1/decision", {"decision": "approved", "note": None}).status_code
            == 403
        )
        assert _post(client, f"{MATCHES}/m87-rv-match/decision", {"decision": "accepted"}).status_code == 403
    finally:
        with writes_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = 'rp-rv-helen-staff'"))

    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-rv' AND module_id = 'M87'")
    with writes_db.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for path in (
            f"{APPS}/m87-rv-application-1/review",
            f"{APPS}/m87-rv-application-1/decision",
            f"{MATCHES}/m87-rv-match/decision",
        ):
            res = _post(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
        _sign_in(client, kc, GRACE)
        for path in (APPS, f"{APPS}/m87-rv-application-1/submit", f"{APPS}/m87-rv-application-1/withdraw"):
            res = _post(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with writes_db.begin() as conn:
            conn.execute(switch, {"enabled": True})
