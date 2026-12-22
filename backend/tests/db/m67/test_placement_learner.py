"""M67 learner actor checks."""

from hashlib import sha256
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.storage import FakeStore
from nexus.modules.m67 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, TENANT_B, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import drive_input, recruiter_input, sign_in_learner
from tests.db.m67 import placement_db as placement_db
from tests.fake_keycloak import FakeKeycloak


def test_staff_cannot_submit(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    post(client, "placement-applications", {"driveId": "unknown", "resumeFileId": "unknown"}, 403)
    post(client, "resume-reviews", {"applicationId": None}, 403)


def test_learner_application_and_reviews(
    client: TestClient, kc: FakeKeycloak, placement_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager(client, kc)
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    blocked = post(client, "recruiters", {**recruiter_input(), "name": "Blocked recruiter"}, 201)
    post(client, "placement-drives", drive_input(blocked["id"]), 201)
    response = client.patch(API + f"recruiters/{blocked['id']}", json={"status": "blocked"}, headers=key())
    assert response.status_code == 200, response.text
    response = client.patch(API + f"placement-drives/{drive['id']}", json={"status": "open"}, headers=key())
    assert response.status_code == 200, response.text
    learner_id = sign_in_learner(client, kc, placement_db)
    assert client.get(API + "recruiters").json()["total"] == 1
    assert client.get(API + "placement-drives").json()["total"] == 1
    content = b"resume"
    upload = post(
        client,
        "placement-files/uploads",
        {
            "kind": "resume",
            "applicationId": None,
            "contentType": "application/pdf",
            "sizeBytes": len(content),
            "sha256": sha256(content).hexdigest(),
        },
        201,
    )
    form = upload["upload"]
    assert isinstance(form, dict)
    store.put(TENANT_A, form["fields"]["key"], "application/pdf", content)
    file_path = f"placement-files/{upload['fileId']}"
    completed = post(client, file_path + "/complete", {}, 200)
    assert completed["learnerId"] == learner_id
    response = client.get(API + file_path + "/file")
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    body = {"driveId": drive["id"], "resumeFileId": upload["fileId"]}
    post(client, "placement-applications", {**body, "resumeFileId": "missing"}, 422)
    with placement_db.begin() as conn:
        other = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO placement_files (id, tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                    object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at)
                VALUES ('m67-other-resume', :tenant, 'resume', :learner, 'application/pdf', 1, repeat('a',64),
                    'private', :learner, 'uploader', now(), now(), now())
            """),
            {"tenant": TENANT_B, **other},
        )
    post(client, "placement-applications", {**body, "resumeFileId": "m67-other-resume"}, 422)
    assert client.get(API + "placement-files/m67-other-resume/file").status_code == 404
    with placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_drives SET status = 'closed' WHERE id = :id"), {"id": drive["id"]})
    post(client, "placement-applications", body, 409)
    with placement_db.begin() as conn:
        conn.execute(
            text("UPDATE placement_drives SET status = 'open', opens_at = '2099-01-01' WHERE id = :id"),
            {"id": drive["id"]},
        )
    post(client, "placement-applications", body, 409)
    with placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_drives SET opens_at = '2026-01-01' WHERE id = :id"), {"id": drive["id"]})
    row = post(client, "placement-applications", body, 201)
    assert row["learnerId"] == learner_id
    post(client, "placement-applications", body, 409)
    post(client, f"placement-applications/{row['id']}/withdraw", {}, 200)
    row = post(client, "placement-applications", body, 201)
    for _ in range(3):
        review = post(client, "resume-reviews", {"applicationId": row["id"]}, 201)
        assert review["aiGenerated"] is True
        assert review["reasons"] == ["Specific examples help readers understand experience."]
        with placement_db.begin() as conn:
            sealed = conn.scalar(text("SELECT reasons FROM resume_reviews WHERE id = :id"), {"id": review["id"]})
            assert sealed and sealed.startswith("v1:")
    post(client, "resume-reviews", {"applicationId": row["id"]}, 409)
    assert client.get(API + "resume-reviews").json()["total"] == 3
    post(client, "recruiters", recruiter_input(), 403)
    manager(client, kc)
    assert client.get(API + "resume-reviews").json()["total"] == 0
    assert client.get(API + "placement-files/m67-other-resume/file").status_code == 404
    post(client, f"placement-applications/{row['id']}/result", {"outcome": "shortlist"}, 200)
    post(client, f"placement-applications/{row['id']}/result", {"outcome": "selected"}, 200)
    offer = post(
        client,
        "placement-offers",
        {
            "applicationId": row["id"],
            "role": "Analyst",
            "ctcAnnual": 1000,
            "currency": "INR",
            "joiningOn": None,
            "offerLetterFileId": None,
        },
        201,
    )
    with placement_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO job_matches (id, tenant_id, learner_id, drive_id, band, reasons, decision, created_at)
                VALUES ('m67-own-match', :tenant, :learner, :drive, 'possible', 'v1:unreadable', 'pending', now())
            """),
            {"tenant": TENANT_A, "learner": learner_id, "drive": drive["id"]},
        )
    sign_in_learner(client, kc, placement_db)
    assert client.get(API + "job-matches").json()["total"] == 0
    assert client.get(API + "placement-offers").json()["total"] == 1
    post(client, f"placement-applications/{row['id']}/withdraw", {}, 409)
    path = f"placement-offers/{offer['id']}/respond"
    response_row = post(client, path, {"response": "accepted"}, 200)
    assert response_row["respondedAt"] is not None
    post(client, path, {"response": "declined"}, 409)
    manager(client, kc)
    post(client, "job-matches/m67-own-match/decide", {"decision": "shown"}, 200)
    sign_in_learner(client, kc, placement_db)
    assert client.get(API + "job-matches").json()["total"] == 1


def test_other_learner_scope_and_replay(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    own = sign_in_learner(client, kc, placement_db)
    other = "m60-lrn-m67-other"
    with placement_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO role_profiles
                SELECT (jsonb_populate_record(NULL::role_profiles,
                    to_jsonb(p) || jsonb_build_object('id', 'm67-other-profile', 'person_id', u.person_id))).*
                FROM role_profiles p JOIN learners l ON l.role_profile_id = p.id
                JOIN users u ON u.tenant_id = p.tenant_id
                WHERE l.id = :own AND u.email = :email
            """),
            {"own": own, "email": GUARDIAN["email"]},
        )
        conn.execute(
            text("""
                INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                    learner_number, admission_date, status, retention_state)
                SELECT :other, tenant_id, institution_id, person_id, id, :other, '2026-01-01', 'enrolled', 'active'
                FROM role_profiles WHERE id = 'm67-other-profile'
            """),
            {"other": other},
        )
        for label, learner_id in (("own", own), ("other", other)):
            conn.execute(
                text("""
                    INSERT INTO placement_files (id, tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                        object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at)
                    VALUES (:file, :tenant, 'resume', :learner, 'application/pdf', 1, repeat('a',64),
                        'private', :learner, 'uploader', now(), now(), now())
                """),
                {"file": f"m67-{label}-resume", "tenant": TENANT_A, "learner": learner_id},
            )
            conn.execute(
                text("""
                    INSERT INTO placement_applications (id, tenant_id, drive_id, learner_id, resume_file_id,
                        current_round, status, created_at, updated_at)
                    VALUES (:id, :tenant, :drive, :learner, :file, 0, 'selected', now(), now())
                """),
                {
                    "id": f"m67-{label}-app",
                    "file": f"m67-{label}-resume",
                    "tenant": TENANT_A,
                    "learner": learner_id,
                    "drive": drive["id"],
                },
            )
        conn.execute(
            text("""
                INSERT INTO placement_offers (id, tenant_id, application_id, role, ctc_annual, currency,
                    status, created_at)
                VALUES ('m67-other-offer', :tenant, 'm67-other-app', 'Analyst', 1000, 'INR', 'offered', now())
            """),
            {"tenant": TENANT_A},
        )
        held = set(
            conn.scalars(
                text("""
                    SELECT permission_code FROM role_permissions WHERE tenant_id = 'ten-nb'
                        AND role_id = 'role-nb-guardian' AND permission_code LIKE 'm67.%'
                """)
            )
        )
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m67.application.submit")
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m67.placement.read")
    try:
        post(client, "placement-applications", {"driveId": drive["id"], "resumeFileId": "m67-other-resume"}, 422)
        post(client, "placement-applications/m67-other-app/withdraw", {}, 404)
        post(client, "placement-offers/m67-other-offer/respond", {"response": "accepted"}, 404)
        post(client, "resume-reviews", {"applicationId": "m67-other-app"}, 404)
        assert client.get(API + "placement-files/m67-other-resume/file").status_code == 404
        assert client.get(API + "placement-applications").json()["total"] == 1
        assert client.get(API + "placement-offers").json()["total"] == 0
        headers = key()
        body = {"applicationId": "m67-own-app"}
        response = client.post(API + "resume-reviews", json=body, headers=headers)
        assert response.status_code == 201, response.text
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.post(API + "resume-reviews", json=body, headers=headers).status_code == 404
    finally:
        with placement_db.begin() as conn:
            for permission in ("m67.application.submit", "m67.placement.read"):
                if permission not in held:
                    revoke_role_permission(conn, TENANT_A, "role-nb-guardian", permission)


def test_only_a_learner_of_the_drives_programme_can_apply(
    client: TestClient, kc: FakeKeycloak, placement_db: Engine
) -> None:
    """D251: the learner's own active enrolment decides; the other drive rules are information only."""
    manager(client, kc)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    learner = sign_in_learner(client, kc, placement_db)
    body = {"driveId": drive["id"], "resumeFileId": "m67-programme-resume"}

    def run(sql: str, **values: object) -> None:
        with placement_db.begin() as conn:
            conn.execute(text(sql), values)

    def rule(*programmes: str) -> None:
        run(
            "UPDATE placement_drives SET eligible_programme_ids = :ids WHERE id = :id",
            ids=list(programmes),
            id=drive["id"],
        )

    def counts() -> tuple[object, ...]:
        with placement_db.begin() as conn:
            return tuple(
                conn.execute(
                    text("""
                        SELECT (SELECT count(*) FROM placement_applications),
                            (SELECT count(*) FROM audit_events WHERE tenant_id = :tenant)
                    """),
                    {"tenant": TENANT_A},
                ).one()
            )

    def refused() -> None:
        before = counts()
        error = post(client, "placement-applications", body, 422)
        assert "driveId" in str(error)
        assert counts() == before

    def accepted() -> None:
        row = post(client, "placement-applications", body, 201)
        post(client, f"placement-applications/{row['id']}/withdraw", {}, 200)

    try:
        with placement_db.begin() as conn:
            scope = {
                "tenant": TENANT_A,
                "learner": learner,
                "institution": conn.scalar(text("SELECT institution_id FROM learners WHERE id = :id"), {"id": learner}),
                "year": conn.scalar(
                    text("SELECT id FROM academic_calendars WHERE tenant_id = :id ORDER BY id LIMIT 1"),
                    {"id": TENANT_A},
                ),
            }
        for programme in ("m67-pr-own", "m67-pr-other"):
            run(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
                "VALUES (:id, :tenant, :institution, :id, 'Programme', 'course', true)",
                id=programme,
                tenant=scope["tenant"],
                institution=scope["institution"],
            )
        run(
            "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name) "
            "VALUES ('m67-cg', :tenant, :institution, :year, 'm67-pr-own', 'group', 'M67', 'Group')",
            tenant=scope["tenant"],
            institution=scope["institution"],
            year=scope["year"],
        )
        run(
            """
            INSERT INTO placement_files (id, tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at)
            VALUES ('m67-programme-resume', :tenant, 'resume', :learner, 'application/pdf', 1, repeat('a',64),
                'private', :learner, 'uploader', now(), now(), now())
            """,
            tenant=TENANT_A,
            learner=learner,
        )
        run("UPDATE placement_drives SET status = 'open' WHERE id = :id", id=drive["id"])

        rule("m67-pr-own")
        refused()  # no enrolment at all
        run(
            "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
            "status, effective_from) VALUES ('m67-en', :tenant, :learner, :year, 'm67-pr-own', 'm67-cg', "
            "'active', '2026-01-01')",
            tenant=TENANT_A,
            learner=learner,
            year=scope["year"],
        )
        accepted()
        rule("m67-pr-other")
        refused()
        rule("m67-pr-other", "m67-pr-own")
        run("UPDATE enrolments SET effective_to = '2026-02-01' WHERE id = 'm67-en'")
        refused()
        run("UPDATE enrolments SET effective_to = NULL, effective_from = '2099-01-01' WHERE id = 'm67-en'")
        refused()
        run(
            "UPDATE enrolments SET status = 'withdrawn', effective_from = '2026-01-01', effective_to = '2099-01-01' "
            "WHERE id = 'm67-en'"
        )
        refused()
        rule()
        accepted()
        post(client, "placement-applications", {**body, "driveId": "m67-unknown"}, 404)
    finally:
        for table, column in (
            ("enrolments", "id = 'm67-en'"),
            ("class_groups", "id = 'm67-cg'"),
            ("programs", "id IN ('m67-pr-own', 'm67-pr-other')"),
        ):
            run(f"DELETE FROM {table} WHERE {column}")  # noqa: S608
