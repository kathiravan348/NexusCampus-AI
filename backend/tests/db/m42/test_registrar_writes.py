from datetime import UTC, datetime
from typing import Protocol

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, UniqueConstraint, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.modules.m42 import service
from nexus.modules.m42.models import ProgramRequirement
from tests.db.m42.test_higher_ed_reads import API, REASON, TABLES, WARNING, Data, grant, sign_in
from tests.db.m42.test_higher_ed_reads import data as data
from tests.fake_keycloak import FakeKeycloak

PRIVATE_INPUT = "Private detail from invalid input"
NOW = datetime(2026, 5, 1, 19, tzinfo=UTC)


def _headers(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {"X-CSRF-Token": client.cookies.get("nexus_csrf") or ""}
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def _decision(tenant: str, row: str = "reg") -> str:
    return f"{API}/elective-registrations/{tenant}-{row}/decision"


def _review(tenant: str, row: str = "advice") -> str:
    return f"{API}/path-advice/{tenant}-{row}/review"


class ErrorResponse(Protocol):
    status_code: int

    @property
    def text(self) -> str: ...

    def json(self) -> dict[str, dict[str, object]]: ...


def _error(response: ErrorResponse, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code, response.text


def test_write_guard_order(client: TestClient, kc: FakeKeycloak, data: Data, monkeypatch: pytest.MonkeyPatch) -> None:
    paths = (_decision(data.other), _review(data.other))
    for path in paths:
        _error(client.post(path), 401, "unauthorized")
    sign_in(client, kc, data.tenant)
    data.sql("UPDATE entitlements SET enabled = false WHERE tenant_id = :t")
    for path in paths:
        _error(client.post(path, headers=_headers(client)), 403, "module_disabled")

    data.sql("UPDATE entitlements SET enabled = true WHERE tenant_id = :t")
    grant(data, service.DECIDE)
    for path in paths:
        _error(client.post(path, headers=_headers(client)), 403, "forbidden")
    grant(data, service.REGISTRATION_READ, service.AUDIT_READ)
    for path in paths:
        _error(client.post(path, headers=_headers(client)), 403, "forbidden")

    grant(data, service.REGISTRATION_READ, service.AUDIT_READ, service.DECIDE)
    data.sql(
        "UPDATE role_profiles SET effective_from = '2026-05-02', effective_to = '2026-05-02' WHERE id = :staff",
        staff=f"{data.tenant}-staff",
    )
    for instant in (NOW.replace(hour=18), NOW.replace(day=2)):
        monkeypatch.setattr(service, "_now", lambda instant=instant: instant)
        for path in paths:
            _error(client.post(path, headers=_headers(client)), 403, "forbidden")
    monkeypatch.setattr(service, "_now", lambda: NOW)
    for path in paths:
        _error(client.post(path, headers=_headers(client)), 404, "not_found")
    for path in (_decision(data.tenant, "missing"), _review(data.tenant, "missing")):
        _error(client.post(path, headers=_headers(client)), 404, "not_found")
    for path in (_decision(data.tenant), _review(data.tenant)):
        for key in (None, " "):
            result = client.post(path, headers=_headers(client, key), content=PRIVATE_INPUT)
            _error(result, 400, "invalid_request")
            assert result.json()["error"]["details"][0]["path"] == "Idempotency-Key"


def test_registration_decisions_replay_conflicts_and_field_errors(
    client: TestClient, kc: FakeKeycloak, data: Data, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sign_in(client, kc, data.tenant)
    grant(data, service.REGISTRATION_READ, service.DECIDE)
    monkeypatch.setattr(service, "_now", lambda: NOW)
    path = _decision(data.tenant)
    wait = client.post(path, headers=_headers(client, " wait-1 "), json={"status": "waitlisted"})
    assert wait.status_code == 200, wait.text
    assert wait.json()["status"] == "waitlisted"
    assert wait.json()["decidedByStaffProfileId"] is None and wait.json()["decidedAt"] is None
    assert client.post(path, headers=_headers(client, "wait-1"), content=PRIVATE_INPUT).json() == wait.json()
    _error(client.post(path, headers=_headers(client, "wait-2"), json={"status": "waitlisted"}), 409, "conflict")

    confirmed = client.post(path, headers=_headers(client, "final"), json={"status": "confirmed"})
    assert confirmed.status_code == 200, confirmed.text
    row = confirmed.json()
    assert row["status"] == "confirmed"
    assert row["decidedByStaffProfileId"] == f"{data.tenant}-staff" and row["decidedAt"] == "2026-05-01T19:00:00Z"
    assert client.post(path, headers=_headers(client, "wait-1"), content=PRIVATE_INPUT).json() == row
    assert client.post(path, headers=_headers(client, "final"), json={"status": "rejected"}).json() == row

    for body, field in (
        ({"status": PRIVATE_INPUT}, "status"),
        ({"status": "confirmed", PRIVATE_INPUT: PRIVATE_INPUT}, "body"),
    ):
        invalid = client.post(path, headers=_headers(client, "new"), json=body)
        _error(invalid, 422, "invalid_request")
        assert invalid.json()["error"]["details"] == [{"path": field, "message": "Invalid higher education field"}]
        assert PRIVATE_INPUT not in invalid.text
    _error(client.post(path, headers=_headers(client, "new"), json={"status": "rejected"}), 409, "conflict")

    draft = _decision(data.tenant, "draft_reg")
    _error(client.post(draft, headers=_headers(client, "final"), json={"status": "rejected"}), 409, "conflict")
    data.sql("UPDATE registration_windows SET status = 'open' WHERE id = :id", id=f"{data.tenant}-draft")
    rejected = client.post(draft, headers=_headers(client, "final"), json={"status": "rejected"})
    assert rejected.status_code == 200 and rejected.json()["status"] == "rejected"
    assert rejected.json()["decidedByStaffProfileId"] == f"{data.tenant}-staff"
    assert _audits(data, "m42.registration.decided") == [
        (f"{data.tenant}-user", f"{data.tenant}-reg", []),
        (f"{data.tenant}-user", f"{data.tenant}-reg", []),
        (f"{data.tenant}-user", f"{data.tenant}-draft_reg", []),
    ]
    assert PRIVATE_INPUT not in caplog.text


def _audits(data: Data, action: str) -> list[tuple[str, str, object]]:
    with data.owner.connect() as db:
        rows = db.execute(
            text(
                "SELECT actor_id, target_id, changes FROM audit_events "
                "WHERE tenant_id = :t AND action = :action ORDER BY seq"
            ),
            {"t": data.tenant, "action": action},
        )
        return [(row.actor_id, row.target_id, row.changes) for row in rows]


def test_advice_review_is_one_audited_human_action(
    client: TestClient, kc: FakeKeycloak, data: Data, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    sign_in(client, kc, data.tenant)
    grant(data, service.AUDIT_READ, service.DECIDE, service.REGISTRATION_READ)
    monkeypatch.setattr(service, "_now", lambda: NOW)
    before = client.get(f"{API}/elective-registrations").json()
    path = _review(data.tenant)
    response = client.post(path, headers=_headers(client, "review"))
    assert response.status_code == 200, response.text
    row = response.json()
    assert row["status"] == "reviewed" and row["aiGenerated"] is True
    assert row["reviewedByStaffProfileId"] == f"{data.tenant}-staff" and row["reviewedAt"] == "2026-05-01T19:00:00Z"
    replay = client.post(path, headers=_headers(client, "review"), content=PRIVATE_INPUT)
    assert replay.status_code == 200 and replay.json() == row
    _error(client.post(path, headers=_headers(client, "new")), 409, "conflict")
    _error(client.post(_review(data.tenant, "reviewed"), headers=_headers(client, "review")), 409, "conflict")
    assert client.get(f"{API}/elective-registrations").json() == before
    assert _audits(data, "m42.advice.reviewed") == [(f"{data.tenant}-user", f"{data.tenant}-advice", [])]
    assert not any(value in caplog.text for value in (PRIVATE_INPUT, REASON, WARNING))


def test_database_policy_constraints_and_model_parity(data: Data) -> None:
    policy_query = text("""
        SELECT tablename FROM pg_policies p JOIN pg_class c ON c.relname = p.tablename
        WHERE policyname = 'tenant_isolation' AND relrowsecurity AND relforcerowsecurity
            AND qual IS NOT NULL AND with_check IS NOT NULL
    """)
    with data.app.begin() as db:
        assert db.execute(text("SELECT count(*) FROM program_requirements")).scalar_one() == 0
        db.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": data.tenant})
        assert db.execute(text("SELECT tenant_id FROM program_requirements")).scalars().all() == [data.tenant]
        assert set(TABLES) <= set(db.execute(policy_query).scalars())
        assert (
            db.execute(
                text("UPDATE path_advice SET status = 'draft' WHERE tenant_id = :other"),
                {"other": data.other},
            ).rowcount
            == 0
        )
        with pytest.raises(ProgrammingError, match="permission denied"):
            db.execute(text("UPDATE path_advice SET warnings = '{}'"))
    for statement, message in (
        ("UPDATE program_requirements SET max_credits = 1 WHERE tenant_id = :t", "credit_range_valid"),
        ("UPDATE registration_windows SET closes_at = opens_at WHERE tenant_id = :t", "closes_valid"),
        ("UPDATE elective_registrations SET status = 'confirmed' WHERE tenant_id = :t", "decision_valid"),
        ("UPDATE degree_audits SET gpa = gpa_scale + 1 WHERE tenant_id = :t", "gpa_valid"),
        ("UPDATE degree_audit_requirements SET satisfied = false WHERE tenant_id = :t", "satisfied_valid"),
        ("UPDATE degree_audits SET eligible_to_graduate = false WHERE tenant_id = :t", "Invalid M42 child records"),
        ("DELETE FROM elective_registration_choices WHERE tenant_id = :t", "Invalid M42 child records"),
        ("UPDATE theses SET updated_at = created_at - interval '1 day' WHERE tenant_id = :t", "updated_valid"),
        ("UPDATE path_advice SET status = 'draft' WHERE tenant_id = :t AND status = 'reviewed'", "review_valid"),
    ):
        with pytest.raises(IntegrityError, match=message):
            data.sql(statement)
    with pytest.raises(IntegrityError, match="foreign key constraint"):
        data.sql(
            "UPDATE program_requirement_subjects SET subject_id = :subject WHERE tenant_id = :t",
            subject=f"{data.other}-subject",
        )
    inspector = inspect(data.owner)
    dialect = data.owner.dialect
    for name in TABLES:
        table = ProgramRequirement.metadata.tables[name]
        reflected = inspector.get_columns(name)
        assert set(table.columns.keys()) == {column["name"] for column in reflected}
        for column in reflected:
            expected = table.columns[column["name"]]
            assert column["nullable"] == expected.nullable
            assert column["type"].compile(dialect=dialect) == expected.type.compile(dialect=dialect)
        assert inspector.get_pk_constraint(name)["constrained_columns"] == [column.name for column in table.primary_key]
        assert {check["name"] for check in inspector.get_check_constraints(name)} == {
            constraint.name for constraint in table.constraints if isinstance(constraint, CheckConstraint)
        }
        assert {tuple(unique["column_names"]) for unique in inspector.get_unique_constraints(name)} == {
            tuple(constraint.columns.keys())
            for constraint in table.constraints
            if isinstance(constraint, UniqueConstraint)
        }
        assert {
            (tuple(fk["constrained_columns"]), fk["referred_table"], tuple(fk["referred_columns"]))
            for fk in inspector.get_foreign_keys(name)
        } == {
            (tuple(fk.column_keys), fk.referred_table.name, tuple(element.column.name for element in fk.elements))
            for fk in table.foreign_key_constraints
        }
