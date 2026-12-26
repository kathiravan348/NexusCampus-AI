"""Learners, families, admissions, attendance, fees and people only at the reader's own places (NEX-880)."""

import asyncio
from datetime import UTC, date, datetime, timedelta
from typing import Any, cast

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.vault import key_name
from tests.db.conftest import DbUrls
from tests.db.first_year.school import START, TODAY, Body, School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit, school_day
from tests.fake_keycloak import FakeKeycloak

READS = ["m02.user.read", "m12.admissions.read", "m13.learner.read", "m14.family.read"]
READS += ["m17.attendance.read", "m17.leave.decide", "m18.fees.read", "m18.fees.manage"]
RESTRICTED = ["m02.person.read_restricted", "m13.learner.read_restricted", "m14.family.read_restricted"]
RESTRICTED += ["m17.attendance.mark"]
ADMISSIONS = ("enquiries", "applications", "admission-offers", "waitlist")
FAMILIES = ("guardian-relationships", "authorised-pickups", "households")
FEES = ("fee-invoices", "fee-payments", "fee-refunds", "concessions")
LISTS = (*ADMISSIONS, "learners", *FAMILIES, "attendance-sessions", "leave-requests", *FEES)
FLAG = '[{"kind": "allergy", "label": "Nuts", "note": null}]'


def records(s: School, ids: dict[str, str], engine: Engine) -> dict[str, str]:
    """One of each record for learner a; one payment and its refund for a and b together."""
    learner = next(row for row in s.items("learners") if row["id"] == ids["a"])
    made = {"person": learner["personId"]}
    children = [row["personId"] for row in s.items("learners")]
    link = s.items("guardian-relationships")[0]
    home: Body = {"name": "Das", "address": None, "learnerPersonIds": children, "primaryLanguage": None}
    s.post("households", {**home, "guardianPersonIds": [link["guardianPersonId"]]})
    made["guardian"] = link["guardianPersonId"]

    call: Body = {"classGroupId": ids["class"], "date": str(school_day()), "timetableSlotId": None}
    made["session"] = s.post("attendance-sessions", call)["id"]
    mark: Body = {"learnerId": ids["a"], "status": "present", "minutesLate": None, "note": "Came with aunt"}
    s.post(f"attendance-sessions/{made['session']}/marks", mark)

    head: Body = {"institutionId": s.id, "code": "FEE", "name": "Fee", "taxRateBasisPoints": 0, "refundable": True}
    head_id = s.post("fee-heads", {**head, "active": True})["id"]
    plan: Body = {"institutionId": s.id, "academicYearId": ids["year"], "programId": None, "yearLevelId": None}
    plan |= {"name": "Year fee", "currency": "INR", "lines": [{"feeHeadId": head_id, "amount": 100000}]}
    due = {"code": "ALL", "dueOn": str(TODAY + timedelta(days=30)), "sharePercentBasisPoints": 10000}
    plan_id = s.post("fee-plans", {**plan, "instalments": [due]})["id"]
    less: Body = {"learnerId": ids["a"], "feePlanId": plan_id, "kind": "sibling", "mode": "fixed", "value": 100}
    s.post("concessions", {**less, "reason": "Brother", "validFrom": str(START), "validTo": None})
    run = {"feePlanId": plan_id, "instalmentCode": "ALL", "classGroupId": ids["class"], "learnerId": None}
    ready = s.post("fee-invoices/preview", run, 200)
    total = sum(row["total"] for row in ready["rows"])
    invoices = s.post("fee-invoices", {**run, "count": 2, "total": total})["invoices"]
    made |= {row["learnerId"]: row["id"] for row in invoices}
    made["payment"] = pay(s, [made[ids["a"]], made[ids["b"]]], 150000)["id"]
    s.post("fee-refunds", {"paymentId": made["payment"], "amount": 100, "reason": "Paid too much"})

    cipher, tenant = cast(FastAPI, s.client.app).state.field_cipher, s.tenant

    def seal(key: str, field: str, value: str) -> str:
        return str(asyncio.run(cipher.encrypt(key_name(tenant, key), field, value)))

    with engine.begin() as conn:
        for statement, values in (
            (
                'INSERT INTO leave_requests (id, tenant_id, learner_id, requested_by_person_id, "from", "to", reason, '
                "status) VALUES ('leave-880', :t, :l, :g, :d, :d, :v, 'pending')",
                {"g": made["guardian"], "d": TODAY, "v": seal("tenant_data", "leave_requests.reason", "Wedding")},
            ),
            (
                "UPDATE learners SET health_flags = :v WHERE id = :l AND tenant_id = :t",
                {"v": seal("field_health", "learners.health_flags", FLAG)},
            ),
            (
                "UPDATE guardian_relationships SET pickup_right = 'court_restricted', court_order_note = :v "
                "WHERE tenant_id = :t AND learner_person_id = (SELECT person_id FROM learners WHERE id = :l)",
                {"v": seal("tenant_data", "guardian_relationships.court_order_note", "Order 7")},
            ),
        ):
            assert conn.execute(text(statement), {**values, "t": tenant, "l": ids["a"]}).rowcount == 1
        conn.execute(
            text(
                "INSERT INTO waitlist_entries (id, tenant_id, application_id, program_id, position) "
                "SELECT 'wait-880', tenant_id, id, program_id, 1 FROM applications WHERE tenant_id = :t"
            ),
            {"t": tenant},
        )
    return made


def pay(s: School, invoices: list[str], amount: int, status: int = 201) -> dict[str, Any]:
    now = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    body = {"invoiceIds": invoices, "currency": "INR", "amount": amount, "method": "cash", "deviceId": None}
    return s.post("fee-payments", {**body, "receivedAt": now}, status)


def test_staff_lists_follow_the_place(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    engine = create_engine(test_db.owner_url)
    made = records(s, ids, engine)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["campus", "class"]
    role = s.post("roles", {"name": "Reader", "permissions": READS, "allowedScopeKinds": kinds})["id"]
    keeper = s.post("roles", {"name": "Keeper", "permissions": RESTRICTED, "allowedScopeKinds": kinds})["id"]
    for name, kind, target in (
        ("main", "campus", ids["campus"]),
        ("north", "campus", north),
        ("class", "class", ids["class"]),
        ("other", "class", ids["target"]),
    ):
        reader(s, name, kind, target, role)
    users = {row["email"]: row["id"] for row in s.items("users", pageSize=100)}

    def keep(who: str, target: str) -> None:
        body: Body = {"userId": users[s.mail(who)], "roleId": keeper}
        body |= {"scope": {"kind": "campus", "targetId": target}, "effectiveFrom": str(START), "effectiveTo": None}
        s.post("role-assignments", body)

    keep("main", north)  # the reader of the main campus holds the restricted rights at another campus only

    def seen(who: str) -> dict[str, int]:
        s.enter(who)
        return {path: len(s.items(path)) for path in LISTS}

    def names() -> set[str]:
        return {row["legalName"] for row in s.items("people", pageSize=100)}

    def private() -> tuple[bool, ...]:
        """Is the health flag, court note, attendance note and date of birth of learner a shown?"""
        person = next(row for row in s.items("people", pageSize=100) if row["id"] == made["person"])
        return (
            bool(next(row for row in s.items("learners") if row["id"] == ids["a"])["healthFlags"]),
            s.items("guardian-relationships")[0]["courtOrderNote"] is not None,
            s.items(f"attendance-sessions/{made['session']}/marks")[0]["note"] is not None,
            person["dateOfBirth"] is not None,
        )

    everything = dict.fromkeys(LISTS, 1) | {"learners": 2, "fee-invoices": 2}
    family = {"Anil Das", "Bina Roy", "Leela Das"}
    assert seen("main") == everything
    assert family | {"Asha Verma"} <= names()
    assert private() == (False,) * 4
    assert client.get(f"/api/v1/fee-payments/{made['payment']}/receipt").status_code == 200
    # Admissions belong to a campus, never to a class.
    assert seen("class") == everything | dict.fromkeys(ADMISSIONS, 0)
    assert family <= names()
    for who in ("north", "other"):
        assert not any(seen(who).values()), who
        assert "Asha Verma" in names() and not names() & family, who
        assert s.mail("leela") not in {row["email"] for row in s.items("users", pageSize=100)}
        session = f"attendance-sessions/{made['session']}"
        for path in (f"learners/{ids['a']}", f"learners/{ids['a']}/enrolments", f"learners/{ids['a']}/documents"):
            assert client.get(f"/api/v1/{path}").status_code == 404, path
        for path in (f"{session}/marks", f"{session}/roster", f"fee-payments/{made['payment']}/receipt"):
            assert client.get(f"/api/v1/{path}").status_code == 404, path
        for path, asked in (
            ("guardian-relationships", {"learnerPersonId": made["person"]}),
            ("attendance-sessions", {"classGroupId": ids["class"]}),
            ("fee-invoices", {"learnerId": ids["a"]}),
            ("fee-payments", {"invoiceId": made[ids["a"]]}),
        ):
            assert client.get(f"/api/v1/{path}", params=asked).status_code == 404, path
        pay(s, [made[ids["b"]]], 100, 400)

    # With the restricted rights at the learner's own campus, the four private values show.
    s.enter("head")
    keep("main", ids["campus"])
    s.enter("main")
    assert private() == (True,) * 4

    # b moves to the other campus: each campus sees its own invoice, and neither the payment for both.
    move(engine, "UPDATE learners SET campus_id = :v WHERE id = :l", north, ids["b"])
    for who in ("main", "north"):
        now = seen(who)
        assert (now["learners"], now["fee-invoices"]) == (1, 1), who
        assert (now["fee-payments"], now["fee-refunds"]) == (0, 0), who
        assert client.get(f"/api/v1/fee-payments/{made['payment']}/receipt").status_code == 404, who
        assert len(s.items("households")[0]["learnerPersonIds"]) == 1, who

    # A learner who left the class is out of the reach of that class's reader, but not of the campus.
    ended = "UPDATE enrolments SET effective_from = :v, effective_to = :v, status = 'completed' WHERE learner_id = :l"
    # Two days: the reach of a class still counts days in UTC, so in India yesterday ends at 05:30 (NEX-885).
    move(engine, ended, TODAY - timedelta(days=2), ids["a"])
    engine.dispose()
    assert seen("class")["concessions"] == 0 and seen("main")["concessions"] == 1


def move(engine: Engine, statement: str, value: str | date, learner: str) -> None:
    with engine.begin() as conn:
        assert conn.execute(text(statement), {"v": value, "l": learner}).rowcount == 1
