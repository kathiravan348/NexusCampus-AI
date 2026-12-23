"""P14 public trust centre on the control database (NEX-689; D240, D269)."""

import json
from typing import Any

import httpx2
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.control.seed import load_fixtures
from nexus.devtools.trust_report import add_report

API = "/control/api/v1"
ADMIN, SALES = "stf-0001", "stf-0011"
FIX = load_fixtures()
PDF = b"%PDF-1.7 demo"
CERT = {
    "standard": "other",
    "name": "Accessibility statement",
    "issuer": "Demo body",
    "status": "certified",
    "validFrom": "2026-01-01",
    "validUntil": "2099-01-01",
    "reportAccess": "none",
}


async def call(
    api: httpx2.AsyncClient, method: str, path: str, status: int, body: object = None, staff: str | None = ADMIN
) -> Any:
    headers = {} if staff is None else {"X-Nexus-Staff": staff}
    answer = await api.request(method, API + path, json=body, headers=headers)
    assert answer.status_code == status, answer.text
    return answer.json()


@pytest.mark.anyio
async def test_reads_match_the_fixtures_and_need_the_right(api: httpx2.AsyncClient) -> None:
    status = await call(api, "GET", "/public-trust/status", 200)
    assert status["components"] == FIX.public_status["components"]
    assert status["overall"] == FIX.public_status["overall"]
    incidents = await call(api, "GET", "/public-trust/incidents?pageSize=200", 200)
    assert incidents["items"] == sorted(FIX.public_incidents, key=lambda row: row["startedAt"], reverse=True)
    certificates = await call(api, "GET", "/public-trust/certificates?pageSize=200", 200)
    assert certificates["items"] == FIX.public_certificates
    for path in ("status", "incidents", "certificates"):
        await call(api, "GET", f"/public-trust/{path}", 403, staff=SALES)
    await call(api, "PATCH", "/public-trust/components/web_app", 403, {"status": "degraded"}, SALES)
    await call(api, "POST", "/public-trust/certificates", 403, CERT, SALES)


@pytest.mark.anyio
async def test_the_public_answer_needs_no_sign_in_and_names_no_customer(api: httpx2.AsyncClient) -> None:
    trust = await call(api, "GET", "/public/trust", 200, staff=None)
    assert set(trust) == {"status", "incidents", "certifications", "subProcessors"}
    assert trust["subProcessors"] == FIX.public_sub_processors
    words = json.dumps(trust)
    for account in FIX.accounts:
        assert account["id"] not in words
        assert account["name"] not in words


@pytest.mark.anyio
async def test_the_overall_state_follows_the_worst_part(api: httpx2.AsyncClient) -> None:
    code = FIX.public_status["components"][0]["code"]
    before = FIX.public_status["components"][0]["status"]
    down = await call(api, "PATCH", f"/public-trust/components/{code}", 200, {"status": "major_outage"})
    assert down["overall"] == "major_outage"
    await call(api, "PATCH", f"/public-trust/components/{code}", 400, {"status": "fine"})
    await call(api, "PATCH", "/public-trust/components/unknown_part", 404, {"status": "degraded"})
    back = await call(api, "PATCH", f"/public-trust/components/{code}", 200, {"status": before})
    assert back["overall"] == FIX.public_status["overall"]


@pytest.mark.anyio
async def test_published_updates_stay_and_a_resolved_incident_is_closed(
    api: httpx2.AsyncClient, control_db: tuple[str, str]
) -> None:
    code = FIX.public_status["components"][0]["code"]
    body = {"title": "Slow pages", "impact": "minor", "componentCodes": [code], "message": "We are looking."}
    wrong = await call(api, "POST", "/public-trust/incidents", 400, body | {"componentCodes": ["unknown_part"]})
    assert wrong["error"]["details"][0]["path"] == "componentCodes"
    row = await call(api, "POST", "/public-trust/incidents", 201, body)
    assert row["status"] == "investigating"
    assert row["resolvedAt"] is None
    path = f"/public-trust/incidents/{row['id']}/updates"
    done = await call(api, "POST", path, 201, {"status": "resolved", "message": "Fixed."})
    assert done["resolvedAt"] is not None
    assert [item["message"] for item in done["updates"]] == ["We are looking.", "Fixed."]
    await call(api, "POST", path, 409, {"status": "monitoring", "message": "Again."})
    await call(api, "POST", "/public-trust/incidents/none/updates", 404, {"status": "resolved", "message": "x"})

    open_id = next(item["id"] for item in FIX.public_incidents if item["status"] != "resolved")
    engine = create_engine(control_db[1])
    try:
        for target in (open_id, row["id"]):
            with pytest.raises(DBAPIError, match="never changed"), engine.begin() as conn:
                conn.execute(
                    text(
                        "UPDATE public_incidents SET updates = jsonb_set(updates, '{0,message}', '\"x\"') WHERE id = :i"
                    ),
                    {"i": target},
                )
    finally:
        engine.dispose()


@pytest.mark.anyio
async def test_only_a_public_report_of_a_valid_certificate_is_handed_out(
    api: httpx2.AsyncClient, control_db: tuple[str, str]
) -> None:
    owner_url, _ = control_db
    await call(api, "POST", "/public-trust/certificates", 400, CERT | {"reportAccess": "public"})
    await call(api, "POST", "/public-trust/certificates", 400, CERT | {"validUntil": "2025-01-01"})
    await call(api, "POST", "/public-trust/certificates", 400, CERT | {"status": "planned"})
    cert = await call(api, "POST", "/public-trust/certificates", 201, CERT)
    assert cert["reportFileId"] is None
    path = f"/public-trust/certificates/{cert['id']}"

    with pytest.raises(ValueError, match="PDF"):
        add_report(owner_url, cert["id"], b"text", "public")
    with pytest.raises(ValueError, match="no certificate"):
        add_report(owner_url, "none", PDF, "public")
    file_id = add_report(owner_url, cert["id"], PDF, "nda")
    await call(api, "GET", f"/public/trust/reports/{file_id}", 404, staff=None)

    await call(api, "PATCH", path, 200, CERT | {"reportAccess": "public"})
    answer = await api.get(f"{API}/public/trust/reports/{file_id}")
    assert answer.status_code == 200
    assert answer.content == PDF
    assert answer.headers["content-type"] == "application/pdf"

    await call(api, "PATCH", path, 200, CERT | {"reportAccess": "public", "validUntil": "2026-01-02"})
    await call(api, "GET", f"/public/trust/reports/{file_id}", 404, staff=None)
    cleared = await call(api, "PATCH", path, 200, CERT)
    assert cleared["reportFileId"] is None
    await call(api, "PATCH", path, 400, CERT | {"reportAccess": "public"})
    engine = create_engine(owner_url)
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM public_report_files")) == 0
    engine.dispose()
