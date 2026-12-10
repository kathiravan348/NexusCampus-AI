"""M47 recruitment read API: filters, paging, sealed interview notes, tenant boundaries and schema (NEX-440)."""

import asyncio
from collections.abc import Iterator
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault
from nexus.modules.m47.recruitment import seal_notes
from nexus.modules.m47.recruitment_models import Applicant, CvScreeningSuggestion, Interview, JobPost, Offer
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
NOTE = "Strong phonics examples; follow up on references."
TABLES = ("offers", "interviews", "cv_screening_suggestions", "applicants", "job_posts", "positions")


@pytest.fixture
def hiring(client: TestClient, test_db: DbUrls) -> Iterator[Engine]:
    vault = cast(Vault, cast(FastAPI, client.app).state.vault)
    sealed = asyncio.run(seal_notes(FieldCipher(vault), "ten-ls", NOTE))
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        for suffix, tenant, ins in (("", "ten-ls", "ins-ls"), ("-rv", "ten-rv", "ins-rv")):
            values = {"s": suffix, "t": tenant, "ins": ins}
            conn.execute(
                text(
                    "INSERT INTO positions (id, tenant_id, institution_id, code, title, department, employment_type, "
                    "headcount, filled_count, status) VALUES ('m47r-pos' || :s, :t, :ins, 'HIRE-1', 'Teacher', "
                    "'Teaching', 'permanent', 1, 0, 'open')"
                ),
                values,
            )
            conn.execute(
                text(
                    "INSERT INTO job_posts (id, tenant_id, position_id, title, description, closes_on, status, "
                    "published_at, channels, ai_drafted) VALUES ('m47r-post' || :s, :t, 'm47r-pos' || :s, 'Teacher', "
                    "'Teach phonics.', '2027-01-31', 'published', now(), "
                    '\'[{"providerKey": "naukri", "externalId": null}]\', false)'
                ),
                values,
            )
            conn.execute(
                text(
                    "INSERT INTO applicants (id, tenant_id, job_post_id, full_name, email, phone, source, stage, "
                    "rejection_reason, cv, retain_until) VALUES ('m47r-app' || :s, :t, 'm47r-post' || :s, "
                    "'Meera Iyer', 'meera@example.com', NULL, 'direct', 'interview', NULL, NULL, '2027-06-30')"
                ),
                values,
            )
        conn.execute(
            text(
                "INSERT INTO cv_screening_suggestions (id, tenant_id, applicant_id, ai_generated, match_band, reasons, "
                "bias_check_passed, decision, decided_by_staff_profile_id, decided_at) VALUES ('m47r-cv', 'ten-ls', "
                '\'m47r-app\', true, \'strong\', \'[{"criterion": "Phonics", "evidence": "5 years"}]\', true, '
                "'pending', NULL, NULL)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO interviews (id, tenant_id, applicant_id, scheduled_at, duration_minutes, mode, "
                "panel_staff_profile_ids, status, scores, recommendation, notes) VALUES ('m47r-int', 'ten-ls', "
                "'m47r-app', '2026-12-01T05:00:00Z', 45, 'in_person', '{rp-ls-priya-staff}', 'done', "
                '\'[{"criterion": "Phonics", "staffProfileId": "rp-ls-priya-staff", "score": 4}]\', \'hire\', '
                ":notes)"
            ),
            {"notes": sealed},
        )
        conn.execute(
            text(
                "INSERT INTO offers (id, tenant_id, applicant_id, position_id, start_date, annual_salary, currency, "
                "status, sent_at, responded_at) VALUES ('m47r-off', 'ten-ls', 'm47r-app', 'm47r-pos', '2027-01-05', "
                "48000000, 'INR', 'draft', NULL, NULL)"
            )
        )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm47r-%'"))  # noqa: S608
        engine.dispose()


@pytest.mark.usefixtures("hiring")
def test_reads_filters_and_sealed_notes(client: TestClient, kc: FakeKeycloak, hiring: Engine) -> None:
    sign_in(client, kc)
    posts = client.get(API + "job-posts").json()
    assert [row["id"] for row in posts["items"]] == ["m47r-post"]
    assert posts["items"][0]["channels"] == [{"providerKey": "naukri", "externalId": None}]
    assert client.get(API + "job-posts/m47r-post").json()["publishedAt"].endswith("Z")
    applicants = client.get(API + "applicants", params={"jobPostId": "m47r-post", "pageSize": 1}).json()
    assert applicants["total"] == 1 and applicants["items"][0]["retainUntil"] == "2027-06-30"
    assert client.get(API + "applicants/m47r-app").json()["stage"] == "interview"
    interview = client.get(API + "interviews", params={"applicantId": "m47r-app"}).json()["items"][0]
    assert interview["notes"] == NOTE and interview["scores"][0]["score"] == 4
    with hiring.connect() as conn:
        stored = conn.scalar(text("SELECT notes FROM interviews WHERE id = 'm47r-int'"))
    assert stored is not None and stored.startswith("v1:") and NOTE not in stored
    offer = client.get(API + "offers", params={"applicantId": "m47r-app"}).json()["items"][0]
    assert (offer["annualSalary"], offer["currency"], offer["sentAt"]) == (48000000, "INR", None)
    screening = client.get(API + "cv-screening-suggestions", params={"applicantId": "m47r-app"}).json()["items"]
    assert screening[0]["aiGenerated"] is True and screening[0]["decision"] == "pending"
    for route, params in (
        ("job-posts/m47r-post-rv", None),
        ("applicants/m47r-app-rv", None),
        ("applicants", {"jobPostId": "m47r-post-rv"}),
        ("interviews", {"applicantId": "m47r-app-rv"}),
        ("offers", {"applicantId": "missing"}),
        ("cv-screening-suggestions", {"applicantId": "m47r-app-rv"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", route
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "job-posts").status_code == 403


def test_module_switch_denies_reads(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M47'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "interviews")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("hiring")
def test_rls_refs_and_sealed_only(test_db: DbUrls, hiring: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in TABLES[:-1]:
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm47r-%'")).scalars().all()  # noqa: S608
            assert all(row_id.endswith("-rv") for row_id in ids), table
        conn.rollback()
    app.dispose()
    with pytest.raises(IntegrityError), hiring.begin() as conn:  # tenant B cannot point at tenant A's job post
        conn.execute(
            text(
                "INSERT INTO applicants (id, tenant_id, job_post_id, full_name, email, source, stage, retain_until) "
                "VALUES ('m47r-x', 'ten-rv', 'm47r-post', 'X', 'x@example.com', 'direct', 'applied', '2027-01-01')"
            )
        )
    with pytest.raises(IntegrityError), hiring.begin() as conn:  # notes hold ciphertext only
        conn.execute(text("UPDATE interviews SET notes = 'plain text' WHERE id = 'm47r-int'"))


def test_models_forced_rls_and_no_protected_columns(test_db: DbUrls) -> None:
    banned = {"date_of_birth", "dob", "gender", "photo", "religion", "caste", "disability", "marital_status"}
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (JobPost, Applicant, CvScreeningSuggestion, Interview, Offer):
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}
            assert not banned & set(columns), name
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True)
    engine.dispose()
