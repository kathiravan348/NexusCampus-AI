"""M44 offline write ordering, replay, targets, and anonymity."""

import asyncio
import hashlib
import hmac
import logging
import secrets
from datetime import UTC, datetime
from importlib import import_module
from typing import cast
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import FakeVault, key_name
from nexus.modules.m44 import service
from tests.db.m44 import (
    BASE,
    NOW,
    DbUrls,
    add_choice_questions,
    add_enrolment,
    add_survey,
    database,
    fixture_id,
    guardian_link,
    sign_in,
    viewer,
)
from tests.db.m44 import response_url as _url
from tests.fake_keycloak import FakeKeycloak


def _answer(question_id: str, *, rating: int | None = None, value: str | None = None) -> dict[str, object]:
    return {"questionId": question_id, "rating": rating, "optionIndexes": [], "text": value}


def _body(*answers: dict[str, object]) -> dict[str, object]:
    return {"clientId": str(uuid4()), "deviceId": "test-device", "answers": list(answers)}


@pytest.fixture(autouse=True)
def _blind_index(monkeypatch: pytest.MonkeyPatch) -> None:
    key = secrets.token_bytes(32)

    async def digest(_cipher: FieldCipher, key_name: str, field: str, value: str) -> str:
        return hmac.new(key, f"{key_name}/{field}/{value}".encode(), hashlib.sha256).hexdigest()

    monkeypatch.setattr(FieldCipher, "blind_index", digest)


def test_anonymous_response_keeps_day_and_replays_atomically(
    client: TestClient,
    kc: FakeKeycloak,
    test_db: DbUrls,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(service, "_now", lambda: NOW)
    answer_text = "A fictional detail that must stay out of audit records and logs"
    with database(test_db) as engine:
        with engine.begin() as db:
            author = viewer(db, "staff")
            learner = viewer(db, "learner")
            other = viewer(db, "guardian")
            survey = add_survey(db, author, "anon", opens_at=NOW.isoformat())
        csrf = sign_in(client, kc, learner)
        body = _body(_answer(f"{survey}-rating", rating=4), _answer(f"{survey}-text", value=answer_text))
        headers = {**csrf, "Idempotency-Key": str(body["clientId"])}
        first = client.post(_url(survey), json=body, headers=headers)
        assert first.status_code == 201, first.json()
        saved = first.json()
        assert saved["respondentProfileId"] is None and saved["deviceId"] is None and saved["anonymous"]
        assert saved["submittedAt"] == "2026-10-24T00:00:00Z"
        ulid = saved["id"].removeprefix("srp_")
        timestamp = 0
        for char in ulid[:10]:
            timestamp = timestamp * 32 + service.BASE32.index(char)
        assert timestamp == int(datetime(2026, 10, 24, tzinfo=UTC).timestamp()) * 1000
        assert saved["answers"] == body["answers"]

        # Key replay runs before JSON validation. Client-ID replay works after the survey closes.
        same_key = client.post(_url(survey), content=b"{", headers=headers)
        assert same_key.status_code == 200 and same_key.json() == saved
        with engine.begin() as db:
            db.execute(text("UPDATE surveys SET status = 'closed' WHERE id = :survey"), {"survey": survey})
        new_key = {**csrf, "Idempotency-Key": str(uuid4())}
        same_client = client.post(_url(survey), json={"clientId": body["clientId"]}, headers=new_key)
        assert same_client.status_code == 200 and same_client.json() == saved
        assert client.get(f"{BASE}/answered").json() == {"surveyIds": [survey]}
        sign_in(client, kc, other)
        assert client.get(f"{BASE}/answered").json() == {"surveyIds": []}

        with engine.connect() as db:
            spec = ENCRYPTED_COLUMNS[("survey_answers", "text")]
            assert (spec.purpose, spec.field) == ("tenant_data", "survey_answers.text")
            stored_texts = db.scalars(
                text("SELECT text FROM survey_answers WHERE survey_id = :survey AND text IS NOT NULL"),
                {"survey": survey},
            ).all()
            assert len(stored_texts) == 1 and stored_texts[0].startswith("v1:") and answer_text not in stored_texts[0]
            row = db.execute(
                text("""
                SELECT respondent_profile_id, device_id, request_user_id, submitted_at, request_key
                FROM survey_responses WHERE survey_id = :survey
            """),
                {"survey": survey},
            ).one()
            assert row[:3] == (None, None, None)
            assert row.submitted_at == datetime(2026, 10, 24, tzinfo=UTC)
            assert learner.user not in row.request_key and headers["Idempotency-Key"] not in row.request_key
            marker = (
                db.execute(text("SELECT * FROM survey_answered_markers WHERE survey_id = :survey"), {"survey": survey})
                .mappings()
                .one()
            )
            assert dict(marker) == {"tenant_id": learner.tenant, "survey_id": survey, "person_id": learner.person}
            audit = db.execute(
                text("""
                SELECT actor_kind, actor_id, target_type, target_id, device_id, changes
                FROM audit_events WHERE action = 'm44.response.recorded' AND target_id = :survey
            """),
                {"survey": survey},
            ).one()
            assert tuple(audit) == ("system", None, "survey", survey, None, [])
            cached_answers = db.scalar(
                text("SELECT count(*) FROM idempotency_keys WHERE response::text LIKE :answer"),
                {"answer": f"%{answer_text}%"},
            )
            assert cached_answers == 0
        sign_in(client, kc, author)
        results_res = client.get(f"{BASE}/{survey}/results")
        assert results_res.status_code == 200
        assert answer_text not in results_res.text and "v1:" not in results_res.text
        assert answer_text not in caplog.text


@pytest.mark.parametrize("anonymity", ["named", "confidential"])
def test_named_client_id_replay_requires_same_user(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls, monkeypatch: pytest.MonkeyPatch, anonymity: str
) -> None:
    monkeypatch.setattr(service, "_now", lambda: NOW)
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            other = viewer(db, "staff", offset=1)
            survey = add_survey(db, staff, "identified", audience="staff", anonymity=anonymity)
        headers = {**sign_in(client, kc, staff), "Idempotency-Key": str(uuid4())}
        answer = _answer(f"{survey}-rating", rating=3)
        body = _body(answer)
        first = client.post(_url(survey), json=body, headers=headers)
        assert first.status_code == 201, first.json()
        assert first.json()["respondentProfileId"] == staff.profile
        assert first.json()["deviceId"] == "test-device"
        assert first.json()["submittedAt"] == "2026-10-23T23:30:00Z"
        retry = client.post(_url(survey), json=body, headers={**headers, "Idempotency-Key": str(uuid4())})
        assert retry.status_code == 200 and retry.json() == first.json()
        different = client.post(_url(survey), json=_body(answer), headers={**headers, "Idempotency-Key": str(uuid4())})
        assert different.status_code == 409
        headers = {**sign_in(client, kc, other), "Idempotency-Key": headers["Idempotency-Key"]}
        collision = client.post(_url(survey), json=body, headers=headers)
        assert collision.status_code == 409 and first.json()["id"] not in collision.text
        replacement = client.post(_url(survey), json=_body(_answer(f"{survey}-rating", rating=5)), headers=headers)
        assert replacement.status_code == 201


def test_response_check_order(
    client: TestClient,
    kc: FakeKeycloak,
    test_db: DbUrls,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(service, "_now", lambda: NOW)
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            learner = viewer(db, "learner")
            guardian = viewer(db, "guardian")
            outsider = viewer(db, "staff", institution="ins-ls")
            foreign = add_survey(db, outsider, "foreign")
            opened = add_survey(db, staff, "opened")
            add_choice_questions(db, staff, opened)
            hidden = [add_survey(db, staff, status, status=status) for status in ("draft", "archived")]
            closed = add_survey(db, staff, "closed", status="closed")
            future = add_survey(db, staff, "future", opens_at="2026-11-01T00:00:00Z")
            at_close = add_survey(db, staff, "at-close", closes_at=NOW.isoformat())
        assert client.post(_url(opened), content=b"{").status_code == 401
        csrf = sign_in(client, kc, guardian)
        assert client.post(_url(opened), content=b"{", headers=csrf).status_code == 403
        assert client.post(_url(hidden[0]), content=b"{", headers=csrf).status_code == 403
        csrf = sign_in(client, kc, learner)
        for survey in [foreign, "missing", *hidden]:
            assert client.post(_url(survey), content=b"{", headers=csrf).status_code == 404
        assert client.post(_url(opened), content=b"{", headers=csrf).status_code == 400
        headers = {**csrf, "Idempotency-Key": str(uuid4())}
        invalid = client.post(
            _url(closed), json=_body(_answer(f"{closed}-rating", rating=4, value="private")), headers=headers
        )
        assert invalid.status_code == 422 and "private" not in invalid.text and "private" not in caplog.text
        for survey in [closed, future, at_close]:
            rejected = client.post(_url(survey), json=_body(_answer(f"{survey}-rating", rating=4)), headers=headers)
            assert rejected.status_code == 409
        for answers in [
            [_answer(f"{opened}-rating", rating=6)],
            [_answer(f"{opened}-text", value="missing required answer")],
            [_answer(f"{opened}-rating", rating=4), _answer("unknown-question", rating=4)],
            [_answer(f"{opened}-rating", rating=4), _answer(f"{opened}-text", value="a" * 101)],
            [_answer(f"{opened}-rating", rating=4), {**_answer(f"{opened}-single"), "optionIndexes": [0, 1]}],
            [_answer(f"{opened}-rating", rating=4), {**_answer(f"{opened}-multiple"), "optionIndexes": [0, 2]}],
        ]:
            assert client.post(_url(opened), json=_body(*answers), headers=headers).status_code == 409
        with engine.begin() as db:
            assignments = (
                db.execute(
                    text("""
                SELECT id, effective_from, effective_to FROM role_assignments WHERE user_id = :user
            """),
                    {"user": learner.user},
                )
                .mappings()
                .all()
            )
            db.execute(
                text("""
                UPDATE role_assignments SET effective_from = '2100-01-01', effective_to = NULL WHERE user_id = :user
            """),
                {"user": learner.user},
            )
            db.execute(
                text("UPDATE entitlements SET enabled = false WHERE tenant_id = :tenant AND module_id = 'M44'"),
                {"tenant": learner.tenant},
            )
        try:
            disabled = client.post(_url("missing"), content=b"{", headers=csrf)
            assert disabled.status_code == 403 and disabled.json()["error"]["code"] == "module_disabled"
            with engine.begin() as db:
                db.execute(
                    text("UPDATE entitlements SET enabled = true WHERE tenant_id = :tenant AND module_id = 'M44'"),
                    {"tenant": learner.tenant},
                )
            forbidden = client.post(_url("missing"), content=b"{", headers=csrf)
            assert forbidden.status_code == 403 and forbidden.json()["error"]["code"] == "forbidden"
        finally:
            with engine.begin() as db:
                db.execute(
                    text("UPDATE entitlements SET enabled = true WHERE tenant_id = :tenant AND module_id = 'M44'"),
                    {"tenant": learner.tenant},
                )
                db.execute(
                    text("""
                    UPDATE role_assignments SET effective_from = :effective_from, effective_to = :effective_to
                    WHERE id = :id
                """),
                    [dict(row) for row in assignments],
                )


def test_targets_use_active_enrolment_and_guardian_link(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "_now", lambda: NOW)
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            learner = viewer(db, "learner")
            guardian = viewer(db, "guardian")
            group = add_enrolment(db, staff, learner)
            direct = add_survey(db, staff, "class-target")
            course = add_survey(db, staff, "course-target", audience="guardians")
            space = fixture_id("course-space")
            args = {
                "space": space,
                "tenant": staff.tenant,
                "institution": staff.institution,
                "staff": staff.profile,
                "group": group,
                "direct": direct,
                "course": course,
            }
            db.execute(
                text("""
                INSERT INTO survey_class_groups (tenant_id, survey_id, position, class_group_id)
                VALUES (:tenant, :direct, 1, :group)
            """),
                args,
            )
            db.execute(
                text("""
                INSERT INTO course_spaces (id, tenant_id, institution_id, kind, code, title, summary, staff_profile_ids,
                    class_group_ids, status, self_enrol, created_at, updated_at)
                VALUES (:space, :tenant, :institution, 'course', 'SURVEY', 'Survey course', '',
                    ARRAY[:staff], ARRAY[:group], 'published', false, now(), now())
            """),
                args,
            )
            db.execute(
                text("""
                INSERT INTO survey_course_spaces (tenant_id, survey_id, position, course_space_id)
                VALUES (:tenant, :course, 1, :space)
            """),
                args,
            )
        headers = {**sign_in(client, kc, learner), "Idempotency-Key": str(uuid4())}
        answer = client.post(_url(direct), json=_body(_answer(f"{direct}-rating", rating=5)), headers=headers)
        assert answer.status_code == 201, answer.json()
        headers = {**sign_in(client, kc, guardian), "Idempotency-Key": str(uuid4())}
        monkeypatch.setattr(service, "_now", lambda: datetime(2026, 10, 25, 12, tzinfo=UTC))
        assert client.post(_url(course), content=b"{", headers=headers).status_code == 403
        with guardian_link(engine, guardian, learner):
            monkeypatch.setattr(service, "_now", lambda: NOW)
            answer = client.post(_url(course), json=_body(_answer(f"{course}-rating", rating=5)), headers=headers)
            assert answer.status_code == 201, answer.json()


def test_max_length_text_seals_and_db_checks_and_migration_guard(
    client: TestClient,
    kc: FakeKeycloak,
    test_db: DbUrls,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(service, "_now", lambda: NOW)
    long_text = "SECRET_LONG " + ("x" * 1988)  # 2,000 chars: ciphertext exceeds varchar(2000), fits in text
    assert len(long_text) == 2000
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            learner = viewer(db, "learner")
            survey = add_survey(db, staff, "long-text", opens_at=NOW.isoformat())
            db.execute(text("UPDATE survey_questions SET max_length = 2000 WHERE id = :q"), {"q": f"{survey}-text"})
        headers = {**sign_in(client, kc, learner), "Idempotency-Key": str(uuid4())}
        body = _body(_answer(f"{survey}-rating", rating=5), _answer(f"{survey}-text", value=long_text))
        res = client.post(_url(survey), json=body, headers=headers)
        assert res.status_code == 201, res.json()
        assert res.json()["answers"][1]["text"] == long_text

        with engine.connect() as db:
            stored = db.scalar(
                text("SELECT text FROM survey_answers WHERE survey_id = :survey AND text IS NOT NULL"),
                {"survey": survey},
            )
        assert (
            isinstance(stored, str) and stored.startswith("v1:") and len(stored) > 2000 and "SECRET_LONG" not in stored
        )
        assert "SECRET_LONG" not in caplog.text

        for sql in (
            "UPDATE survey_answers SET text = 'Plain fixture' WHERE survey_id = :survey AND text IS NOT NULL",
            "UPDATE survey_answers SET rating = 4 WHERE survey_id = :survey AND text IS NOT NULL",
        ):
            with pytest.raises(IntegrityError), engine.begin() as db:
                db.execute(text(sql), {"survey": survey})

        migration = import_module("migrations.versions.0069_seal_live_surveys")
        with engine.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
            migration.downgrade()
            col_type = conn.scalar(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_name = 'survey_answers' AND column_name = 'text'"
                )
            )
            assert col_type == "text"
            with conn.begin_nested() as sp:
                conn.execute(
                    text("UPDATE survey_answers SET text = 'Plain fixture' WHERE survey_id = :s AND text IS NOT NULL"),
                    {"s": survey},
                )
                with (
                    pytest.raises(DBAPIError, match=r"Plaintext in survey_answers\.text.*nexus-seed --clear"),
                    conn.begin_nested(),
                ):
                    migration.upgrade()
                sp.rollback()
            txn.rollback()


def test_destroyed_key_blocks_survey_text_replays_and_writes(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "_now", lambda: NOW)
    feedback = "SECRET_SURVEY_ANSWER private feedback"
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            learner = viewer(db, "learner")
            s1 = add_survey(db, staff, "destroy-1", anonymity="named", opens_at=NOW.isoformat())
            s2 = add_survey(db, staff, "destroy-2", anonymity="named", opens_at=NOW.isoformat())
        csrf = sign_in(client, kc, learner)
        body = _body(_answer(f"{s1}-rating", rating=4), _answer(f"{s1}-text", value=feedback))
        headers = {**csrf, "Idempotency-Key": str(uuid4())}
        created = client.post(_url(s1), json=body, headers=headers)
        assert created.status_code == 201 and created.json()["answers"][1]["text"] == feedback

        vault: FakeVault = cast(FastAPI, client.app).state.vault
        data_key = key_name(learner.tenant, "tenant_data")
        asyncio.run(vault.destroy(data_key))
        cast(FastAPI, client.app).state.field_cipher.forget(data_key)

        for res in (
            client.post(_url(s1), content=b"{", headers=headers),
            client.post(
                _url(s1), json={"clientId": body["clientId"]}, headers={**csrf, "Idempotency-Key": str(uuid4())}
            ),
            client.post(
                _url(s2),
                json=_body(_answer(f"{s2}-rating", rating=5), _answer(f"{s2}-text", value="SECRET_NEW_FEEDBACK")),
                headers={**csrf, "Idempotency-Key": str(uuid4())},
            ),
        ):
            assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
            assert "SECRET_SURVEY_ANSWER" not in res.text and "SECRET_NEW_FEEDBACK" not in res.text
