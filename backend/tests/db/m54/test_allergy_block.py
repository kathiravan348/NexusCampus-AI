"""Severe allergies block a till sale for everyone; mild and moderate ones need a confirmation (NEX-788, D315)."""

import asyncio
from collections.abc import Iterator
from typing import cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from tests.db.m54.test_canteen import canteen_db as canteen_db
from tests.db.m54.test_preorder_collection import Till
from tests.db.m54.test_preorder_collection import till as till

REASON = "Nurse agreed: tolerates baked milk"


@pytest.fixture(autouse=True)
def health_rows(canteen_db: Engine) -> Iterator[None]:
    yield
    with canteen_db.begin() as conn:
        conn.execute(text("DELETE FROM allergies WHERE id LIKE 'm54-%'"))
        conn.execute(text("DELETE FROM health_files WHERE id LIKE 'm54-%'"))


def allergy(till: Till, severity: str, tag: str = "milk") -> None:
    cipher: FieldCipher = cast(FastAPI, till.client.app).state.field_cipher
    sealed = asyncio.run(cipher.encrypt(key_name("ten-nb", "field_health"), "allergies.allergen", "Test"))
    row = {"id": f"m54-{uuid4()}", "learner": till.learner, "tag": tag, "severity": severity, "sealed": sealed}
    with till.db.begin() as conn:
        plan = f"m54-plan-{uuid4()}" if severity == "anaphylaxis" else None
        if plan:
            conn.execute(
                text("""
                    INSERT INTO health_files (id, tenant_id, learner_id, purpose, content_type, size_bytes, sha256,
                        object_key, uploaded_by_staff_profile_id, completed_at)
                    SELECT :id, 'ten-nb', :learner, 'allergy_plan', 'application/pdf', 1, repeat('a', 64),
                        'test-object-key', id, now()
                    FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' LIMIT 1
                """),
                {"id": plan, "learner": till.learner},
            )
        conn.execute(
            text("""
                INSERT INTO allergies (id, tenant_id, learner_id, allergen, allergen_tags, severity,
                    emergency_plan_file_id, created_at, updated_at)
                VALUES (:id, 'ten-nb', :learner, :sealed, ARRAY[:tag], :severity, :plan, now(), now())
            """),
            {**row, "plan": plan},
        )


def contains(till: Till, *tags: str) -> None:
    with till.db.begin() as conn:
        conn.execute(text("UPDATE menu_items SET allergen_tags = :t WHERE id = 'm54-ten-nb-item'"), {"t": list(tags)})


@pytest.mark.parametrize("severity", ["severe", "anaphylaxis"])
def test_nobody_can_confirm_a_severe_match(till: Till, severity: str) -> None:
    allergy(till, severity)
    contains(till, "milk", "eggs")
    for reason in (None, REASON):
        for payment in ("cash", "wallet"):
            (detail,) = till.refuse(409, overrideReason=reason, payment=payment)
            assert detail == {"path": "allergy_block", "message": "Not allowed"}  # no allergen, severity or item


def test_a_severe_match_wins_over_a_mild_one(till: Till) -> None:
    allergy(till, "mild", "eggs")
    contains(till, "milk", "eggs")
    assert till.refuse(409)[0]["path"] == "allergy_check"
    allergy(till, "severe")
    assert till.refuse(409, overrideReason=REASON)[0]["path"] == "allergy_block"
    contains(till, "eggs")
    sale = till.sell(201, overrideReason=REASON)
    assert sale["allergyOverride"]["reason"] == REASON
    contains(till, "fish")
    assert till.sell(201, overrideReason=REASON)["allergyOverride"] is None


def test_moderate_needs_a_reason(till: Till) -> None:
    allergy(till, "moderate")
    contains(till, "milk")
    assert till.refuse(409)[0]["path"] == "allergy_check"
    till.sell(201, overrideReason=REASON)


def test_a_placed_order_is_checked_again_when_collected(till: Till) -> None:
    """The learner's allergy, or what the item contains, can change after the order."""
    order = till.order()
    allergy(till, "severe")
    contains(till, "milk")
    assert till.refuse(409, preOrderId=order, overrideReason=REASON)[0]["path"] == "allergy_block"
    assert till.status(order) == "placed"
    contains(till)
    till.sell(201, preOrderId=order)
    assert till.status(order) == "collected"
