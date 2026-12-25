"""Launch sign-offs and the report to Control (NEX-817, D326)."""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine, text

from nexus.agent.launch import measure_launch, send_launch
from nexus.control.launch import LaunchBody
from nexus.settings import Settings
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m24 import test_communication as m24
from tests.fake_keycloak import FakeKeycloak

m13_vault, comms, csrf = m24.m13_vault, m24.comms, m24.csrf
PATH = "/api/v1/institutions/ins-ls/launch"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
AGENT = "agt-launch-test"


@pytest.fixture
def empty(comms: Engine) -> Iterator[Engine]:
    try:
        yield comms
    finally:
        with comms.begin() as conn:
            conn.execute(text("DELETE FROM launch_signoffs"))
            conn.execute(text("DELETE FROM fee_invoices WHERE id = 'nex817-inv'"))


def put(client: TestClient, step: str, signed: Any) -> Any:
    return client.put(f"{PATH}/{step}", json={"signed": signed}, headers=csrf(client))


def step(answer: Any, key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(row for row in answer.json()["steps"] if row["key"] == key)
    return found


def test_sign_take_back_and_refusals(client: TestClient, kc: FakeKeycloak, empty: Engine) -> None:
    sign_in(client, kc)
    state = client.get(PATH)
    assert [row["key"] for row in state.json()["steps"]] == ["imports", "training", "firstRollCall", "firstBilling"]
    assert all(row["signedOn"] is None for row in state.json()["steps"])
    assert step(state, "training")["count"] is None

    signed = put(client, "training", True)
    assert signed.status_code == 200 and step(signed, "training")["signedOn"]
    assert put(client, "training", True).status_code == 200
    assert step(put(client, "training", False), "training")["signedOn"] is None
    with empty.connect() as conn:
        audits = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE action LIKE 'm01.launch.%' ORDER BY seq")
        ).all()
    assert [row[0] for row in audits] == ["m01.launch.signed", "m01.launch.takenBack"]
    assert all("training" in row[1] for row in audits)

    # Billing needs one invoice that is not void.
    billed = step(state, "firstBilling")["count"]
    if billed == 0:
        assert put(client, "firstBilling", True).json()["error"]["details"][0]["path"] == "count"
        with empty.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on,"
                    " lines, total, paid, status) VALUES ('nex817-inv', 'ten-ls', 'm24-a', 'nex817', 'INR',"
                    " '2026-05-01', '2026-06-01', CAST(:lines AS jsonb), 1000, 0, 'issued')"
                ),
                {
                    "lines": json.dumps(
                        [
                            {
                                "feeHeadId": "fee-tuition",
                                "description": "Tuition",
                                "amount": 1000,
                                "discount": 0,
                                "tax": 0,
                            }
                        ]
                    )
                },
            )
    assert put(client, "firstBilling", True).status_code == 200

    assert put(client, "party", True).status_code in (400, 422)
    assert client.get("/api/v1/institutions/ins-rv/launch").status_code == 404
    sign_in(client, kc, **TEACHER)
    assert client.get(PATH).status_code == 403 and put(client, "training", True).status_code == 403


def test_report_holds_counts_and_days_only(empty: Engine, test_db: DbUrls, tmp_path: Path) -> None:
    app = create_engine(test_db.app_url)
    settings = Settings(
        install_mode="self_hosted",
        install_dir=tmp_path,
        air_gapped=False,
        telemetry_enabled=True,
        control_url="https://control.example",
        control_agent_token=SecretStr(AGENT),
    )
    seen: list[httpx2.Request] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return httpx2.Response(204, request=request)

    transport = httpx2.MockTransport(answer)
    try:
        with app.connect() as conn:
            before = {row["tenantId"] for row in measure_launch(conn)["tenants"]}
        assert "ten-ls" not in before  # live and nothing signed: not launching
        with empty.begin() as conn:
            conn.execute(text("INSERT INTO launch_signoffs VALUES ('ins-ls', 'imports', 'ten-ls', '2026-09-01')"))
        with app.connect() as conn:
            assert send_launch(conn, settings, transport=transport).message == "sent"
            offline = settings.model_copy(update={"air_gapped": True})
            assert "air-gapped" in send_launch(conn, offline, transport=transport).message
            silent = settings.model_copy(update={"telemetry_enabled": False})
            assert "telemetry" in send_launch(conn, silent, transport=transport).message
    finally:
        app.dispose()
    assert len(seen) == 1 and seen[0].headers["authorization"] == f"Bearer {AGENT}"
    LaunchBody.model_validate_json(seen[0].content)  # what Control accepts, extra fields refused
    body = json.loads(seen[0].content)
    assert set(body) == {"at", "tenants"}
    mine = next(row for row in body["tenants"] if row["tenantId"] == "ten-ls")
    assert set(mine) == {"tenantId", "institutions", "live", "steps"}
    assert mine["steps"][0] == {
        "key": "imports",
        "signed": 1,
        "lastSignedOn": "2026-09-01",
    }
    assert "Little Steps" not in seen[0].content.decode()
