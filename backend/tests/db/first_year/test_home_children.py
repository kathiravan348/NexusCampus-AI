"""What waits and the first figures per child (NEX-857): family rule only, no other child, nothing during setup."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import Body, School, provision, set_up
from tests.db.first_year.test_year import admit
from tests.db.m18.test_fees import csrf
from tests.fake_keycloak import FakeKeycloak

DAY = timedelta(days=1)
LINES = '[{"feeHeadId": "h", "description": "Fee", "amount": 100, "discount": 0, "tax": 0}]'


def add(conn: Connection, table: str, **row: Any) -> None:
    marks = ", ".join("CAST(:lines AS jsonb)" if key == "lines" else f":{key}" for key in row)
    names = ", ".join(f'"{key}"' for key in row)
    conn.execute(text(f"INSERT INTO {table} ({names}) VALUES ({marks})"), row)  # noqa: S608 - fixed test names


def fill(conn: Connection, s: School, ids: dict[str, str]) -> None:
    now = datetime.now(UTC)
    zone = ZoneInfo(str(conn.scalar(text("SELECT time_zone FROM institutions WHERE id = :i"), {"i": s.id})))
    currency = conn.scalar(text("SELECT currency FROM institutions WHERE id = :i"), {"i": s.id})
    today = now.astimezone(zone).date()
    ten: Body = {"tenant_id": s.tenant}
    invoices = (("a", -1, 0, "issued"), ("a", 0, 40, "part_paid"), ("a", -9, 100, "paid"), ("b", 5, 0, "issued"))
    for n, (who, due, paid, status) in enumerate(invoices):
        row: Body = {**ten, "id": f"ch-i{n}", "learner_id": ids[who], "invoice_number": f"I{n}", "currency": currency}
        row |= {"issued_on": today - 20 * DAY, "due_on": today + due * DAY, "total": 100, "paid": paid}
        add(conn, "fee_invoices", **row, status=status, lines=LINES)
    for n, (status, back) in enumerate((("present", 1), ("absent", 2), ("late", 3), ("absent", 40))):
        day: Body = {
            **ten,
            "id": f"ch-s{n}",
            "date": today - back * DAY,
            "class_group_id": ids["class"],
            "mode": "daily",
        }
        add(conn, "attendance_sessions", **day, institution_id=s.id, status="submitted", submitted_at=now)
        mark: Body = {**ten, "id": f"ch-m{n}", "session_id": f"ch-s{n}", "status": status, "method": "manual"}
        add(conn, "attendance_marks", **mark, learner_id=ids["a"], minutes_late=5 if status == "late" else None)
    space: Body = {**ten, "id": "ch-c", "institution_id": s.id, "kind": "course", "code": "C", "title": "C"}
    space |= {"class_group_ids": [ids["class"]], "staff_profile_ids": [ids["head"]], "academic_year_id": ids["year"]}
    add(conn, "course_spaces", **space, status="published", self_enrol=False)
    tasks: tuple[tuple[str, int, int | None, str], ...] = (
        ("late", -1, None, "published"),
        ("soon", 3, None, "published"),
        ("done", 3, None, "published"),
    )
    tasks += (("shut", -2, -1, "published"), ("far", 40, None, "published"), ("draft", 3, None, "draft"))
    for name, due, until, status in tasks:
        task: Body = {**ten, "id": f"ch-w-{name}", "course_space_id": "ch-c", "title": "W", "instructions": "I"}
        task |= {"outcome_ids": [], "submission_kinds": ["link"], "open_at": now - 9 * DAY, "due_at": now + due * DAY}
        task |= {"late_until": now + until * DAY if until else None, "group_work": False, "status": status}
        add(conn, "assignments", **task, originality_check=False, created_by_staff_profile_id=ids["head"])
    trips = (("ask", "open_for_consent", 9), ("plan", "planning", 9), ("past", "open_for_consent", -9))
    for name, status, days in trips:
        trip: Body = {**ten, "id": f"ch-t-{name}", "campus_id": ids["campus"], "title": "Zoo", "status": status}
        trip |= {"leader_staff_profile_id": ids["head"], "current_version": 1, "created_at": now, "updated_at": now}
        add(conn, "trips", **trip)
        plan: Body = {**ten, "id": f"ch-v-{name}", "trip_id": f"ch-t-{name}", "version": 1, "destination": "Zoo"}
        plan |= {"departs_at": now + days * DAY, "returns_at": now + days * DAY + timedelta(hours=5)}
        plan |= {
            "lines": '[{"at": "2027-01-01T09:00:00Z", "place": "Zoo", "activity": "Visit"}]',
            "overnight": False,
            "cost_per_learner": 0,
            "currency": currency,
            "created_at": now,
        }
        names = ", ".join("itinerary" if key == "lines" else key for key in plan)
        marks = ", ".join("CAST(:lines AS jsonb)" if key == "lines" else f":{key}" for key in plan)
        conn.execute(text(f"INSERT INTO trip_versions ({names}) VALUES ({marks})"), plan)  # noqa: S608
        for position, who in enumerate("ab"):
            add(conn, "trip_learners", trip_id=f"ch-t-{name}", learner_id=ids[who], position=position, **ten)
    row = conn.execute(text("SELECT person_id FROM learners WHERE id = :a"), {"a": ids["a"]}).scalar_one()
    leave: Body = {**ten, "id": "ch-l", "learner_id": ids["a"], "requested_by_person_id": row, "status": "pending"}
    leave |= {"from": today + DAY, "to": today + DAY, "reason": "v1:1:QUJD:QUJD"}
    names, marks = ", ".join(f'"{key}"' for key in leave), ", ".join(f":{key}" for key in leave)
    conn.execute(text(f"INSERT INTO leave_requests ({names}) VALUES ({marks})"), leave)  # noqa: S608
    hand_in: Body = {**ten, "id": "ch-h", "assignment_id": "ch-w-done", "learner_id": ids["b"], "group_learner_ids": []}
    hand_in |= {"attempt": 1, "status": "submitted", "link_url": "https://example.com/w", "submitted_at": now}
    hand_in |= {"client_id": "0b8f7a52-6c1e-4a7d-9b3e-2f5d8c1a4e60", "lines": "[]"}
    names = ", ".join("files" if key == "lines" else key for key in hand_in)
    marks = ", ".join("CAST(:lines AS jsonb)" if key == "lines" else f":{key}" for key in hand_in)
    conn.execute(text(f"INSERT INTO assignment_submissions ({names}) VALUES ({marks})"), hand_in)  # noqa: S608


def children(client: TestClient) -> dict[str, dict[str, Any]]:
    found = client.get("/api/v1/me/children")
    assert found.status_code == 200, found.text
    return {row["learnerId"]: row for row in found.json()["children"]}


def waiting(child: dict[str, Any]) -> dict[str, tuple[int, int]]:
    return {row["code"]: (row["count"], row["late"]) for row in child["waiting"]}


def figures(child: dict[str, Any]) -> dict[str, float]:
    return {row["code"]: round(row["value"], 1) for row in child["figures"]}


def test_each_child_of_the_family(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    engine = create_engine(test_db.owner_url)
    live = text("UPDATE institutions SET live_at = CASE WHEN :on THEN now() END WHERE id = :i")
    with engine.begin() as conn:
        conn.execute(live, {"on": True, "i": s.id})
        person = {"b": ids["b"], "e": s.mail("bina")}
        conn.execute(
            text("UPDATE people SET email = :e WHERE id = (SELECT person_id FROM learners WHERE id = :b)"), person
        )
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
                "FROM unnest(ARRAY['M30','M32','M66']) m "
                "ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
            ),
            {"t": s.tenant},
        )
        fill(conn, s, ids)
    roles = {row["name"]: row["id"] for row in s.items("roles") if row["system"]}
    link = s.items("guardian-relationships")[0]
    bina = next(row["personId"] for row in s.items("learners") if row["id"] == ids["b"])
    for person_id, name, mail, role in (
        (link["guardianPersonId"], "Leela Das", "leela", "Guardian"),
        (bina, "Bina Roy", "bina", "Learner"),
    ):
        own = {"scope": {"kind": "own", "targetId": None}, "staffProfile": None, "roleId": roles[role]}
        s.post("users/invite", {"personId": person_id, "legalName": name, "email": s.mail(mail), **own})
    assert children(client) == {}  # the head is staff

    s.enter("leela")
    mine = children(client)
    assert list(mine) == [ids["a"]]
    child = mine[ids["a"]]
    assert waiting(child) == {"feesDue": (2, 1), "tripConsents": (1, 0), "leaveWaiting": (1, 0)}
    assert child["checked"] == ["feesDue", "tripConsents", "leaveWaiting"]  # work is the learner's own page
    assert figures(child) == {"childAttendance": 66.7, "feesOpen": 160}

    consent: Body = {
        "tripId": "ch-t-ask",
        "learnerId": ids["a"],
        "decision": "given",
        "signatureMethod": "portal_click",
    }
    headers = {**csrf(client), "Idempotency-Key": str(uuid4())}
    consent |= {"guardianPersonId": None, "paperFileId": None}
    body = {**consent, "medicalNoteShared": False, "tripVersion": 1}
    signed = client.post("/api/v1/trip-consents", json=body, headers=headers)
    assert signed.status_code == 201, signed.text
    assert "tripConsents" not in waiting(children(client)[ids["a"]])

    s.enter("bina")
    mine = children(client)
    assert list(mine) == [ids["b"]]
    # A minor learner may not sign; the work that is closed, far away, a draft or handed in does not wait.
    assert waiting(mine[ids["b"]]) == {"assignmentsDue": (2, 1), "feesDue": (1, 0)}
    assert figures(mine[ids["b"]]) == {"feesOpen": 100}

    off = text("UPDATE entitlements SET enabled = false WHERE tenant_id = :t AND module_id = 'M66'")
    with engine.begin() as conn:
        conn.execute(off, {"t": s.tenant})
    s.enter("leela")
    assert children(client)[ids["a"]]["checked"] == ["feesDue", "leaveWaiting"]
    with engine.begin() as conn:
        conn.execute(live, {"on": False, "i": s.id})
    assert children(client) == {}  # an institution in setup shows its families nothing
    with engine.begin() as conn:
        conn.execute(live, {"on": True, "i": s.id})
        conn.execute(text("UPDATE guardian_relationships SET effective_to = current_date - 2"))
    assert ids["a"] not in children(client)  # a former guardian
    engine.dispose()
