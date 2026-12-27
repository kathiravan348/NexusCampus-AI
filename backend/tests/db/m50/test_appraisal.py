"""M50 routes, sealed values, PostgreSQL constraints and migration (NEX-444)."""

import asyncio
import secrets
from collections.abc import Iterator
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault, key_name
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m50 import ARJUN, PRIYA, seed_appraisal
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
TABLES = (
    "appraisal_cycles",
    "pd_courses",
    "staff_goals",
    "staff_observations",
    "appraisal_reviews",
    "staff_certifications",
    "appraisal_ai_suggestions",
)
SEALED = {
    ("staff_observations", "comments"): "Observation feedback.",
    ("appraisal_reviews", "self_comments"): "Self reflection.",
    ("appraisal_reviews", "manager_comments"): "Manager feedback.",
    ("appraisal_ai_suggestions", "text"): "Suggested next steps.",
}


@pytest.fixture
def appraisal(client: TestClient, test_db: DbUrls) -> Iterator[Engine]:
    cipher = FieldCipher(cast(Vault, cast(FastAPI, client.app).state.vault))

    async def encrypt() -> dict[tuple[str, str], str]:
        result = {}
        for (table, column), plain in SEALED.items():
            field = ENCRYPTED_COLUMNS[table, column]
            assert field.purpose == "tenant_data" and field.field == f"{table}.{column}"
            result[table, column] = await cipher.encrypt(key_name("ten-ls", field.purpose), field.field, plain)
        return result

    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            seed_appraisal(conn, asyncio.run(encrypt()))
        yield engine
    finally:
        with engine.begin() as conn:
            for name in (*reversed(TABLES), "staff_employments"):
                table = Base.metadata.tables[name]
                conn.execute(table.delete().where(table.c.id.like("m50-%")))
        engine.dispose()


def _get(client: TestClient, route: str, **params: str | int) -> dict[str, Any]:
    response = client.get(API + route, params=params)
    assert response.status_code == 200, (route, response.status_code)
    return cast(dict[str, Any], response.json())


def _ids(client: TestClient, route: str, **params: str | int) -> list[str]:
    return [item["id"] for item in _get(client, route, **params)["items"]]


@pytest.mark.usefixtures("appraisal")
def test_manager_routes(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    assert _ids(client, "appraisal-cycles") == ["m50-cycle-ls"]
    assert _ids(client, "pd-courses") == ["m50-pd-ls"]
    assert _ids(client, "staff-goals", staffEmploymentId=" m50-emp-priya ") == ["m50-goal-priya"]
    page = _get(client, "staff-observations", page=2, pageSize=1)
    assert (page["page"], page["pageSize"], page["total"], page["items"][0]["id"]) == (2, 1, 2, "m50-obs-draft")
    assert _ids(client, "staff-observations", staffProfileId=ARJUN) == ["m50-obs-draft"]
    observation = _get(client, "staff-observations/m50-obs-draft")
    assert observation["comments"] == SEALED["staff_observations", "comments"]
    assert observation["ratings"] == [{"criterion": "Preparation", "score": 3}]
    assert _ids(client, "appraisal-reviews", appraisalCycleId="m50-cycle-ls", staffEmploymentId="m50-emp-arjun") == [
        "m50-review-arjun"
    ]
    review = _get(client, "appraisal-reviews/m50-review-priya")
    assert review["selfComments"] == SEALED["appraisal_reviews", "self_comments"]
    assert review["managerComments"] == SEALED["appraisal_reviews", "manager_comments"]
    cert = _get(client, "staff-certifications", staffProfileId=ARJUN)["items"][0]
    assert cert["certificateFileId"] == "cert-file"
    suggestion = _get(client, "appraisal-ai-suggestions", observationId="m50-obs-draft")["items"][0]
    assert suggestion["aiGenerated"] is True and suggestion["text"] == SEALED["appraisal_ai_suggestions", "text"]
    assert _ids(client, "appraisal-ai-suggestions", appraisalReviewId="m50-review-arjun") == ["m50-ai-pd"]
    both = {"observationId": "m50-obs-draft", "appraisalReviewId": "m50-review-arjun"}
    assert _ids(client, "appraisal-ai-suggestions", **both) == []
    for route, params in (
        ("staff-goals", {"staffEmploymentId": "m50-emp-helen"}),
        ("staff-observations/missing", {}),
        ("appraisal-reviews/m50-review-helen", {}),
        ("appraisal-reviews", {"appraisalCycleId": "m50-cycle-rv"}),
        ("staff-certifications", {"staffProfileId": "rp-ls-sunita-guardian"}),
        ("appraisal-ai-suggestions", {"observationId": "missing"}),
        ("appraisal-ai-suggestions", {"appraisalReviewId": "m50-review-helen"}),
    ):
        response = client.get(API + route, params=params)
        assert response.status_code == 404 and response.json()["error"]["code"] == "not_found", route


def test_staff_scope_and_sharing(client: TestClient, kc: FakeKeycloak, appraisal: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    assert _ids(client, "staff-goals") == ["m50-goal-arjun"]
    assert _ids(client, "appraisal-reviews") == ["m50-review-arjun"]
    assert _ids(client, "staff-certifications") == ["m50-cert-arjun"]
    assert _get(client, "appraisal-reviews/m50-review-arjun")["overallRating"] == 4
    assert _ids(client, "staff-observations") == ["m50-obs-authored"]
    assert _ids(client, "staff-observations", staffProfileId=ARJUN) == []
    for route, params in (
        ("staff-goals", {"staffEmploymentId": "m50-emp-priya"}),
        ("appraisal-reviews", {"staffEmploymentId": "m50-emp-priya"}),
        ("staff-certifications", {"staffProfileId": PRIYA}),
        ("appraisal-reviews/m50-review-priya", {}),
        ("staff-observations/m50-obs-draft", {}),
    ):
        assert client.get(API + route, params=params).status_code == 404, route
    assert client.get(API + "appraisal-ai-suggestions").status_code == 403
    with appraisal.begin() as conn:
        share = text("UPDATE staff_observations SET status = 'shared', shared_at = now() WHERE id = :id")
        conn.execute(share, {"id": "m50-obs-draft"})
    assert _ids(client, "staff-observations") == ["m50-obs-authored", "m50-obs-draft"]
    assert _get(client, "staff-observations/m50-obs-draft")["status"] == "shared"


def test_sealed_text_and_unreadable_response(client: TestClient, kc: FakeKeycloak, appraisal: Engine) -> None:
    sign_in(client, kc)
    with appraisal.begin() as conn:
        for (name, column), plain in SEALED.items():
            table = Base.metadata.tables[name]
            rows = conn.execute(table.select().where(table.c.id.like("m50-%"), table.c.tenant_id == "ten-ls"))
            assert all(row._mapping[column].startswith("v1:") and plain not in row._mapping[column] for row in rows)
            conn.execute(table.update().where(table.c.id.like("m50-%")).values({column: "v1:unreadable"}))
    assert _get(client, "staff-observations/m50-obs-draft")["comments"] is None
    review = _get(client, "appraisal-reviews/m50-review-arjun")
    assert review["selfComments"] is None and review["managerComments"] is None
    assert _get(client, "appraisal-ai-suggestions")["items"][0]["text"] is None


def test_permissions_and_module_switch(client: TestClient, kc: FakeKeycloak, appraisal: Engine) -> None:
    sign_in(client, kc, **GUARDIAN)
    for route in (
        "appraisal-cycles",
        "staff-goals",
        "staff-observations",
        "appraisal-reviews",
        "pd-courses",
        "staff-certifications",
        "appraisal-ai-suggestions",
    ):
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M50'")
    with appraisal.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        response = client.get(API + "appraisal-cycles")
        assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with appraisal.begin() as conn:
            conn.execute(switch, {"enabled": True})


def test_reader_without_staff_profile(client: TestClient, kc: FakeKeycloak, appraisal: Engine) -> None:
    with appraisal.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('m50-reader', 'ten-ls', 'Appraisal reader', false, ARRAY['own']::varchar[])"
            )
        )
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                "VALUES ('m50-reader', 'm50.appraisal.read', 'ten-ls')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO role_assignments(id, tenant_id, user_id, role_id, scope_kind, effective_from, granted_by) "
                "SELECT 'm50-reader', 'ten-ls', id, 'm50-reader', 'own', '2026-01-01', 'usr-ls-priya' "
                "FROM users WHERE email = :email"
            ),
            {"email": GUARDIAN["email"]},
        )
    try:
        sign_in(client, kc, **GUARDIAN)
        assert _ids(client, "appraisal-cycles") == ["m50-cycle-ls"]
        for route in ("staff-goals", "staff-observations", "appraisal-reviews", "staff-certifications"):
            assert _ids(client, route) == [], route
        assert client.get(API + "staff-goals", params={"staffEmploymentId": "m50-emp-priya"}).status_code == 404
    finally:
        with appraisal.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'm50-reader'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'm50-reader'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'm50-reader'"))


def test_forced_rls_and_constraints(test_db: DbUrls, appraisal: Engine) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            for name in TABLES:
                table = Base.metadata.tables[name]
                tenants = conn.execute(table.select().with_only_columns(table.c.tenant_id).distinct()).scalars().all()
                assert tenants == ["ten-ls"], name
                rls = conn.execute(
                    text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:name)"),
                    {"name": name},
                ).one()
                assert tuple(rls) == (True, True), name
    finally:
        app.dispose()
    checks = {
        "appraisal_cycles": ("m50-cycle-ls", ("manager_review_due_on = starts_on", "ends_on = starts_on")),
        "staff_goals": ("m50-goal-arjun", ("appraisal_cycle_id = 'm50-cycle-rv'", "title = ''")),
        "staff_observations": (
            "m50-obs-draft",
            (
                "shared_at = now()",
                "status = 'shared'",
                "acknowledged_at = now()",
                "status = 'acknowledged', shared_at = now()",
                "status = 'acknowledged', shared_at = now(), acknowledged_at = observed_at",
                "ratings = (SELECT jsonb_agg(jsonb_build_object('criterion', n::text, 'score', 3)) "
                "FROM generate_series(1, 21) n)",
                "ratings = '[{\"score\":3}]'",
                'ratings = \'[{"criterion":"A","score":5}]\'',
                "comments = 'plaintext'",
            ),
        ),
        "appraisal_reviews": (
            "m50-review-arjun",
            (
                "overall_rating = NULL",
                "overall_rating = 6",
                "completed_at = NULL",
                "status = 'manager_review'",
                "status = 'signed_off'",
                "signed_off_at = now()",
                "status = 'signed_off', signed_off_at = completed_at - interval '1 day'",
            ),
        ),
        "pd_courses": ("m50-pd-ls", ("hours = 0", "updated_at = created_at - interval '1 day'")),
        "staff_certifications": ("m50-cert-arjun", ("expires_on = issued_on", "pd_course_id = 'm50-pd-rv'")),
        "appraisal_ai_suggestions": (
            "m50-ai-obs",
            (
                "observation_id = NULL",
                "appraisal_review_id = 'm50-review-arjun'",
                "ai_generated = false",
                "reasons = '[]'",
                "reasons = '[\"   \"]'",
                "reasons = (SELECT jsonb_agg('Reason'::text) FROM generate_series(1, 11))",
                "text = 'plaintext'",
                "decision = 'accepted', decided_at = now()",
                "decision = 'accepted', decided_by_staff_profile_id = 'rp-ls-priya-staff'",
                "decided_at = now()",
                "decided_by_staff_profile_id = 'rp-ls-priya-staff'",
                "suggested_pd_course_ids = '{m50-pd-ls}'",
                "decision = 'accepted', decided_at = created_at - interval '1 day', "
                "decided_by_staff_profile_id = 'rp-ls-priya-staff'",
            ),
        ),
    }
    for name, (row, assignments) in checks.items():
        for assignment in assignments:
            with pytest.raises(IntegrityError), appraisal.begin() as conn:
                conn.exec_driver_sql(f"UPDATE {name} SET {assignment} WHERE id = %s", (row,))  # noqa: S608
    for course_ids in (["m50-pd-ls"] * 2, list("abcdef")):
        table = Base.metadata.tables["appraisal_ai_suggestions"]
        with pytest.raises(IntegrityError), appraisal.begin() as conn:
            conn.execute(table.update().where(table.c.id == "m50-ai-pd").values(suggested_pd_course_ids=course_ids))


def test_appraisal_downgrade_and_upgrade(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        migrate(url, password)
        downgrade(url, password, "0077_payroll_outputs")
        assert set(TABLES).isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert set(TABLES) <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
