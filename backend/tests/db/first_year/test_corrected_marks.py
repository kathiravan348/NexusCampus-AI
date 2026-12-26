"""A corrected attendance mark counts once, with its last value, wherever marks are counted (NEX-858)."""

from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from nexus.modules.m60.pickup import _ROWS
from nexus.modules.m73.figures import RATES
from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, Body, School, provision, set_up
from tests.db.first_year.test_year import admit, daily_life
from tests.db.m28.test_figures import home_of
from tests.db.stage7 import insert
from tests.fake_keycloak import FakeKeycloak


def test_the_last_mark_counts(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    daily_life(s, ids)  # learner b is marked absent, then corrected to present
    kpis = {row["code"]: row["value"] for row in client.get("/api/v1/dashboards/kpis").json()}
    assert kpis["attendance"] == 100
    assert home_of(client, "leader")["attendance"]["value"] == 100

    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        span = {"from": TODAY - timedelta(days=60), "to": TODAY}
        rate = conn.execute(text(RATES["attendance_rate"]), span).mappings().one()
        assert (rate["people"], rate["top"], rate["bottom"]) == (2, 2, 2)

        # Today learner b came through the gate, was marked present by mistake and then absent.
        ten = {"tenant_id": s.tenant}
        today = conn.scalar(
            text("SELECT (now() AT TIME ZONE time_zone)::date FROM institutions WHERE id = :i"), {"i": s.id}
        )
        session = {"class_group_id": ids["class"], "date": today, "mode": "daily", "status": "submitted"}
        done = {"institution_id": s.id, "submitted_at": today}
        insert(conn, "attendance_sessions", id="cm-s", **session, **done, **ten)
        entry: Body = {"gate_id": "gate-1", "direction": "in", "subject_kind": "learner", "method": "manual"}
        entry |= {"campus_id": ids["campus"], "recorded_by_staff_profile_id": ids["head"], "client_id": uuid4()}
        profile = conn.scalar(text("SELECT role_profile_id FROM learners WHERE id = :b"), {"b": ids["b"]})
        at = conn.scalar(text("SELECT now()"))
        insert(conn, "gate_log_entries", id="cm-g", at=at, subject_ref_id=profile, **entry, **ten)

        def missing() -> bool:
            return bool(conn.execute(_ROWS, {"learners": [ids["b"]]}).mappings().one()["missing_class"])

        assert missing()
        for name, status, expected in (("cm-1", "present", False), ("cm-2", "absent", True)):
            mark = {"session_id": "cm-s", "learner_id": ids["b"], "status": status, "method": "manual"}
            insert(conn, "attendance_marks", id=name, **mark, **ten)
            assert missing() is expected, status
    engine.dispose()
