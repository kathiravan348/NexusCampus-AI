"""Facility lists show first what needs somebody (NEX-921)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m59.test_facilities import API, facilities
from tests.fake_keycloak import FakeKeycloak

__all__ = ["facilities"]
TICKETS, BOOKINGS = "maintenance-tickets", "facility-bookings"


def _ids(client: TestClient, route: str) -> list[Any]:
    return [row["id"][-1] for row in client.get(API + route).json()["items"]]


def test_urgent_tickets_and_next_bookings_come_first(client: TestClient, kc: FakeKeycloak, facilities: Engine) -> None:
    sign_in(client, kc)
    change = {
        "urgent": "UPDATE maintenance_tickets SET priority = :v WHERE id = :i",
        "ahead": (
            "UPDATE facility_bookings SET starts_at = now() + CAST(:v AS interval),"
            " ends_at = now() + CAST(:v AS interval) + interval '1 hour' WHERE id = :i"
        ),
    }

    def put(kind: str, row: str, value: str) -> None:
        with facilities.begin() as conn:
            conn.execute(text(change[kind]), {"v": value, "i": row})

    for first, other in ("ab", "ba"):
        put("urgent", f"m59-ls-ticket-{first}", "urgent")
        put("urgent", f"m59-ls-ticket-{other}", "low")
        assert _ids(client, TICKETS) == [first, other]
        # The later one of two that are still to come stands second, the later one of two past ones first.
        put("ahead", f"m59-ls-booking-{first}", "2 days")
        put("ahead", f"m59-ls-booking-{other}", "9 days")
        assert _ids(client, BOOKINGS)[:2] == [first, other]
        put("ahead", f"m59-ls-booking-{first}", "-2 days")
        put("ahead", f"m59-ls-booking-{other}", "-9 days")
        assert _ids(client, BOOKINGS)[:2] == [first, other]


@pytest.mark.usefixtures("facilities")
def test_assets_are_filtered_by_known_words_only(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    rows = client.get(API + "assets").json()["items"]
    lost = client.get(API + "assets", params={"status": "lost", "category": "lab"}).json()["items"]
    assert lost == [row for row in rows if row["status"] == "lost" and row["category"] == "lab"]
    assert client.get(API + "assets", params={"status": "gone"}).status_code == 400
