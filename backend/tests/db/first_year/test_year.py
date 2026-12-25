"""The first acceptance test (docs/ENHANCEMENTS.md): an empty installation completes one year, per institution type.

Only the provisioning command and the API are used. Every write is one a person can make on a screen.
"""

import base64
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from nexus.provisioning.plans import ALWAYS_ON
from tests.db.conftest import DbUrls
from tests.db.first_year.school import SHAPES, START, TODAY, Body, School, provision, set_up
from tests.fake_keycloak import FakeKeycloak

OPTIONAL_LISTS = ("lesson-plans", "course-spaces", "vehicles")


def school_day() -> date:
    day = TODAY - timedelta(days=7)
    return day - timedelta(days=1) if day.isoweekday() == 7 else day


def admit(s: School, ids: dict[str, str]) -> None:
    """One learner from an enquiry with a guardian, one from a file that is sent twice."""
    ask: Body = {
        "source": "walk_in",
        "campusId": ids["campus"],
        "contactName": "Leela Das",
        "contactPhone": "+919800000001",
    }
    ask |= {"contactEmail": None, "learnerName": "Anil Das", "programId": ids["program"], "followUpOn": None}
    enquiry = s.post("enquiries", ask)["id"]
    form = {"enquiryId": enquiry, "programId": ids["program"], "academicYearId": ids["year"], "formName": "Admission"}
    path = (
        "applications/"
        + s.post("applications", {**form, "dateOfBirth": "2015-05-01", "applicationNumber": "A-1"})["id"]
    )
    offer = {"action": "offer", "classGroupId": ids["class"], "expiresOn": str(TODAY + timedelta(days=30))}
    s.post(f"{path}/decision", offer, 200)
    offer_id = s.items("admission-offers")[0]["id"]
    s.post(f"{path}/decision", {"action": "accept", "offerId": offer_id}, 200)
    enrol = {"action": "enrol", "offerId": offer_id, "classGroupId": ids["class"], "expectedStatus": "accepted"}
    s.post(f"{path}/placement", {**enrol, "confirmed": True, "learnerNumber": "N-1", "effectiveFrom": str(START)}, 200)

    columns = ["learnerNumber", "legalName", "dateOfBirth", "admissionDate", "classCode"]
    row = ["N-2", "Bina Roy", "2015-06-01", str(START), "CLASS"]
    data = {"content": base64.b64encode((",".join(columns) + "\n" + ",".join(row)).encode()).decode()}
    for again in (False, True):
        job = s.post("import-jobs", {"entity": "learner", "fileName": "learners.csv", "sourceFormat": "csv"})["id"]
        s.post(f"import-jobs/{job}/preview", {**data, "headers": columns, "targets": columns}, 200)
        checked = s.post(f"import-jobs/{job}/apply", data, 200)
        assert checked["accepted"] == ([] if again else [2]), checked  # a repeated file adds nobody
        if not again:
            s.post(f"import-jobs/{job}/apply", {**data, "accept": [2]}, 200)

    learners = {row["learnerNumber"]: row for row in s.items("learners")}
    assert set(learners) == {"N-1", "N-2"}
    ids["a"], ids["b"] = learners["N-1"]["id"], learners["N-2"]["id"]
    guardian: Body = {"learnerPersonId": learners["N-1"]["personId"], "guardianPersonId": None, "kind": "mother"}
    guardian |= {"newGuardian": {"legalName": "Leela Das", "phone": "+919800000001", "email": s.mail("leela")}}
    guardian |= {"parentalResponsibility": True, "livesWithLearner": True, "contactPriority": 1}
    guardian |= {"pickupRight": "allowed", "courtOrderNote": None, "effectiveFrom": str(START), "effectiveTo": None}
    s.post("guardian-relationships", guardian)
    pickup: Body = {"learnerPersonId": learners["N-1"]["personId"], "name": "Uncle Dev", "phone": "+919800000002"}
    s.post("authorised-pickups", {**pickup, "relationshipLabel": "Uncle", "validFrom": str(TODAY), "validTo": None})


def daily_life(s: School, ids: dict[str, str]) -> None:
    """Timetable, roll call, invoice, payment and a refund as the correction."""
    day = school_day()
    slot: Body = {"academicYearId": ids["year"], "periodId": None, "subjectOfferingId": ids["offering"], "roomId": None}
    slot |= {"weekday": day.isoweekday(), "start": "09:00", "end": "10:00", "staffProfileIds": [ids["head"]]}
    slot_id = s.post("timetable-slots", {**slot, "effectiveFrom": str(START), "effectiveTo": None})["id"]
    s.post(f"timetable-publication/{ids['class']}", {"ids": [slot_id]}, 200)

    call = s.post("attendance-sessions", {"classGroupId": ids["class"], "date": str(day), "timetableSlotId": None})
    path = f"attendance-sessions/{call['id']}"
    for learner, status in ((ids["a"], "present"), (ids["b"], "absent"), (ids["b"], "present")):
        s.post(f"{path}/marks", {"learnerId": learner, "status": status, "minutesLate": None, "note": None})
    s.post(f"{path}/submit", None, 200)
    s.post(f"{path}/lock", None, 200)

    head: Body = {"institutionId": s.id, "code": "FEE", "name": "Fee", "taxRateBasisPoints": 0, "refundable": True}
    head_id = s.post("fee-heads", {**head, "active": True})["id"]
    plan: Body = {"institutionId": s.id, "academicYearId": ids["year"], "programId": None, "yearLevelId": None}
    plan |= {"name": "Year fee", "currency": "INR", "lines": [{"feeHeadId": head_id, "amount": 100000}]}
    due = {"code": "ALL", "dueOn": str(TODAY + timedelta(days=30)), "sharePercentBasisPoints": 10000}
    plan_id = s.post("fee-plans", {**plan, "instalments": [due]})["id"]
    run = {"feePlanId": plan_id, "instalmentCode": "ALL", "classGroupId": ids["class"], "learnerId": None}
    assert len(s.post("fee-invoices/preview", run, 200)["rows"]) == 2
    invoices = s.post("fee-invoices", {**run, "count": 2, "total": 200000})["invoices"]
    paid = {"invoiceIds": [invoices[0]["id"]], "currency": "INR", "amount": 100000, "method": "cash"}
    now = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    payment = s.post("fee-payments", {**paid, "receivedAt": now, "deviceId": None})["id"]
    refund = s.post("fee-refunds", {"paymentId": payment, "amount": 20000, "reason": "Paid too much"})
    s.post(f"fee-invoices/{invoices[1]['id']}/void", None, 200)
    assert {row["status"] for row in s.items("fee-invoices")} == {"paid", "void"} and refund["status"] == "requested"


def results(s: School, ids: dict[str, str]) -> None:
    """An assessment, a published report card, a corrected mark and the replacement card."""
    bands = [("P", "Pass", 40, 100), ("F", "Try again", 0, 40)]
    keys = ("code", "label", "minPercent", "maxPercent")
    scheme: Body = {"institutionId": s.id, "name": "Pass", "kind": "letter"}
    scheme |= {"bands": [{**dict(zip(keys, band, strict=True)), "gradePoint": None} for band in bands]}
    scheme_id = s.post("grading-schemes", scheme)["id"]
    test: Body = {
        "subjectOfferingId": ids["offering"],
        "name": "Final",
        "kind": "test",
        "maxMarks": 20,
        "weightPercent": 100,
    }
    path = "assessments/" + s.post("assessments", {**test, "rubricId": None, "dueOn": str(TODAY)})["id"]
    cards = {"classGroupId": ids["class"], "periodId": None, "gradingSchemeId": scheme_id}

    def mark(learner: str, marks: int) -> None:
        body = {"marks": marks, "absent": False, "rubricScores": None, "remark": None}
        s.api("PUT", f"{path}/marks/{learner}", body, 200)

    def move(*statuses: str) -> None:
        for status in statuses:
            s.post(f"{path}/status", {"status": status}, 200)

    def issue(*learners: str) -> None:
        assert s.post("report-cards/make", {**cards, "learnerIds": list(learners)}, 200)["made"] == len(learners)
        drafts = [row["id"] for row in s.items("report-cards") if row["status"] == "draft"]
        for status in ("approved", "published"):
            s.post("report-cards/status", {"cardIds": drafts, "status": status}, 200)

    move("open")
    mark(ids["a"], 15)
    mark(ids["b"], 7)
    move("marking", "moderated", "published")
    issue(ids["a"], ids["b"])
    move("moderated", "marking")
    mark(ids["b"], 17)  # a correction
    move("moderated", "published")
    issue(ids["b"])
    assert sorted(row["status"] for row in s.items("report-cards")) == ["published", "published", "superseded"]


def next_year(s: School, ids: dict[str, str]) -> None:
    """Rehearse, confirm, roll back and confirm again."""
    years = {"institutionId": s.id, "fromAcademicYearId": ids["year"], "toAcademicYearId": ids["next"]}

    def placed() -> int:
        return sum(
            row["classGroupId"] == ids["target"]
            for learner in (ids["a"], ids["b"])
            for row in s.items(f"learners/{learner}/enrolments")
        )

    for finish in ("rollback", "keep"):
        run = "rollover-runs/" + s.post("rollover-runs", {**years, "carryForwardFees": True})["id"]
        assert {row["toClassGroupId"] for row in s.items(f"{run}/decisions")} == {ids["target"]}
        res = s.client.get(f"/api/v1/{run}/rehearsal")
        assert res.status_code == 200, res.text
        s.post(f"{run}/confirm", None, 200)
        assert placed() == 2
        if finish == "rollback":
            s.post(f"{run}/rollback", None, 200)
            assert placed() == 0


def family(s: School) -> None:
    """The guardian sees the own child's results and fees; the teacher signs in; nobody sees another learner."""
    learners = {row["learnerNumber"]: row for row in s.items("learners")}
    (link,) = s.items("guardian-relationships")
    role = next(row["id"] for row in s.items("roles") if row["name"] == "Guardian")
    invite: Body = {
        "personId": link["guardianPersonId"],
        "legalName": "Leela Das",
        "email": s.mail("leela"),
    }
    scope = {"kind": "own", "targetId": None}
    invite |= {"roleId": role, "scope": scope, "staffProfile": None}
    s.post("users/invite", invite, 409)  # until the institution is live nothing reaches a family (D317)
    s.post(f"institutions/{s.id}/go-live", None, 200)
    s.post("users/invite", invite)
    s.enter("leela")
    for path in ("report-cards", "fee-invoices"):
        rows = s.items(path)
        assert rows and {row["learnerId"] for row in rows} == {learners["N-1"]["id"]}, path
    s.enter("teacher")
    assert s.items("class-groups")
    s.enter("head")


def modules(s: School, *, switched_on: bool) -> None:
    """The year needs no optional module; each of them can be switched on and answers."""
    rows = {row["moduleId"]: row for row in s.items("entitlements", pageSize=100)}
    assert all(rows[code]["enabled"] for code in ALWAYS_ON)
    optional = [code for code in rows if code not in ALWAYS_ON]
    assert len(optional) > 50
    for code in optional:
        if rows[code]["enabled"] != switched_on:
            s.api("PATCH", f"entitlements/{code}", {"enabled": switched_on}, 200)
    assert {s.client.get(f"/api/v1/{path}").status_code for path in OPTIONAL_LISTS} == {200 if switched_on else 403}


@pytest.mark.parametrize("kind", list(SHAPES))
def test_first_year(client: TestClient, kc: FakeKeycloak, test_db: DbUrls, kind: str) -> None:
    provision(client, test_db, kind)
    s = School(client, kc, kind)
    s.enter("head")
    modules(s, switched_on=False)
    ids = set_up(s)
    admit(s, ids)
    daily_life(s, ids)
    results(s, ids)
    family(s)
    next_year(s, ids)
    modules(s, switched_on=True)
    for action in ("m05.plan.applied", "m86.rolloverRun.confirmed", "m86.rolloverRun.rolledBack"):
        assert s.items("audit-events", action=action), action
