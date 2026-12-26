"""The dashboards of the core modules (NEX-860) at the places of a right, in a school set up from nothing."""

from datetime import timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from nexus.modules.m28.module_figures import DASHBOARDS
from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.db.stage7 import insert
from tests.fake_keycloak import FakeKeycloak

CORE = ("M12", "M13", "M17", "M18", "M20", "M21")
READS = sorted({figure.right for code in CORE for figure in DASHBOARDS[code].figures})


def shown(client: TestClient, module: str) -> dict[str, Any]:
    answer = client.get(f"/api/v1/module-figures/{module}")
    assert answer.status_code == 200, answer.text
    return {row["code"]: row["value"] for row in answer.json()["figures"]}


def fill(test_db: DbUrls, s: School, ids: dict[str, str]) -> None:
    """Today: one enquiry, an open register, two assessments, and two papers of which one has a seat."""
    ten = {"tenant_id": s.tenant}
    place = {**ten, "institution_id": s.id}
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        enquiry = {"source": "website", "contact_name": "A", "learner_name": "B", "status": "new"}
        contact = {"contact_email": "a@example.com", "campus_id": ids["campus"]}
        insert(conn, "enquiries", id="mf-enq", **enquiry, **contact, **place)
        session = {"mode": "daily", "date": TODAY, "class_group_id": ids["class"], "status": "open"}
        insert(conn, "attendance_sessions", id="mf-ses", **session, **place)
        for name, day in (("mf-due", TODAY + timedelta(days=2)), ("mf-late", TODAY - timedelta(days=2))):
            work = {"name": name, "kind": "test", "max_marks": 10, "weight_percent": 10, "status": "open"}
            insert(conn, "assessments", id=name, subject_offering_id=ids["offering"], due_on=day, **work, **ten)
        insert(conn, "rooms", id="mf-room", code="R9", name="Room", kind="classroom", active=True, **place)
        exam = {"academic_year_id": ids["year"], "starts_on": TODAY, "ends_on": TODAY, "status": "scheduled"}
        insert(conn, "exams", id="mf-exam", name="Term exam", **exam, **place)
        for name, start, end in (("mf-p1", "09:00", "10:00"), ("mf-p2", "11:00", "12:00")):
            conn.execute(
                text(
                    'INSERT INTO exam_papers (id, tenant_id, exam_id, subject_offering_id, date, start, "end", '
                    "room_ids, max_marks) VALUES (:i, :t, 'mf-exam', :o, :d, :a, :b, ARRAY['mf-room'], 50)"
                ),
                {"i": name, "t": s.tenant, "o": ids["offering"], "d": TODAY, "a": start, "b": end},
            )
        seat = {"exam_paper_id": "mf-p1", "learner_id": ids["a"], "room_id": "mf-room", "seat_label": "A1"}
        insert(conn, "seat_assignments", id=f"mf-{uuid4().hex[:8]}", **seat, **ten)
    engine.dispose()


def test_core_dashboards_follow_the_place(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    assert client.get("/api/v1/module-figures/M12").status_code == 401
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["institution", "campus"]
    role = s.post("roles", {"name": "Look", "permissions": READS, "allowedScopeKinds": kinds})["id"]
    fees = s.post("roles", {"name": "Fees", "permissions": ["m18.fees.read"], "allowedScopeKinds": kinds})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    reader(s, "north", "campus", north, role)
    reader(s, "fees", "campus", ids["campus"], fees)
    fill(test_db, s, ids)

    s.enter("main")
    found = {code: shown(client, code) for code in CORE}
    listed = client.get("/api/v1/learners").json()["items"]
    assert found["M13"]["learnersEnrolled"] == len(listed) == 2
    assert found["M13"]["learnersNoClass"] == 0
    assert found["M12"] == {"applications": 0, "enquiriesOpen": 1, "offersOpen": 0}
    assert found["M17"]["registersOpen"] == 1
    assert set(found["M18"]) == {"feesToday", "feesMonth", "feesOverdue", "feesWeek"}
    assert found["M20"] == {"assessmentsDue": 1, "marksWaiting": 1}
    assert found["M21"] == {"papersSoon": 2, "papersNoSeats": 1}

    s.enter("north")
    for code in CORE:
        assert not any(shown(client, code).values()), code

    s.enter("fees")
    assert set(shown(client, "M18")) == {"feesToday", "feesMonth", "feesOverdue", "feesWeek"}
    assert shown(client, "M12") == shown(client, "M13") == {}
    # Neither health nor an unknown module says more than one that is empty.
    assert shown(client, "M61") == shown(client, "M99") == {}
    assert client.get("/api/v1/module-figures/fees").status_code == 400
