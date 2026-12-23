"""M73 group console: reads, changes, table rules (NEX-686)."""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from tests.db.conftest import DbUrls
from tests.db.stage7 import (
    GROUP,
    OTHER,
    SCHOOL,
    TENANT,
    audited,
    insert,
    owner,
    person,
    read,
    send,
    staff_of,
)
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

NOW = datetime(2026, 9, 1, 9, tzinfo=UTC)


def _rows(conn: Connection) -> None:
    staff = staff_of(conn)
    group = {"tenant_id": TENANT, "group_id": GROUP}
    for name, status in (("draft", "draft"), ("open", "published")):
        insert(
            conn,
            "group_catalogue_items",
            id=f"item-{name}",
            **group,
            kind="policies",
            source_ref_id="policy",
            name=name,
            version=3,
            status=status,
            published_at=None if status == "draft" else NOW,
            created_at=NOW,
            updated_at=NOW,
        )
    for key, value, lock in (("fees.reminder_days", "7", "default"), ("attendance.late_after_minutes", "10", "locked")):
        conn.execute(
            text("INSERT INTO group_settings VALUES (:g, :k, cast(:v AS jsonb), :l, :s, :n, :i, :t)"),
            {"g": GROUP, "k": key, "v": value, "l": lock, "s": staff, "n": NOW, "i": f"set-{lock}", "t": TENANT},
        )
    terms = {"currency": "GBP", "starts_on": date(2026, 9, 1), "ends_on": None, "status": "active"}
    insert(
        conn,
        "franchise_agreements",
        id="share",
        **group,
        institution_id=SCHOOL,
        basis="percent_of_fees",
        rate_bps=350,
        **terms,
    )
    statement = {
        "tenant_id": TENANT,
        "agreement_id": "share",
        "institution_id": SCHOOL,
        "base_minor": 1001,
        "royalty_minor": 35,
        "currency": "GBP",
        "created_at": NOW,
    }
    for name, month in (("sent", 9), ("open", 10)):
        insert(
            conn,
            "royalty_statements",
            id=f"royalty-{name}",
            **statement,
            period_from=date(2026, month, 1),
            period_to=date(2026, month, 30),
            status="issued" if name == "sent" else "draft",
            issued_at=NOW if name == "sent" else None,
        )
    insert(
        conn,
        "comparison_suggestions",
        id="compare",
        **group,
        kpi_codes=["enrolment"],
        institution_ids=[SCHOOL, "ins-second"],
        period_from=date(2026, 9, 1),
        period_to=date(2026, 9, 30),
        summary="Enrolment grew",
        reasons=["More places"],
        decision="pending",
        created_at=NOW,
    )


def test_catalogue(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    with stage7_db.begin() as conn:
        _rows(conn)
    owner(client, kc)
    assert len(read(client, "group-catalogue-items")) == 2
    assert [row["id"] for row in read(client, "group-catalogue-items?status=published&kind=policies")] == ["item-open"]
    assert read(client, "group-catalogue-items?kind=nope", 400) == "invalid_request"
    body = {"itemId": "item-draft", "institutionId": SCHOOL, "mode": "copy"}
    send(client, "POST", "catalogue-adoptions", body, 409)
    send(client, "POST", "group-catalogue-items/item-draft/status", {"status": "retired"}, 409)
    send(client, "POST", "group-catalogue-items/item-draft/status", {"status": "draft"}, 422)
    item = send(client, "POST", "group-catalogue-items/item-draft/status", {"status": "published"}, 200)
    assert item["publishedAt"] == item["updatedAt"]
    adoption = send(client, "POST", "catalogue-adoptions", body, 201)
    assert adoption["adoptedVersion"] == 3
    send(client, "POST", "catalogue-adoptions", body, 409)
    send(client, "POST", "catalogue-adoptions", {**body, "institutionId": "ins-nb"}, 404)
    assert [row["id"] for row in read(client, "catalogue-adoptions?itemId=item-draft")] == [adoption["id"]]
    read(client, "catalogue-adoptions?itemId=unknown", 404)
    with stage7_db.connect() as conn:
        assert audited(conn, "item-draft") == ["status", "publishedAt", "updatedAt"]


def test_settings(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    with stage7_db.begin() as conn:
        _rows(conn)
    owner(client, kc)
    for value in (61, -1, True, "7", 1.5, None):
        send(client, "PATCH", "group-settings/set-default", {"value": value, "lock": "default"}, 422)
    changed = send(client, "PATCH", "group-settings/set-default", {"value": 14, "lock": "default"}, 200)
    assert (changed["value"], changed["key"]) == (14, "fees.reminder_days")
    own = {"institutionId": SCHOOL, "value": 5}
    send(client, "POST", "group-settings/set-locked/overrides", own, 409)
    first = send(client, "POST", "group-settings/set-default/overrides", own, 201)
    again = send(client, "POST", "group-settings/set-default/overrides", {**own, "value": 6}, 200)
    assert (again["id"], again["value"]) == (first["id"], 6)
    send(client, "PATCH", "group-settings/set-default", {"value": 14, "lock": "locked"}, 409)
    assert len(read(client, f"setting-overrides?institutionId={SCHOOL}")) == 1
    removed = client.delete(f"/api/v1/setting-overrides/{first['id']}")
    assert removed.status_code == 422  # no Idempotency-Key
    assert send(client, "DELETE", f"setting-overrides/{first['id']}", None, 200)["value"] == 6
    send(client, "DELETE", f"setting-overrides/{first['id']}", None, 404)
    send(client, "PATCH", "group-settings/set-default", {"value": 14, "lock": "locked"}, 200)


def test_royalties(client: TestClient, kc: FakeKeycloak, stage7_db: Engine, test_db: DbUrls) -> None:
    with stage7_db.begin() as conn:
        _rows(conn)
    owner(client, kc)
    assert [row["id"] for row in read(client, f"franchise-agreements?institutionId={SCHOOL}")] == ["share"]
    path = "royalty-statements/royalty-sent/corrections"
    send(client, "POST", path, {"baseMinor": 1001}, 409)
    send(client, "POST", path, {"baseMinor": 100_000_000_001}, 422)
    fixed = send(client, "POST", path, {"baseMinor": 999_999}, 201)
    assert (fixed["royaltyMinor"], fixed["correctsStatementId"]) == (34_999, "royalty-sent")
    send(client, "POST", path, {"baseMinor": 5}, 409)
    send(client, "POST", "royalty-statements/royalty-open/corrections", {"baseMinor": 5}, 409)
    assert send(client, "POST", "royalty-statements/royalty-open/issue", None, 200)["status"] == "issued"
    send(client, "POST", "royalty-statements/royalty-open/issue", None, 409)
    assert len(read(client, "royalty-statements?agreementId=share&status=issued")) == 3
    app = create_engine(test_db.app_url)
    for engine, change in (
        (stage7_db, "UPDATE royalty_statements SET base_minor = 1 WHERE id = 'royalty-sent'"),
        (stage7_db, "DELETE FROM royalty_statements"),
        (app, "UPDATE royalty_statements SET base_minor = 1"),
        (app, "INSERT INTO group_settings SELECT * FROM group_settings"),
    ):
        with pytest.raises(DBAPIError), engine.begin() as conn:
            conn.execute(text(change))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": OTHER})
        assert conn.scalar(text("SELECT count(*) FROM royalty_statements")) == 0
    app.dispose()


def test_comparison_and_rights(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    with stage7_db.begin() as conn:
        _rows(conn)
    owner(client, kc)
    path = "comparison-suggestions/compare/decision"
    send(client, "POST", path, {"decision": "pending"}, 422)
    row = send(client, "POST", path, {"decision": "accepted"}, 200)
    assert row["decision"] == "accepted" and row["decidedByStaffProfileId"]
    send(client, "POST", path, {"decision": "dismissed"}, 409)
    assert read(client, "comparison-suggestions?decision=pending") == []
    person(client, kc, "tom.walsh@riverside.example.edu")
    for name in ("group-kpis", "group-settings", "group-catalogue-items", "royalty-statements"):
        assert read(client, name, 403) == "forbidden"
    send(client, "POST", path, {"decision": "accepted"}, 403)
