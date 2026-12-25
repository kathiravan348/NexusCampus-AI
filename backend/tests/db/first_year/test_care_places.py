"""Health, safeguarding, inclusion and early warning only at the places of the reader's own right (NEX-881)."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.vault import key_name
from tests.db.conftest import DbUrls
from tests.db.first_year.school import START, TODAY, Body, School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_staff_lists import move
from tests.db.first_year.test_year import admit, school_day
from tests.fake_keycloak import FakeKeycloak

RIGHTS = ["m61.health.read", "m61.health.record", "m61.medication.administer", "m62.behaviour.read"]
RIGHTS += ["m62.behaviour.record", "m62.counselling.manage", "m62.safeguarding.manage", "m38.plan.read"]
RIGHTS += ["m38.plan.manage", "m46.risk.read", "m46.intervention.manage"]
CAMPUS = ("clinic-visits", "health-incidents")
HEALTH = (*CAMPUS, "allergies", "immunisations", "medication-orders", "medication-administrations")
WELLBEING = ("behaviour-points", "behaviour-incidents", "counselling-sessions", "safeguarding-cases", "risk-signals")
LISTS = (*HEALTH, *WELLBEING, "support-plans", "risk-scores", "engagement", "interventions")
#: Lists that take a learner as a filter.
FILTERED = tuple(path for path in LISTS if path not in ("clinic-visits", "medication-administrations", "risk-signals"))


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def bodies(ids: dict[str, str], learner: str, campus: str) -> dict[str, Body]:
    """What a member of staff may write about `learner`."""
    device: Body = {"clientId": str(uuid4()), "deviceId": None}
    allergy: Body = {"allergen": "Nuts", "allergenTags": ["peanuts"], "severity": "severe", "reaction": "Rash"}
    allergy |= {"emergencyPlanFileId": None}
    shot: Body = {"vaccine": "MMR", "doseNumber": 1, "givenOn": str(TODAY - timedelta(days=9)), "source": "clinic"}
    fall: Body = {"campusId": campus, "occurredAt": now(), "place": "Yard", "description": "Fell", "injury": "none"}
    fall |= {"emergencyEventId": None, "clinicVisitId": None, "guardianNotifiedAt": None}
    point: Body = {"kind": "positive", "category": "Helping", "points": 5, "awardedAt": now(), "note": None}
    fight: Body = {"learnerIds": [learner], "occurredAt": now(), "place": "Hall", "severity": "low"}
    talk: Body = {"startsAt": now(), "durationMinutes": 30, "mode": "phone", "notes": "Talk", "followUpOn": None}
    help_: Body = {"riskScoreId": None, "kind": "tutoring", "title": "Extra help", "plan": "", "reviewOn": None}
    return {
        "allergies": {"learnerId": learner, **allergy},
        "immunisations": {"learnerId": learner, **shot, "evidenceFileId": None},
        "health-incidents": {"learnerId": learner, **fall},
        "behaviour-points": {"learnerId": learner, **point, **device},
        "behaviour-incidents": {**fight, "narrative": "Argument", "actionTaken": None, "guardianNotifiedAt": None},
        "counselling-sessions": {"learnerId": learner, **talk},
        "safeguarding-cases": {
            "learnerId": learner, "category": "other", "level": "concern", "externalReferenceLast4": None,
        },
        "interventions": {
            "learnerId": learner, **help_, "ownerStaffProfileId": ids["head"], "startOn": str(TODAY),
        },
    }  # fmt: skip


def switch_on(engine: Engine, tenant: str) -> None:
    statement = (
        "INSERT INTO entitlements (tenant_id, module_id, enabled, source) VALUES (:t, :m, true, 'plan') "
        "ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
    )
    with engine.begin() as conn:
        for module in ("M38", "M46", "M61", "M62"):
            conn.execute(text(statement), {"t": tenant, "m": module})


def write(s: School, path: str, body: Any, *codes: int, method: str = "POST") -> dict[str, Any]:
    headers = {"Idempotency-Key": str(uuid4()), "X-CSRF-Token": s.client.cookies.get("nexus_csrf") or ""}
    done = s.client.request(method, f"/api/v1/{path}", json=body, headers=headers)
    assert done.status_code in codes, f"{path}: {done.status_code} {done.text}"
    return dict(done.json())


def records(s: School, ids: dict[str, str], engine: Engine) -> dict[str, str]:
    """One of each record for learner a; the behaviour incident names a and b."""
    todo = bodies(ids, ids["a"], ids["campus"])
    todo["behaviour-incidents"]["learnerIds"] = [ids["a"], ids["b"]]
    made = {path: write(s, path, body, 201)["id"] for path, body in todo.items()}
    cipher, tenant = cast(FastAPI, s.client.app).state.field_cipher, s.tenant

    def seal(field: str, value: str) -> str:
        return str(asyncio.run(cipher.encrypt(key_name(tenant, "field_health"), field, value)))

    base = {"t": tenant, "l": ids["a"], "s": ids["head"], "at": datetime.now(UTC) - timedelta(minutes=1)}
    rows: tuple[tuple[str, dict[str, Any]], ...] = (
        (
            "INSERT INTO health_files (id, tenant_id, purpose, learner_id, content_type, size_bytes, sha256, "
            "object_key, uploaded_by_staff_profile_id, completed_at) VALUES ('file-881', :t, 'medication_consent', "
            ":l, 'application/pdf', 1, repeat('a', 64), 'file-881', :s, :at)",
            {},
        ),
        (
            "INSERT INTO medication_orders (id, tenant_id, learner_id, name, dose, route, schedule, instructions, "
            "starts_on, ends_on, consent_file_id, stored_at, created_by_staff_profile_id, created_at, updated_at) "
            "VALUES ('order-881', :t, :l, :name, :dose, 'oral', 'daily', :how, :d, NULL, 'file-881', :store, :s, "
            ":at, :at)",
            {
                "name": seal("medication_orders.name", "Syrup"),
                "dose": seal("medication_orders.dose", "5 ml"),
                "store": seal("medication_orders.stored_at", "Clinic"),
                "how": seal("medication_orders.instructions", "After food"),
                "d": START,
            },
        ),
        (
            "INSERT INTO risk_signals (id, tenant_id, learner_id, ai_generated, level, reasons, decision, created_at) "
            "VALUES ('signal-881', :t, :l, true, 'watch', :v, 'pending', :at)",
            {"v": seal("risk_signals.reasons", json.dumps(["Absent often"]))},
        ),
        (
            "INSERT INTO risk_signal_settings (tenant_id, enabled, pia_file_id, changed_by_staff_profile_id, "
            "changed_at) VALUES (:t, true, 'pia-881', :s, :at)",
            {},
        ),
        (
            "INSERT INTO support_plans (id, tenant_id, learner_id, kind, status, start_on, review_on, end_on, "
            "coordinator_staff_profile_id, team_staff_profile_ids, guardian, guardian_responded_on, strengths, "
            "needs_summary, created_at, updated_at) VALUES ('plan-881', :t, :l, 'iep', 'active', :d, :e, NULL, :s, "
            "ARRAY[CAST(:s AS varchar)], 'invited', NULL, '', '', :at, :at)",
            {"d": START, "e": TODAY},
        ),
        (
            "INSERT INTO risk_scores (id, tenant_id, learner_id, ai_generated, tier, model_version, score_bps, level, "
            "factors, computed_at, valid_until, status) VALUES ('score-881', :t, :l, true, 'balanced', 'v1', 7200, "
            "'high', CAST(:f AS jsonb), :at, :u, 'open')",
            {
                "f": json.dumps(
                    [
                        {
                            "code": "attendance_drop",
                            "weightBps": 4000,
                            "detail": "Attendance fell to 70%",
                            "sourceModule": "M17",
                        }
                    ]
                ),
                "u": datetime.now(UTC) + timedelta(days=9),
            },
        ),
        (
            "INSERT INTO engagement_snapshots (id, tenant_id, learner_id, course_space_id, period_start, period_end, "
            "logins, active_minutes, items_completed, submissions_on_time, submissions_late, submissions_missing, "
            "attendance_bps, average_score_bps, computed_at) VALUES ('snap-881', :t, :l, NULL, :d, :e, 1, 1, 1, 1, 1, "
            "1, 9000, 6400, :at)",
            {"d": START, "e": TODAY - timedelta(days=1)},
        ),
    )
    with engine.begin() as conn:
        for statement, values in rows:
            conn.execute(text(statement), {**base, **values})
    dose: Body = {"orderId": "order-881", "givenAt": now(), "outcome": "given", "note": None}
    made["dose"] = write(s, "medication-administrations", {**dose, "clientId": str(uuid4()), "deviceId": None}, 201)[
        "id"
    ]
    patient = next(row for row in s.items("learners") if row["id"] == ids["a"])["roleProfileId"]
    visit: Body = {"campusId": ids["campus"], "patientKind": "learner", "patientRefId": patient, "arrivedAt": now()}
    visit |= {"complaint": "Headache", "clientId": str(uuid4()), "deviceId": None}
    made["clinic-visits"] = write(s, "clinic-visits", visit, 201)["id"]
    return made


def places(s: School, ids: dict[str, str], *rights: str) -> str:
    """Four readers with the same rights: at the campus, at another campus, for the class and for another class."""
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = str(s.post("campuses", campus)["id"])
    role = s.post("roles", {"name": "Care", "permissions": list(rights), "allowedScopeKinds": ["campus", "class"]})
    for name, kind, target in (
        ("main", "campus", ids["campus"]),
        ("north", "campus", north),
        ("class", "class", ids["class"]),
        ("other", "class", ids["target"]),
    ):
        reader(s, name, kind, target, role["id"])
    return north


def test_care_records_follow_the_place(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    engine = create_engine(test_db.owner_url)
    switch_on(engine, s.tenant)
    made = records(s, ids, engine)
    north = places(s, ids, *RIGHTS)
    one = [f"{path}/{made[path]}" for path in ("clinic-visits", "health-incidents", "behaviour-incidents")]
    one += [f"safeguarding-cases/{made['safeguarding-cases']}", "support-plans/plan-881", "risk-scores/score-881"]
    one += [f"safeguarding-cases/{made['safeguarding-cases']}/chronology"]

    def seen(who: str) -> dict[str, int]:
        s.enter(who)
        return {path: len(s.items(path)) for path in LISTS}

    changes: dict[str, tuple[str, Body]] = {
        f"allergies/{made['allergies']}": (
            "PATCH",
            {k: v for k, v in bodies(ids, "", "")["allergies"].items() if k != "learnerId"},
        ),
        "medication-orders/order-881/end": ("POST", {"endsOn": str(TODAY)}),
        f"safeguarding-cases/{made['safeguarding-cases']}": ("PATCH", {"level": "referral"}),
        f"safeguarding-cases/{made['safeguarding-cases']}/chronology": (
            "POST",
            {"at": now(), "kind": "action", "text": "Called home"},
        ),
        "risk-signals/signal-881/decide": ("POST", {"decision": "dismissed"}),
        "risk-scores/score-881/review": ("POST", {"status": "confirmed", "reviewNote": None}),
        f"interventions/{made['interventions']}": (
            "PATCH",
            {"status": "in_progress", "reviewOn": None, "outcome": None},
        ),
    }
    for who in ("north", "other"):
        assert not any(seen(who).values()), who
        for path in one:
            assert client.get(f"/api/v1/{path}").status_code == 404, f"{who} {path}"
        for path in FILTERED:
            assert client.get(f"/api/v1/{path}", params={"learnerId": ids["a"]}).status_code == 404, f"{who} {path}"
        assert client.get("/api/v1/medication-administrations", params={"orderId": "order-881"}).status_code == 404
        for path, (method, body) in changes.items():
            write(s, path, body, 404, method=method)
        for path, body in bodies(ids, ids["a"], north).items():
            write(s, path, body, 404, 422)
        close: Body = {"leftAt": now(), "assessment": None, "outcome": "rested", "guardianNotifiedAt": None}
        write(s, f"clinic-visits/{made['clinic-visits']}/close", close, 404)
        case = bodies(ids, ids["a"], north)["safeguarding-cases"]
        write(s, f"behaviour-incidents/{made['behaviour-incidents']}/escalate", case, 404)

    everything = dict.fromkeys(LISTS, 1)
    for who in ("main", "class"):
        assert seen(who) == everything, who
        for path in one:
            assert client.get(f"/api/v1/{path}").status_code == 200, f"{who} {path}"
    # A class reader works with the learners of the class; an incident needs the campus.
    for path, body in bodies(ids, ids["a"], ids["campus"]).items():
        write(s, path, body, 422 if path == "health-incidents" else 201)
    s.enter("main")
    for path, (method, body) in changes.items():
        write(s, path, body, 200, 201, method=method)

    # b moves to the other campus, which now sees the behaviour incident, but only the name of b.
    move(engine, "UPDATE learners SET campus_id = :v WHERE id = :l", north, ids["b"])
    for who, learner in (("north", ids["b"]), ("main", ids["a"])):
        s.enter(who)
        incident = s.items("behaviour-incidents", learnerId=learner)[-1]
        assert incident["id"] == made["behaviour-incidents"] and incident["learnerIds"] == [learner], who
    # a moves too: the visit and the incident stay with the campus where they happened.
    move(engine, "UPDATE learners SET campus_id = :v WHERE id = :l", north, ids["a"])
    assert {path for path, count in seen("main").items() if count} >= set(CAMPUS)
    assert not any(count for path, count in seen("main").items() if path in ("allergies", "safeguarding-cases"))
    assert all(seen("north").values())
    engine.dispose()


def test_a_class_teacher_takes_the_roll(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "he")
    s = School(client, kc, "he")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    places(s, ids, "m17.attendance.read", "m17.attendance.mark", "m13.learner.read")
    call: Body = {"classGroupId": ids["class"], "date": str(school_day()), "timetableSlotId": None}
    for who in ("other", "north"):
        s.enter(who)
        s.post("attendance-sessions", call, 404)
    s.enter("class")
    s.post("attendance-sessions", {**call, "classGroupId": ids["target"]}, 404)
    session = f"attendance-sessions/{s.post('attendance-sessions', call)['id']}"
    mark: Body = {"status": "present", "minutesLate": None, "note": None}
    for learner in ("a", "b"):
        s.post(f"{session}/marks", {**mark, "learnerId": ids[learner]})
    for who in ("other", "north"):
        s.enter(who)
        for action in ("submit", "lock"):
            assert write(s, f"{session}/{action}", None, 403, 404), who
    s.enter("class")
    for action, status in (("submit", "submitted"), ("lock", "locked")):
        assert write(s, f"{session}/{action}", None, 200, 201)["status"] == status
