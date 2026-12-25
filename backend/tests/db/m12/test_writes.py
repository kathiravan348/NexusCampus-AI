"""M12 walk-in, waitlist and offers on the real schema."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m12 import test_admissions as base
from tests.fake_keycloak import FakeKeycloak

admissions = base.admissions
m13_vault = base.m13_vault
API = base.API
APPS = API + "applications"


@pytest.fixture
def intake(admissions: Engine) -> Iterator[Engine]:
    with admissions.begin() as db:
        db.execute(
            text(
                "INSERT INTO form_definitions(id,tenant_id,entity,name,field_keys,public,published) "
                """VALUES ('m12-form','ten-ls','application','Test','["name"]',false,true)"""
            )
        )
        db.execute(
            text(
                "INSERT INTO class_groups(id,tenant_id,institution_id,academic_year_id,program_id,kind,"
                "code,name,capacity) VALUES ('cg-796','ten-ls','ins-ls','cal-ls-2026','m12-apply',"
                "'section','T796','Test group',1)"
            )
        )
    try:
        yield admissions
    finally:
        with admissions.begin() as db:
            db.execute(text("DELETE FROM waitlist_entries WHERE program_id='m12-apply'"))
            db.execute(text("DELETE FROM admission_offers WHERE class_group_id='cg-796'"))
            db.execute(text("DELETE FROM applications WHERE program_id='m12-apply'"))
            db.execute(text("DELETE FROM form_definitions WHERE name='Intake796 Form'"))
            db.execute(text("DELETE FROM enrolments WHERE class_group_id='cg-796'"))
            db.execute(text("DELETE FROM learners WHERE learner_number='797A'"))
            db.execute(
                text(
                    "DELETE FROM role_profiles WHERE person_id IN "
                    "(SELECT id FROM people WHERE legal_name LIKE 'Intake796%')"
                )
            )
            db.execute(text("DELETE FROM people WHERE legal_name LIKE 'Intake796%'"))
            db.execute(text("DELETE FROM class_groups WHERE id='cg-796'"))


@pytest.mark.parametrize("answer", ["accept", "decline", "expire"])
def test_intake(client: TestClient, kc: FakeKeycloak, intake: Engine, answer: str, m13_vault: object) -> None:
    sign_in(client, kc)
    headers = base.csrf(client)

    def enquiry(name: str) -> str:
        response = client.post(
            API + "enquiries", json={**base.INPUT, "source": "walk_in", "learnerName": name}, headers=headers
        )
        assert response.status_code == 201
        return str(response.json()["id"])

    data = {
        "enquiryId": enquiry("Intake796 A"),
        "programId": "m12-apply",
        "formId": "m12-form",
        "academicYearId": "cal-ls-2026",
        "dateOfBirth": "2018-03-10",
        "applicationNumber": "796A",
    }
    assert client.post(APPS, json={**data, "programId": "m12-foreign"}, headers=headers).status_code == 400
    if answer == "accept":
        with intake.begin() as db:
            db.execute(text("DELETE FROM form_definitions WHERE id='m12-form'"))
        del data["formId"]
        data["formName"] = "Intake796 Form"
    created = client.post(APPS, json=data, headers=headers)
    assert created.status_code == 201, created.text
    if answer == "accept":
        del data["formName"]
        data["formId"] = client.get(APPS).json()["items"][0]["formId"]
    assert client.post(APPS, json=data, headers=headers).status_code == 409
    assert client.get(APPS).json()["items"][0]["enquiryId"] == data["enquiryId"]
    path = APPS + "/" + created.json()["id"] + "/decision"
    wait = {"action": "waitlist"}
    assert client.post(path, json=wait, headers=headers).status_code == 200
    assert client.post(path, json=wait, headers=headers).status_code == 409
    offer = {"action": "offer", "classGroupId": "cg-796", "expiresOn": "2099-12-01"}
    assert client.post(path, json={**offer, "expiresOn": "2001-01-01"}, headers=headers).status_code == 400
    result = client.post(path, json=offer, headers=headers)
    assert result.status_code == 200, result.text
    second = client.post(
        APPS, json={**data, "enquiryId": enquiry("Intake796 B"), "applicationNumber": "796B"}, headers=headers
    )
    other = APPS + "/" + second.json()["id"] + "/decision"
    assert client.post(other, json=offer, headers=headers).status_code == 409
    reply = {"action": answer, "offerId": result.json()["id"]}
    if answer == "expire":
        with intake.begin() as db:
            db.execute(text("UPDATE admission_offers SET expires_on='2000-01-01' WHERE class_group_id='cg-796'"))
        assert client.post(path, json={**reply, "action": "accept"}, headers=headers).status_code == 409
    assert client.post(path, json=reply, headers=headers).status_code == 200
    assert client.post(path, json=reply, headers=headers).status_code == 409
    if answer == "accept":
        place = path.removesuffix("decision") + "placement"
        body = {
            **reply,
            "action": "enrol",
            "classGroupId": "cg-796",
            "confirmed": True,
            "expectedStatus": "accepted",
            "learnerNumber": "797A",
            "effectiveFrom": "2026-08-10",
        }
        assert client.post(place, json={**body, "effectiveFrom": "2000-01-01"}, headers=headers).status_code == 400
        saved = client.post(place, json=body, headers=headers)
        assert saved.status_code == 200, saved.text
        assert client.post(place, json=body, headers=headers).status_code == 409
        assert client.post(other, json=offer, headers=headers).status_code == 409
        with intake.begin() as db:
            assert (
                db.scalar(
                    text(
                        "SELECT count(*) FROM learners l JOIN applications a "
                        "ON l.person_id=a.applicant_person_id WHERE l.learner_number='797A'"
                    )
                )
                == 1
            )
            db.execute(
                text(
                    "UPDATE enrolments SET status='completed',effective_to=effective_from WHERE class_group_id='cg-796'"
                )
            )
        cancel = {
            **reply,
            "action": "cancel",
            "classGroupId": "cg-796",
            "confirmed": True,
            "expectedStatus": "enrolled",
        }
        assert client.post(place, json=cancel, headers=headers).status_code == 409
        with intake.begin() as db:
            db.execute(text("UPDATE enrolments SET status='active',effective_to=NULL WHERE class_group_id='cg-796'"))
        assert client.post(place, json={**cancel, "confirmed": False}, headers=headers).status_code == 400
        stale = {**cancel, "expectedStatus": "accepted"}
        assert client.post(place, json=stale, headers=headers).status_code == 409
        assert client.post(place, json=cancel, headers=headers).status_code == 200
        assert client.post(place, json=cancel, headers=headers).status_code == 409
        assert client.post(other, json=offer, headers=headers).status_code == 200
    if answer != "accept":
        assert client.post(other, json=offer, headers=headers).status_code == 200
    sign_in(client, kc, **base.TEACHER)
    assert client.post(path, json=wait, headers=base.csrf(client)).status_code == 403
