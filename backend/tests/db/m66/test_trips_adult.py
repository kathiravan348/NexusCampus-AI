"""Adult self consent and version checks."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def test_adult_consent(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
            INSERT INTO learners(id,tenant_id,institution_id,person_id,role_profile_id,learner_number,
                admission_date,status,retention_state)
            SELECT 'm60-lrn-self',tenant_id,institution_id,person_id,id,
                'm60-lrn-self','2025-01-01','enrolled','active'
            FROM role_profiles WHERE person_id='per-nb-jordan' AND kind='learner' ON CONFLICT DO NOTHING
        """)
        )
        ids["learner"] = conn.execute(text("SELECT id FROM learners WHERE person_id='per-nb-jordan'")).scalar_one()
        user = conn.execute(
            text("""SELECT u.person_id,u.email FROM users u JOIN learners l ON l.person_id=u.person_id
           WHERE l.id=:learner"""),
            ids,
        ).one()
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    with trips_db.begin() as conn:
        conn.execute(text("UPDATE trips SET status='open_for_consent' WHERE id=:id"), {"id": trip["id"]})
    sign_in(client, kc, organization=["ten-nb"], email=user.email, sub="kc-jordan")
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    body = {
        "tripId": trip["id"],
        "learnerId": ids["learner"],
        "guardianPersonId": None,
        "decision": "given",
        "medicalNoteShared": False,
        "signatureMethod": "portal_click",
        "paperFileId": None,
        "tripVersion": 1,
    }
    assert client.get(API + "trips").json()["items"][0]["consentLearnerIds"] == [ids["learner"]]
    post(client, "trip-consents", {**body, "tripVersion": 2}, 409)
    post(client, "trip-consents", {**body, "learnerId": "unrelated"}, 404)
    assert post(client, "trip-consents", body, 201)["guardianPersonId"] == user.person_id
    post(client, "trip-consents", {**body, "decision": "withdrawn"}, 201)
    post(client, "trip-payments", {}, 403)
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    post(client, "trip-consents", body, 404)
