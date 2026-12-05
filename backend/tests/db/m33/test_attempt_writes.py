"""M33 learner attempt writes on the real database: start, delivery, answers and submit with auto-scoring, negative
marking, `order` partial credit, deadlines, results masking, replays, answer-key secrecy, access and tenant isolation
(NEX-303, D98-D100)."""

import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m33.test_online_tests import (
    ATTEMPT_KEYS,
    GUARDIAN,
    OUTSIDER,
    PEER,
    RESPONSE_KEYS,
    ROHAN,
    SP_CLASS,
    SP_DRAFT,
    SP_RV,
    TEACHER_READ,
    _seed_people_and_spaces,
)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
BANK, POOL_BANK, RV_BANK = "m33-w-bank", "m33-w-pool", "m33-w-bank-rv"
SC, MC, ST, NUM, ORD, ESSAY, DRAFT_Q = (f"m33-w-q-{k}" for k in ("sc", "mc", "st", "num", "ord", "essay", "draft"))
P1, P2, P3, RV_Q = "m33-w-q-p1", "m33-w-q-p2", "m33-w-q-p3", "m33-w-q-rv"
T_MAIN, T_ESSAY, T_AC, T_POOL, T_SHORT = "m33-w-t-main", "m33-w-t-essay", "m33-w-t-ac", "m33-w-t-pool", "m33-w-t-short"
T_UNAPPROVED, T_SCHEDULED, T_FUTURE, T_DRAFT = "m33-w-t-unapp", "m33-w-t-sched", "m33-w-t-future", "m33-w-t-draft"
T_INDRAFT, T_NOSPACE, T_RV = "m33-w-t-indraft", "m33-w-t-nospace", "m33-w-t-rv"
SECRETS = (
    "SECRET_EXPLANATION",
    "SECRET_ACCEPT",
    '"correct"',
    "acceptedAnswers",
    "explanation",
    ":9.81",
)  # ':' so a timestamp like 19.817Z never matches
ITEM_KEYS = {"id", "kind", "stem", "language", "options", "maxPoints", "negativePoints"}
DELIVERY_KEYS = {"attempt", "deadlineAt", "sections", "answers"}


def uid(n: int) -> str:
    return f"{n:08x}-0303-4303-8303-{n:012x}"


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def answer(sel: list[str], txt: str | None = None, num: float | None = None, flagged: bool = False) -> dict[str, Any]:
    return {"selectedOptionIds": sel, "textAnswer": txt, "numericAnswer": num, "flagged": flagged}


def opts(*ids: str, correct: tuple[str, ...] = ()) -> str:
    return json.dumps([{"id": i, "text": f"Option {i}", "correct": i in correct} for i in ids])


def _seed(conn: Any) -> None:
    now = datetime.now(UTC)
    for bank, tenant, editor in (
        (BANK, "ten-ls", "rp-ls-arjun-staff"),
        (POOL_BANK, "ten-ls", "rp-ls-arjun-staff"),
        (RV_BANK, "ten-rv", "rp-rv-helen-staff"),
    ):
        conn.execute(
            text(
                "INSERT INTO question_banks (id, tenant_id, institution_id, code, name, subject_ids, "
                "editor_staff_profile_ids) VALUES (:id, :t, NULL, :id, 'Bank', '{}', :eds)"
            ),
            {"id": bank, "t": tenant, "eds": [editor]},
        )
    item_sql = text(
        "INSERT INTO question_items (id, tenant_id, bank_id, kind, stem, language, options, accepted_answers, "
        "numeric_answer, max_points, negative_points, difficulty, outcome_ids, qti_identifier, explanation, source, "
        "status, version, created_by_profile_id) VALUES (:id, :t, :b, :k, 'Stem', 'en-IN', CAST(:o AS jsonb), "
        "CAST(:acc AS jsonb), CAST(:num AS jsonb), :mp, :np, NULL, :outs, NULL, 'SECRET_EXPLANATION', 'manual', "
        ":st, 1, :by)"
    )
    no_opts, no_acc = "[]", "[]"
    rows: tuple[tuple[Any, ...], ...] = (
        (SC, BANK, "single_choice", opts("A", "B", correct=("A",)), no_acc, None, 4.0, 1.25, [], "approved"),
        (MC, BANK, "multiple_choice", opts("A", "B", "C", correct=("A", "B")), no_acc, None, 3.0, 0.75, [], "approved"),
        (
            ST,
            BANK,
            "short_text",
            no_opts,
            json.dumps(["SECRET_ACCEPT", "Photosynthesis"]),
            None,
            2.0,
            0.25,
            [],
            "approved",
        ),
        (
            NUM,
            BANK,
            "numeric",
            no_opts,
            no_acc,
            json.dumps({"value": 9.81, "tolerance": 0.05}),
            2.5,
            0.5,
            [],
            "approved",
        ),
        (ORD, BANK, "order", opts("m1", "m2", "m3"), no_acc, None, 2.5, 0, [], "approved"),
        (ESSAY, BANK, "essay", no_opts, no_acc, None, 5.0, 0, [], "approved"),
        (DRAFT_Q, BANK, "single_choice", opts("A", "B", correct=("B",)), no_acc, None, 1.0, 0, [], "draft"),
        (P1, POOL_BANK, "true_false", opts("T", "F", correct=("T",)), no_acc, None, 1.0, 0, ["o-1"], "approved"),
        (P2, POOL_BANK, "true_false", opts("T", "F", correct=("F",)), no_acc, None, 1.5, 0, ["o-1", "o-2"], "approved"),
        (P3, POOL_BANK, "true_false", opts("T", "F", correct=("T",)), no_acc, None, 1.0, 0, ["o-9"], "approved"),
    )
    for row in rows:
        iid, bank, kind, o, acc, num, mp, np, outs, st = row
        conn.execute(
            item_sql,
            {
                "id": iid,
                "t": "ten-ls",
                "b": bank,
                "k": kind,
                "o": o,
                "acc": acc,
                "num": num,
                "mp": mp,
                "np": np,
                "outs": outs,
                "st": st,
                "by": "rp-ls-arjun-staff",
            },
        )
    conn.execute(
        item_sql,
        {
            "id": RV_Q,
            "t": "ten-rv",
            "b": RV_BANK,
            "k": "true_false",
            "o": opts("T", "F", correct=("T",)),
            "acc": no_acc,
            "num": None,
            "mp": 1.0,
            "np": 0,
            "outs": [],
            "st": "approved",
            "by": "rp-rv-helen-staff",
        },
    )

    def fixed(*item_ids: str) -> str:
        return json.dumps([{"id": "s1", "title": "Section", "itemIds": list(item_ids), "pool": None}])

    def pool(count: int) -> str:
        spec = {"bankIds": [POOL_BANK], "outcomeIds": ["o-1", "o-2"], "itemCount": count}
        return json.dumps([{"id": "p1", "title": "Pool", "itemIds": [], "pool": spec}])

    test_sql = text(
        "INSERT INTO online_tests (id, tenant_id, course_space_id, assessment_id, title, mode, sections, "
        "time_limit_minutes, opens_at, closes_at, attempts_allowed, shuffle_options, show_results, pass_mark_bps, "
        "proctored, status) VALUES (:id, :t, :sp, NULL, 'Test', :mode, CAST(:sec AS jsonb), :tl, :op, :cl, :att, "
        ":shuf, :sr, NULL, false, :st)"
    )
    past, soon = now - timedelta(days=1), now + timedelta(days=1)
    for tid, tenant, sp, mode, sec, tl, op, att, shuf, sr, st in (
        (T_MAIN, "ten-ls", SP_CLASS, "graded", fixed(SC, MC, ST, NUM, ORD), 30, past, 2, True, "immediately", "open"),
        (T_ESSAY, "ten-ls", SP_CLASS, "graded", fixed(SC, ESSAY), None, past, 1, False, "immediately", "open"),
        (T_AC, "ten-ls", SP_CLASS, "graded", fixed(SC), 30, past, 1, False, "after_close", "open"),
        (T_POOL, "ten-ls", SP_CLASS, "adaptive", pool(2), 30, past, 1, False, "immediately", "open"),
        (T_SHORT, "ten-ls", SP_CLASS, "adaptive", pool(3), 30, past, 1, False, "immediately", "open"),
        (T_UNAPPROVED, "ten-ls", SP_CLASS, "graded", fixed(SC, DRAFT_Q), 30, past, 1, False, "immediately", "open"),
        (T_SCHEDULED, "ten-ls", SP_CLASS, "graded", fixed(SC), 30, past, 1, False, "immediately", "scheduled"),
        (
            T_FUTURE,
            "ten-ls",
            SP_CLASS,
            "graded",
            fixed(SC),
            30,
            now + timedelta(hours=1),
            1,
            False,
            "immediately",
            "open",
        ),
        (T_DRAFT, "ten-ls", SP_CLASS, "graded", fixed(SC), 30, past, 1, False, "immediately", "draft"),
        (T_INDRAFT, "ten-ls", SP_DRAFT, "graded", fixed(SC), 30, past, 1, False, "immediately", "open"),
        (T_NOSPACE, "ten-ls", None, "graded", fixed(SC), 30, past, 1, False, "immediately", "open"),
        (T_RV, "ten-rv", SP_RV, "graded", fixed(RV_Q), 30, past, 1, False, "immediately", "open"),
    ):
        conn.execute(
            test_sql,
            {
                "id": tid,
                "t": tenant,
                "sp": sp,
                "mode": mode,
                "sec": sec,
                "tl": tl,
                "op": op,
                "cl": soon,
                "att": att,
                "shuf": shuf,
                "sr": sr,
                "st": st,
            },
        )


@pytest.fixture
def m33w(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people_and_spaces(conn)
        _seed(conn)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            attempts = "SELECT id FROM test_attempts WHERE test_id LIKE 'm33-%'"
            conn.execute(text(f"DELETE FROM test_responses WHERE attempt_id IN ({attempts})"))  # noqa: S608
            for table, col, pat in (
                ("test_attempts", "test_id", "m33-%"),
                ("online_tests", "id", "m33-%"),
                ("question_items", "id", "m33-%"),
                ("question_banks", "id", "m33-%"),
                ("course_spaces", "id", "m33-%"),
                ("enrolments", "id", "m33-%"),
                ("learners", "id", "m33-%"),
                ("subject_offerings", "id", "m33-%"),
                ("class_groups", "id", "m33-%"),
                ("subjects", "id", "m33-%"),
                ("programs", "id", "m33-%"),
                ("idempotency_keys", "user_id", "usr-m33-%"),
                ("sessions", "user_id", "usr-m33-%"),
                ("role_assignments", "user_id", "usr-m33-%"),
                ("role_permissions", "role_id", "role-m33-%"),
                ("roles", "id", "role-m33-%"),
                ("users", "id", "usr-m33-%"),
                ("role_profiles", "id", "rp-m33-%"),
                ("people", "id", "per-m33-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
        engine.dispose()


class Learner:
    """Calls the four learner routes and keeps every body, so the answer-key scan sees all of them."""

    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.bodies: list[str] = []

    def _keep(self, res: Any) -> Any:
        self.bodies.append(res.text)
        return res

    def start(self, test_id: str, body: Any) -> Any:
        return self._keep(
            self.client.post(API + f"online-tests/{test_id}/attempts", json=body, headers=csrf(self.client))
        )

    def delivery(self, attempt_id: str) -> Any:
        return self._keep(self.client.get(API + f"attempts/{attempt_id}/delivery"))

    def put(self, attempt_id: str, item_id: str, body: Any, key: str | None) -> Any:
        url = API + f"attempts/{attempt_id}/responses/{item_id}"
        return self._keep(self.client.put(url, json=body, headers=csrf(self.client, key)))

    def submit(self, attempt_id: str, body: Any = None) -> Any:
        url = API + f"attempts/{attempt_id}/submit"
        if body is None:
            return self._keep(self.client.post(url, headers=csrf(self.client)))
        return self._keep(self.client.post(url, json=body, headers=csrf(self.client)))


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, target_type, changes FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


def check_delivery(body: dict[str, Any], attempt_id: str) -> None:
    assert set(body) == DELIVERY_KEYS and set(body["attempt"]) == ATTEMPT_KEYS
    assert body["attempt"]["id"] == attempt_id and body["deadlineAt"].endswith("Z")
    for section in body["sections"]:
        for item in section["items"]:
            assert set(item) == ITEM_KEYS and all(set(option) == {"id", "text"} for option in item["options"])
    for row in body["answers"]:
        assert set(row) == RESPONSE_KEYS


@pytest.mark.usefixtures("m33w")
def test_start_answer_submit_scoring_and_replays(client: TestClient, kc: FakeKeycloak, m33w: Engine) -> None:
    sign_in(client, kc, **ROHAN)
    me = Learner(client)
    # Start: 404 before the body for unknown, foreign, draft, draft-space and space-less tests; then 400; then 409s.
    for missing in ("missing", T_RV, T_DRAFT, T_INDRAFT, T_NOSPACE):
        assert me.start(missing, "not json").status_code == 404
    for bad in (None, {}, {"clientId": "nope"}, {"clientId": uid(1), "extra": 1}):
        res = me.start(T_MAIN, bad)
        assert res.status_code == 400 and res.json()["error"]["code"] == "invalid_request"
    for blocked in (T_SCHEDULED, T_FUTURE, T_SHORT, T_UNAPPROVED):
        assert me.start(blocked, {"clientId": uid(2)}).status_code == 409

    first = me.start(T_MAIN, {"clientId": uid(10)})
    assert first.status_code == 201, first.text
    body = first.json()
    att = body["attempt"]["id"]
    check_delivery(body, att)
    assert (body["attempt"]["status"], body["attempt"]["attemptNumber"], body["attempt"]["maxPoints"]) == (
        "in_progress",
        1,
        14.0,
    )
    assert body["attempt"]["clientId"] == uid(10) and body["answers"] == []
    items = body["sections"][0]["items"]
    assert [i["id"] for i in items] == [SC, MC, ST, NUM, ORD]
    assert next(i for i in items if i["id"] == SC)["negativePoints"] == 1.25
    assert sorted(o["id"] for o in next(i for i in items if i["id"] == ORD)["options"]) == ["m1", "m2", "m3"]
    started = datetime.fromisoformat(body["attempt"]["startedAt"])
    assert datetime.fromisoformat(body["deadlineAt"]) == started + timedelta(minutes=30)
    # Replay by clientId and delivery reads return the stored paper unchanged (same shuffle).
    replay = me.start(T_MAIN, {"clientId": uid(10)})
    assert replay.status_code == 200 and replay.json() == body
    assert me.delivery(att).json() == body == me.delivery(att).json()
    with m33w.connect() as conn:
        stored = conn.scalar(text("SELECT delivery FROM test_attempts WHERE id = :id"), {"id": att})
    assert stored == body["sections"]
    assert me.start(T_MAIN, {"clientId": uid(11)}).status_code == 409  # another attempt in progress

    # Answers: unknown item 404, missing key 400, invalid body / option 422 with paths only.
    assert me.put(att, "missing", answer(["A"]), "k-x").status_code == 404
    assert me.put(att, ESSAY, answer([]), "k-x").status_code == 404
    assert me.put(att, SC, answer(["A"]), None).status_code == 400
    private = "MY-PRIVATE-ANSWER"
    for bad_body, path in (
        (answer(["A", "A"], private), "selectedOptionIds"),
        ({**answer(["A"], private), "extra": 1}, ""),
        ({"selectedOptionIds": ["A"], "textAnswer": private}, "numericAnswer"),
        (answer(["A"], private + "\x00"), "textAnswer"),
        (answer(["A"], private, flagged="yes"), "flagged"),  # type: ignore[arg-type]
        (answer(["Z"], private), "selectedOptionIds"),
    ):
        res = me.put(att, SC, bad_body, "k-bad")
        assert res.status_code == 422, res.text
        assert path in [d["path"] for d in res.json()["error"]["details"]] and private not in res.text
    saved = {
        SC: me.put(att, SC, answer(["B"]), "k-sc"),
        MC: me.put(att, MC, answer(["B", "A"]), "k-mc"),
        ST: me.put(att, ST, answer([], "  photosynthesis "), "k-st"),
        NUM: me.put(att, NUM, answer([], None, 9.84), "k-num"),
        ORD: me.put(att, ORD, answer(["m1", "m3", "m2"], flagged=True), "k-ord"),
    }
    for item_id, res in saved.items():
        assert res.status_code == 200, res.text
        row = res.json()
        assert set(row) == RESPONSE_KEYS and row["itemId"] == item_id and row["attemptId"] == att
        assert (row["autoScore"], row["manualScore"], row["markedByStaffProfileId"]) == (None, None, None)
    short_answer = saved[ST].json()
    assert short_answer["textAnswer"] == "  photosynthesis "
    with m33w.begin() as conn:
        stored = conn.scalar(text("SELECT text_answer FROM test_responses WHERE id = :id"), {"id": short_answer["id"]})
        assert stored is not None and stored.startswith("v1:") and "photosynthesis" not in stored
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'k-st'"))
    assert me.put(att, ST, answer([], "  photosynthesis "), "k-st").json() == short_answer
    assert short_answer in me.delivery(att).json()["answers"]
    # Upsert keeps one row per item; replay inside 24 h (guard) and after it (stored request key) write nothing.
    first_sc = saved[SC].json()
    changed = me.put(att, SC, answer(["A"]), "k-sc2")
    assert changed.json()["id"] == first_sc["id"] and changed.json()["selectedOptionIds"] == ["A"]
    again = me.put(att, SC, answer(["A"]), "k-sc2")
    assert again.headers.get("Idempotent-Replay") == "true" and again.json() == changed.json()
    with m33w.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'k-sc2'"))
    assert me.put(att, SC, answer(["A"]), "k-sc2").json() == changed.json()
    me.put(att, SC, answer(["B"]), "k-sc3")
    assert [r["itemId"] for r in me.delivery(att).json()["answers"]] == [MC, ST, NUM, ORD, SC]

    # Submit: body must be empty or {}; scoring with negative marking and `order` partial credit.
    assert me.submit(att, {"x": 1}).status_code == 400
    done = me.submit(att, {})
    assert done.status_code == 200, done.text
    out = done.json()
    assert set(out) == ATTEMPT_KEYS and out["status"] == "submitted" and out["submittedAt"].endswith("Z")
    assert out["scorePoints"] == 7.08  # -1.25 + 3 + 2 + 2.5 + 0.83
    sign_in(client, kc, **TEACHER_READ)
    responses = {r["itemId"]: r for r in client.get(API + f"attempts/{att}/responses").json()["items"]}
    assert responses[ST]["textAnswer"] == short_answer["textAnswer"]
    scores = {item_id: response["autoScore"] for item_id, response in responses.items()}
    assert scores == {SC: -1.25, MC: 3.0, ST: 2.0, NUM: 2.5, ORD: 0.83}
    sign_in(client, kc, **ROHAN)
    assert me.submit(att).json() == out  # replay: learner view, no second write
    assert me.delivery(att).status_code == 404  # submitted attempts have no delivery
    assert me.put(att, SC, answer(["A"]), "k-late").status_code == 404

    # Second attempt: empty choice 0, partial multiple choice and wrong text / number lose their penalty, order right.
    second = me.start(T_MAIN, {"clientId": uid(12)})
    assert second.status_code == 201 and second.json()["attempt"]["attemptNumber"] == 2
    att2 = second.json()["attempt"]["id"]
    for item_id, body2 in (
        (SC, answer([])),
        (MC, answer(["A"])),
        (ST, answer([], "wrong")),
        (NUM, answer([], None, 9.0)),
        (ORD, answer(["m1", "m2", "m3"])),
    ):
        assert me.put(att2, item_id, body2, f"k2-{item_id}").status_code == 200
    assert me.submit(att2).json()["scorePoints"] == 1.0  # 0 - 0.75 - 0.25 - 0.5 + 2.5
    assert me.start(T_MAIN, {"clientId": uid(13)}).status_code == 409  # attempts used up

    # Audit: one row per write, field names only, answers sensitive, replays none.
    assert [a.action for a in audits(m33w, att)] == ["m33.attempt.started", "m33.attempt.submitted"]
    sc_audits = audits(m33w, first_sc["id"])
    assert [a.action for a in sc_audits] == ["m33.response.saved"] * 3
    assert {"field": "textAnswer", "sensitive": True} in sc_audits[0].changes
    dumped = json.dumps([a.changes for a in sc_audits])
    assert '"B"' not in dumped and "photosynthesis" not in dumped

    # Answer key never reaches the learner.
    for text_body in me.bodies:
        assert all(secret not in text_body for secret in SECRETS), text_body


@pytest.mark.usefixtures("m33w")
def test_pool_deadline_masking_and_access(client: TestClient, kc: FakeKeycloak, m33w: Engine) -> None:
    sign_in(client, kc, **ROHAN)
    me = Learner(client)
    # Pool draw: two approved items with an allowed outcome, stored and stable; no shuffle without the setting.
    drawn = me.start(T_POOL, {"clientId": uid(20)})
    assert drawn.status_code == 201
    pool_items = drawn.json()["sections"][0]["items"]
    assert sorted(i["id"] for i in pool_items) == [P1, P2] and drawn.json()["attempt"]["maxPoints"] == 2.5
    assert me.delivery(drawn.json()["attempt"]["id"]).json()["sections"] == drawn.json()["sections"]

    # Deadline: answers 409 at or after it, a stored-key replay still works, submit becomes auto_submitted.
    essay = me.start(T_ESSAY, {"clientId": uid(21)}).json()
    att = essay["attempt"]["id"]
    assert essay["deadlineAt"] == client.get(API + f"online-tests/{T_ESSAY}").json()["closesAt"]
    assert me.put(att, SC, answer(["A"]), "k-e-sc").status_code == 200
    long_text = "An essay answer"
    assert me.put(att, ESSAY, answer([], long_text), "k-e-es").status_code == 200
    with m33w.begin() as conn:
        conn.execute(
            text(
                "UPDATE test_attempts SET started_at = now() - interval '2 hours', "
                "deadline_at = now() - interval '1 hour' WHERE id = :id"
            ),
            {"id": att},
        )
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'k-e-sc'"))
    assert me.put(att, SC, answer(["B"]), "k-e-new").status_code == 409
    assert me.put(att, SC, answer(["A"]), "k-e-sc").status_code == 200
    late = me.submit(att).json()
    assert (late["status"], late["scorePoints"]) == ("auto_submitted", None)  # essay needs a person
    sign_in(client, kc, **TEACHER_READ)
    marked = {r["itemId"]: r["autoScore"] for r in client.get(API + f"attempts/{att}/responses").json()["items"]}
    assert marked == {SC: 4.0, ESSAY: None}

    # Results after close: no score at submit, learner reads stay masked, the teacher sees the auto score.
    sign_in(client, kc, **ROHAN)
    ac = me.start(T_AC, {"clientId": uid(22)}).json()["attempt"]["id"]
    me.put(ac, SC, answer(["A"]), "k-ac")
    assert me.submit(ac).json()["scorePoints"] is None
    assert client.get(API + f"attempts/{ac}/responses").json()["items"][0]["autoScore"] is None
    sign_in(client, kc, **TEACHER_READ)
    assert client.get(API + f"attempts/{ac}/responses").json()["items"][0]["autoScore"] == 4.0

    # Other learners, staff and guardians cannot use the learner routes.
    sign_in(client, kc, **PEER)
    other = Learner(client)
    pool_att = drawn.json()["attempt"]["id"]
    assert other.delivery(pool_att).status_code == 404
    assert other.put(pool_att, P1, answer(["T"]), "k-peer").status_code == 404
    assert other.submit(pool_att).status_code == 404
    sign_in(client, kc, **OUTSIDER)
    assert Learner(client).start(T_MAIN, {"clientId": uid(23)}).status_code == 404
    for staff in ({}, TEACHER_READ):
        sign_in(client, kc, **staff)
        assert Learner(client).start(T_MAIN, {"clientId": uid(24)}).status_code == 404
        assert Learner(client).delivery(pool_att).status_code == 404
    sign_in(client, kc, **GUARDIAN)
    assert Learner(client).start(T_MAIN, "not json").status_code == 403
    for text_body in me.bodies:
        assert all(secret not in text_body for secret in SECRETS), text_body


def test_module_switch_precedes_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M33'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        headers = {**csrf(client), "Content-Type": "application/json"}
        for method, path in (
            ("POST", "online-tests/any/attempts"),
            ("GET", "attempts/any/delivery"),
            ("PUT", "attempts/any/responses/any"),
            ("POST", "attempts/any/submit"),
        ):
            res = client.request(method, API + path, content="{", headers=headers)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("m33w")
def test_db_keeps_the_paper_and_grants(m33w: Engine) -> None:
    insert = text(
        "INSERT INTO test_attempts (id, tenant_id, test_id, learner_id, attempt_number, status, started_at, "
        "submitted_at, score_points, max_points, client_id, device_id, delivery, deadline_at) VALUES ('m33-w-bad', "
        "'ten-ls', :t, 'm33-l-rohan', 9, 'in_progress', now(), NULL, NULL, 4, :c, NULL, CAST(:d AS jsonb), :dl)"
    )
    item = {"id": SC, "kind": "single_choice", "stem": "S", "language": "en-IN", "maxPoints": 4, "negativePoints": 0}
    leak = [{"id": "s1", "title": "S", "items": [{**item, "options": [{"id": "A", "text": "A", "correct": True}]}]}]
    soon = datetime.now(UTC) + timedelta(hours=1)
    for delivery, deadline, check in ((None, None, "delivery_valid"), (json.dumps(leak), soon, "delivery_no_key")):
        with pytest.raises(IntegrityError, match=check), m33w.begin() as conn:
            conn.execute(insert, {"t": T_MAIN, "c": uid(30), "d": delivery, "dl": deadline})
    with m33w.connect() as conn:
        for table in ("test_attempts", "test_responses"):
            privs = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), "
                    "has_table_privilege('nexus_app', :n, 'INSERT'), "
                    "has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": table},
            ).one()
            assert tuple(privs) == (True, True, True, False)
