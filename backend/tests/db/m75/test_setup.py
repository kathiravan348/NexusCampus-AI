"""Only installed tenant adapters may be probed. Never send or retry a bill or notification."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from tests.db.stage7 import API, TENANT, owner, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.db.stage7.test_m75 import hub as hub
from tests.db.stage7.test_m75_sync import demo as demo
from tests.fake_keycloak import FakeKeycloak

from nexus.modules.m75 import setup


def test_setup(client: TestClient, kc: FakeKeycloak, hub: Engine, demo: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    owner(client, kc)
    root = "integration-connections"
    path = root + "/" + send(client, "POST", root, {"kind": "oneroster", "name": "School"}, 201)["id"] + "/"
    params = {"provider": "demo-sis", "minutes": 15}
    send(client, "POST", path + "probe", params, 409)
    send(client, "POST", path + "enable", {"testId": "missing"}, 409)
    send(client, "POST", path + "probe", {**params, "secret": "forbidden"}, 422)
    assert client.get(API + root + "/m75-con-nb/setup").status_code == 404
    with without(hub, "m75.integrations.manage"):
        assert client.get(API + path + "setup").status_code == 403
    passed = True

    async def probe(tenant: str, sample: dict[str, str]) -> bool:
        assert tenant == TENANT and sample == {"reference": "sample", "result": "ok"}
        if not passed:
            raise ValueError("must not leak")
        return True

    monkeypatch.setitem(setup.INSTALLED, (TENANT, "demo-sis"), setup.Installation("oneroster", "school", probe))
    first = send(client, "POST", path + "probe", params, 200)
    assert first["testId"] and first["minutes"] == 15
    passed = False
    assert send(client, "POST", path + "probe", params, 200)["testId"] is None
    send(client, "POST", path + "enable", {"testId": first["testId"]}, 409)
    passed = True
    ready = send(client, "POST", path + "probe", params, 200)
    send(client, "POST", path + "enable", {"testId": ready["testId"]}, 200)
    send(client, "POST", path + "enable", {"testId": ready["testId"]}, 409)
    with hub.begin() as conn:
        conn.execute(
            text("""UPDATE integration_connections SET silence_minutes=1,connected_at=now()-interval '2 days'
            WHERE id='m75-con-rv'""")
        )
        conn.execute(
            text("""UPDATE integration_sync_jobs SET status='failed',started_at=now(),finished_at=now(),
            error_code='source_failed',created_at=now() WHERE connection_id='m75-con-rv' AND status='queued'""")
        )
        conn.execute(
            text("""UPDATE integration_sync_jobs SET status='cancelled',finished_at=started_at
            WHERE connection_id='m75-con-rv' AND status='running'""")
        )
    url = root + "/m75-con-rv/"
    send(client, "POST", url + "monitor", {"minutes": 0}, 422)
    assert send(client, "POST", url + "monitor", {"minutes": 2}, 200)["minutes"] == 2
    status = client.get(API + url + "setup").json()
    assert status["silent"] and status["lastSuccess"]
    retry = status["retry"]
    body = {"jobId": retry["jobId"], "fields": retry["fields"]}
    send(client, "POST", url + "retry", {**body, "fields": ["changed"]}, 409)
    send(client, "POST", url + "retry", body, 200)
    send(client, "POST", url + "retry", body, 409)
