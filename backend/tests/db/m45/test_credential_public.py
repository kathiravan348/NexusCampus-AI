"""The public lookup exposes only its projection and counts attempts before resolving codes."""

import logging
from datetime import timedelta
from typing import cast
from unittest.mock import Mock

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from redis.asyncio import Redis
from sqlalchemy import CheckConstraint, Engine, Table, UniqueConstraint, create_engine, insert, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.modules.m12.ratelimit import GET_LIMITS, TEN_MINUTES, Limited, ValkeyLimiter, Window
from nexus.modules.m45 import public, service
from nexus.modules.m45.models import (
    CredentialHidden,
    CredentialTemplate,
    CredentialVerification,
    IssuedCredential,
    IssuedCredentialEvidence,
)
from tests.db.m45.test_credential_reads import EXPIRY, ISSUED, SIGNATURE, _credential
from tests.db.m45.test_credential_reads import owner as owner
from tests.db.m45.test_credential_reads import records as records

PATH = "/api/v1/credential-verifications"
CODE = "TESTCODE001"


class LimiterProbe:
    def __init__(self, retry_after: int | None = None) -> None:
        self.retry_after = retry_after
        self.attempts: list[tuple[tuple[Window, ...], str, str]] = []

    async def hit(self, windows: tuple[Window, ...], ip: str, form_id: str) -> None:
        self.attempts.append((windows, ip, form_id))
        if self.retry_after is not None:
            raise Limited(self.retry_after)


def test_public_results(
    client: TestClient,
    records: dict[str, str],
    owner: Engine,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    probe = LimiterProbe()
    logged_paths: list[bytes] = []

    def capture_path(request: Request) -> LimiterProbe:
        logged_paths.append(request.scope["raw_path"])
        return probe

    monkeypatch.setattr(public, "_limiter", capture_path)
    monkeypatch.setattr(service, "_now", lambda: EXPIRY - timedelta(microseconds=1))
    caplog.set_level(logging.INFO, logger="nexus")
    answer = client.get(f"{PATH}/{CODE}")
    assert answer.status_code == 200
    assert answer.json() == {
        "verificationCode": CODE,
        "result": "valid",
        "kind": "badge",
        "credentialName": "Test badge",
        "institutionName": "Fictional Academy",
        "issuedOn": "2026-12-03",
        "expiresOn": "2026-12-04",
    }
    assert records["learner_person"] not in answer.text
    assert SIGNATURE not in answer.text

    missing = client.get(f"{PATH}/UNKNOWN001")
    assert missing.status_code == 200
    assert missing.json() == {
        "verificationCode": "UNKNOWN",
        "result": "not_found",
        "kind": None,
        "credentialName": None,
        "institutionName": None,
        "issuedOn": None,
        "expiresOn": None,
    }
    for segment in ("bad", "X" * 65, "bad%2Fcode", "%00"):
        malformed = client.get(f"{PATH}/{segment}")
        assert malformed.status_code == 200
        assert malformed.json() == missing.json()

    monkeypatch.setattr(service, "_now", lambda: EXPIRY)
    assert client.get(f"{PATH}/{CODE}").json()["result"] == "expired"
    with owner.begin() as connection:
        connection.execute(
            text("UPDATE credential_verifications SET result = 'revoked' WHERE verification_code = :code"),
            {"code": CODE},
        )
    assert client.get(f"{PATH}/{CODE}").json()["result"] == "revoked"
    assert len(probe.attempts) == 8
    assert all(windows == GET_LIMITS and token == "" for windows, _, token in probe.attempts)
    assert logged_paths == [b"/api/v1/credential-verifications/{code}"] * 8
    assert CODE not in caplog.text
    assert SIGNATURE not in caplog.text


def test_public_limit_precedes_lookup(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_lookup(code: str) -> None:
        pytest.fail("A rate-limited request reached the lookup")

    monkeypatch.setattr(public, "_lookup", no_lookup)
    monkeypatch.setattr(
        cast(FastAPI, client.app).state, "credential_verification_limiter", LimiterProbe(15), raising=False
    )
    for code in (CODE, "UNKNOWN001", "bad"):
        response = client.get(f"{PATH}/{code}")
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "rate_limited"
        assert response.headers["Retry-After"] == "15"


def test_public_valkey_failure(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def no_lookup(code: str) -> None:
        pytest.fail("The lookup ran while the limiter was down")

    monkeypatch.setattr(public, "_lookup", no_lookup)
    redis = Mock(spec=Redis)
    redis.pipeline.side_effect = ConnectionError("limiter unavailable")
    monkeypatch.setattr(
        cast(FastAPI, client.app).state,
        "credential_verification_limiter",
        ValkeyLimiter(redis, namespace="m45:pub"),
        raising=False,
    )
    response = client.get(f"{PATH}/{CODE}")
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "rate_limited"
    assert response.headers["Retry-After"] == str(TEN_MINUTES)
    assert CODE not in caplog.text


def test_m45_migration_parity(owner: Engine, request: pytest.FixtureRequest, records: dict[str, str]) -> None:
    inspector = inspect(owner)
    models = (CredentialTemplate, IssuedCredential, IssuedCredentialEvidence, CredentialHidden, CredentialVerification)
    tables = [cast(Table, model.__table__) for model in models]
    for table in tables:
        actual_columns = {
            column["name"]: (column["type"].compile(dialect=owner.dialect), column["nullable"])
            for column in inspector.get_columns(table.name)
        }
        assert actual_columns == {
            column.name: (column.type.compile(dialect=owner.dialect), column.nullable) for column in table.columns
        }
        assert inspector.get_pk_constraint(table.name)["constrained_columns"] == [col.name for col in table.primary_key]
        assert {tuple(fk["constrained_columns"]) for fk in inspector.get_foreign_keys(table.name)} == {
            tuple(constraint.column_keys) for constraint in table.foreign_key_constraints
        }
        assert {constraint["name"] for constraint in inspector.get_check_constraints(table.name)} == {
            constraint.name for constraint in table.constraints if isinstance(constraint, CheckConstraint)
        }
        assert {constraint["name"] for constraint in inspector.get_unique_constraints(table.name)} == {
            constraint.name for constraint in table.constraints if isinstance(constraint, UniqueConstraint)
        }

    with owner.connect() as db:
        for table in tables:
            rls_forced = db.execute(
                text("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:name)"),
                {"name": table.name},
            ).scalar_one()
            assert rls_forced is True
            policies = db.execute(
                text("SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = :name"),
                {"name": table.name},
            )
            assert set(policies.scalars()) == {"tenant_isolation"}

    app = create_engine(request.getfixturevalue("test_db").app_url)
    try:
        with app.begin() as db:
            for tenant, expected in (("another-tenant", 0), (records["tenant"], 2)):
                db.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                assert db.execute(text("SELECT count(*) FROM credential_verifications")).scalar_one() == expected
                assert db.execute(text("SELECT count(*) FROM issued_credentials")).scalar_one() == expected
    finally:
        app.dispose()


@pytest.mark.parametrize(
    "invalid",
    [{"status": "revoked"}, {"expires_at": ISSUED}, {"status_list_index": None}, {"verification_code": "bad"}],
)
def test_m45_database_constraints(owner: Engine, records: dict[str, str], invalid: dict[str, object]) -> None:
    row = _credential(records, "3", "TESTCODE003") | invalid
    with pytest.raises(IntegrityError), owner.begin() as db:
        db.execute(insert(IssuedCredential).values(**row))
