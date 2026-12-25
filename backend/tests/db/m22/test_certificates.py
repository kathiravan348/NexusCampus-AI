"""Certificates and ID cards (NEX-814): the facts of the issue day, refusals, places and families."""

import asyncio
import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import Vault, key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_setup import Api
from tests.db.m20.test_gradebook import TEACHER, YEAR, guardian
from tests.db.m20.test_gradebook import gradebook as gradebook
from tests.db.m20.test_gradebook import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

BODY: dict[str, Any] = {
    "learnerId": "m20-a",
    "kind": "bonafide",
    "academicYearId": YEAR,
    "purpose": "Bank account",
    "conduct": None,
    "reason": None,
}
TRANSFER = {**BODY, "kind": "transfer", "conduct": "Kind and careful", "reason": "Family moves"}


@pytest.fixture
def office(gradebook: Engine) -> Iterator[Engine]:
    def clean() -> None:
        with gradebook.begin() as conn:
            conn.execute(text("DELETE FROM fee_refunds WHERE id LIKE 'm23-%'"))
            conn.execute(text("DELETE FROM fee_payments WHERE id LIKE 'm23-%'"))
            conn.execute(text("DELETE FROM fee_invoices WHERE id LIKE 'm23-%'"))
            conn.execute(text("DELETE FROM issued_documents WHERE learner_id LIKE 'm20-%'"))

    clean()
    try:
        yield gradebook
    finally:
        clean()


def run(engine: Engine, statement: str, **values: Any) -> None:
    with engine.begin() as conn:
        conn.execute(text(statement), values)


def leave(engine: Engine) -> None:
    run(engine, "UPDATE learners SET status = 'withdrawn', left_on = '2026-10-01' WHERE id = 'm20-a'")


def test_issue_and_reprint(client: TestClient, kc: FakeKeycloak, office: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    first = api("POST", "issued-documents", BODY, 201)
    second = api("POST", "issued-documents", {**BODY, "kind": "study"}, 201)
    assert int(second["number"][-5:]) == int(first["number"][-5:]) + 1
    assert first["verificationCode"] != second["verificationCode"]
    assert client.get("/api/v1/issued-documents").json()["items"][0]["id"] == second["id"]  # newest first
    paper = api("POST", "issued-document-prints", {"documentId": first["id"]}, 200)
    facts = paper["content"]
    assert (facts["className"], facts["purpose"], facts["dateOfBirth"]) == ("Group", "Bank account", None)
    with office.connect() as conn:
        sealed = conn.scalar(text("SELECT content FROM issued_documents WHERE id = :i"), {"i": first["id"]})
        kept = json.dumps(
            conn.scalar(
                text("SELECT changes FROM audit_events WHERE target_id = :i AND action = 'm23.issuedDocument.issued'"),
                {"i": first["id"]},
            )
        )
    assert sealed.startswith("v1:") and facts["learnerName"] not in sealed
    assert "content" in kept and facts["learnerName"] not in kept and "Bank" not in kept

    # The paper keeps its words when the class gets another name.
    run(office, "UPDATE class_groups SET name = 'Renamed' WHERE id = 'm20-cg'")
    assert api("POST", "issued-document-prints", {"documentId": first["id"]}, 200) == paper
    api("POST", f"issued-documents/{first['id']}/revoke", {"reason": "Wrong purpose"}, 200)
    assert api.refused("POST", "issued-document-prints", {"documentId": first["id"]}, 409) == "documentId"

    assert api.refused("POST", "issued-documents", {**BODY, "conduct": "Good"}, 400) == "conduct"
    assert api.refused("POST", "issued-documents", {**TRANSFER, "reason": None}, 400) == "reason"
    assert api.refused("POST", "issued-documents", {**BODY, "academicYearId": "none"}, 400) == "academicYearId"
    assert api.refused("POST", "issued-documents", TRANSFER, 409) == "learnerId"  # still here
    assert api.refused("POST", "issued-documents", {**BODY, "kind": "completion"}, 409) == "academicYearId"
    api("POST", "issued-documents", {**BODY, "learnerId": "none"}, 404)
    leave(office)
    assert api.refused("POST", "issued-documents", BODY, 409) == "learnerId"
    transfer = api("POST", "issued-documents", TRANSFER, 201)
    facts = api("POST", "issued-document-prints", {"documentId": transfer["id"]}, 200)["content"]
    assert (facts["leftOn"], facts["conduct"], facts["reason"]) == ("2026-10-01", "Kind and careful", "Family moves")
    assert api.refused("POST", "issued-documents", TRANSFER, 409) == "kind"
    api("POST", f"issued-documents/{transfer['id']}/revoke", {"reason": "Mistake"}, 200)
    api("POST", "issued-documents", TRANSFER, 201)

    sign_in(client, kc, **TEACHER)
    api("POST", "issued-documents", BODY, 403)
    api("POST", "id-card-prints", {"kind": "learner", "ids": ["m20-a"], "classGroupId": None}, 403)


def test_fee_certificate(client: TestClient, kc: FakeKeycloak, office: Engine, m13_vault: Vault) -> None:
    sign_in(client, kc)
    api = Api(client)
    fee = {**BODY, "kind": "fee"}
    assert api.refused("POST", "issued-documents", fee, 409) == "academicYearId"  # nothing paid
    cipher = FieldCipher(m13_vault)
    reason = asyncio.run(cipher.encrypt(key_name("ten-ls", "tenant_data"), "fee_refunds.reason", "Late start"))
    with office.begin() as conn:
        for invoice, learner in (("m23-i1", "m20-a"), ("m23-i2", "m20-b")):
            conn.execute(
                text(
                    "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, "
                    "lines, total, paid, status) SELECT :i, 'ten-ls', :l, :i, 'INR', starts_on, starts_on, "
                    "CAST(:lines AS jsonb), 5000, 5000, 'paid' FROM academic_calendars WHERE id = :y"
                ),
                {
                    "i": invoice,
                    "l": learner,
                    "y": YEAR,
                    "lines": json.dumps(
                        [{"feeHeadId": "h", "description": "Tuition", "amount": 5000, "discount": 0, "tax": 0}]
                    ),
                },
            )
        conn.execute(
            text(
                "INSERT INTO fee_payments (id, tenant_id, invoice_ids, payer_person_id, currency, amount, method, "
                "receipt_number, received_at, status) SELECT 'm23-p', 'ten-ls', ARRAY['m23-i1'], person_id, 'INR', "
                "5000, 'cash', 'm23-r', now(), 'succeeded' FROM learners WHERE id = 'm20-a'"
            )
        )
        conn.execute(
            text(
                "INSERT INTO fee_refunds (id, tenant_id, payment_id, amount, reason, status, "
                "decided_by_staff_profile_id, decided_at) "
                "VALUES ('m23-f', 'ten-ls', 'm23-p', 1200, :reason, 'paid', 'rp-ls-arjun-staff', now())"
            ),
            {"reason": reason},
        )
    made = api("POST", "issued-documents", fee, 201)
    facts = api("POST", "issued-document-prints", {"documentId": made["id"]}, 200)["content"]
    assert facts["paid"] == [{"currency": "INR", "amount": 3800}]
    # A refund shared with another learner cannot be split honestly.
    run(office, "UPDATE fee_payments SET invoice_ids = ARRAY['m23-i1', 'm23-i2'] WHERE id = 'm23-p'")
    assert api.refused("POST", "issued-documents", fee, 409) == "kind"


def test_families_and_cards(client: TestClient, kc: FakeKeycloak, office: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    ids = {row["id"]: api("POST", "issued-documents", {**BODY, "learnerId": row["id"]}, 201)["id"] for row in LEARNERS}
    cards = api("POST", "id-card-prints", {"kind": "learner", "ids": ["m20-b", "m20-a"], "classGroupId": None}, 200)[
        "cards"
    ]
    assert [(card["id"], card["detail"]) for card in cards] == [("m20-b", "Group"), ("m20-a", "Group")]
    assert set(cards[0]) == {"id", "name", "number", "detail", "institutionName", "campusName", "validUntil"}
    by_class = {"kind": "learner", "ids": None, "classGroupId": "m20-cg"}
    assert {card["id"] for card in api("POST", "id-card-prints", by_class, 200)["cards"]} == set(ids)
    assert api.refused("POST", "id-card-prints", {**by_class, "kind": "staff"}, 400) == "ids"
    staff = {"kind": "staff", "ids": ["rp-ls-arjun-staff"], "classGroupId": None}
    assert api("POST", "id-card-prints", staff, 200)["cards"][0]["name"]
    api("POST", "id-card-prints", {"kind": "staff", "ids": ["m20-a"], "classGroupId": None}, 404)
    api("POST", "id-card-prints", {"kind": "learner", "ids": ["m20-a", "none"], "classGroupId": None}, 404)
    leave(office)
    assert (
        api.refused("POST", "id-card-prints", {"kind": "learner", "ids": ["m20-a"], "classGroupId": None}, 409) == "ids"
    )

    guardian(client, kc, office)
    seen = {row["learnerId"] for row in client.get("/api/v1/issued-documents").json()["items"]} & set(ids)
    assert len(seen) == 1
    (own,) = seen
    api("POST", "issued-document-prints", {"documentId": ids[own]}, 200)
    other = next(value for key, value in ids.items() if key != own)
    api("POST", "issued-document-prints", {"documentId": other}, 404)
    api("POST", "issued-documents", BODY, 403)


LEARNERS = ({"id": "m20-a"}, {"id": "m20-b"})
