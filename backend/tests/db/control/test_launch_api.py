"""P15 launch reports: a server speaks only for the customer Control has on record for it (NEX-817, D326)."""

from typing import Any

import httpx2
import pytest
from sqlalchemy import create_engine, text

from nexus.control.seed import load_fixtures
from nexus.devtools.agent_token import issue_token

API = "/control/api/v1"
IMPL, RELEASE = "stf-0023", "stf-0031"
FIX = load_fixtures()
KEYS = ("imports", "training", "firstRollCall", "firstBilling")


def tenant(tenant_id: str, signed: int = 1, **over: Any) -> dict[str, Any]:
    steps = [{"key": k, "signed": signed, "lastSignedOn": "2026-12-01" if signed else None} for k in KEYS]
    return {"tenantId": tenant_id, "institutions": 1, "live": 1, "steps": steps, **over}


async def report(api: httpx2.AsyncClient, token: str, *tenants: dict[str, Any], **over: Any) -> int:
    body = {"at": "2026-12-25T06:00:00Z", "tenants": list(tenants), **over}
    answer = await api.post(f"{API}/agent/launch", json=body, headers={"Authorization": f"Bearer {token}"})
    return answer.status_code


async def rows(api: httpx2.AsyncClient, **params: Any) -> dict[tuple[str, str], dict[str, Any]]:
    answer = await api.get(f"{API}/launch-reports", params={"pageSize": 200, **params}, headers={"X-Nexus-Staff": IMPL})
    assert answer.status_code == 200, answer.text
    return {(row["deploymentId"], row["tenantId"]): row for row in answer.json()["items"]}


@pytest.mark.anyio
async def test_reports_are_kept_for_the_right_customer_only(
    api: httpx2.AsyncClient, control_db: tuple[str, str]
) -> None:
    owner, _ = control_db
    seeded = {(row["deploymentId"], row["tenantId"]): row for row in FIX.launch_reports}
    assert (await rows(api)).items() >= seeded.items()
    denied = await api.get(f"{API}/launch-reports", headers={"X-Nexus-Staff": RELEASE})
    assert denied.status_code == 403

    # Its own customer for a self-hosted server, whatever tenant id it names.
    own = issue_token(owner, "dep-ct")
    assert await report(api, own, tenant("ten-campus")) == 204
    mine = await rows(api, accountId="acc-ct")
    assert set(mine) == {("dep-ct", "ten-campus")}
    assert mine["dep-ct", "ten-campus"]["steps"][0]["lastSignedOn"] == "2026-12-01"
    assert await report(api, own, tenant("ten-campus")) == 429

    # A shared cell: a customer of that region; another region's or an unknown tenant is dropped.
    engine = create_engine(owner)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE launch_reports SET reported_at = '2026-09-01T00:00:00Z'"))
        cell = issue_token(owner, "dep-in-1")
        assert await report(api, cell, tenant("ten-ls"), tenant("ten-rv"), tenant("ten-nobody")) == 204
        after = await rows(api)
        assert after["dep-in-1", "ten-ls"]["accountId"] == "acc-ls"
        assert ("dep-in-1", "ten-rv") not in after and ("dep-in-1", "ten-nobody") not in after

        # Anything else is refused: extra fields, impossible counts, a day without a signature, no token.
        with engine.begin() as conn:
            conn.execute(text("UPDATE launch_reports SET reported_at = '2026-09-01T00:00:00Z'"))
        bad = tenant("ten-ls")
        bad["steps"][0]["signed"] = 0
        for wrong in (tenant("ten-ls", name="Little Steps"), tenant("ten-ls", live=2), bad):
            assert await report(api, cell, wrong) == 422
        assert await report(api, "nope", tenant("ten-ls")) == 401
        assert await report(api, cell, tenant("ten-ls"), signedBy="someone") == 422
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM launch_reports WHERE account_id IN ('acc-ct', 'acc-ls')"))
        engine.dispose()
