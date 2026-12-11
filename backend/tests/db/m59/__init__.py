"""Facilities records for the two seeded demo tenants."""

from datetime import UTC, date, datetime, timedelta
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, Table, text

from nexus.modules.m59.models import FacilityBooking, MaintenanceAiTriage, MaintenancePlan, MaintenanceTicket

BOOKINGS, TICKETS, PLANS, TRIAGES = TABLES = tuple(
    cast(Table, model.__table__) for model in (FacilityBooking, MaintenanceTicket, MaintenancePlan, MaintenanceAiTriage)
)
NOW = datetime(2026, 12, 11, 9, tzinfo=UTC)
ARJUN = "rp-ls-arjun-staff"
PHOTOS = ["file-photo-z", "file-photo-a"]
REASONS = ["Check the power supply", "Inspect the lighting circuit"]


def seed(conn: Connection, tenant: str, people: tuple[str, ...]) -> None:
    scope = {"tenant_id": f"ten-{tenant}"}
    institution = f"ins-{tenant}"
    room = f"m59-{tenant}-room"
    conn.execute(
        text("""
            INSERT INTO rooms (id, tenant_id, institution_id, code, name, kind, active)
            VALUES (:room, :tenant_id, :institution, 'NEX-448', 'Assembly room', 'classroom', true)
            """),
        {"room": room, "institution": institution, **scope},
    )
    for index, person in enumerate(people):
        suffix = "ab"[index]
        conn.execute(
            BOOKINGS.insert().values(
                **scope,
                id=f"m59-{tenant}-booking-{suffix}",
                room_id=room,
                booked_by_person_id=person,
                purpose="Staff meeting",
                starts_at=NOW,
                ends_at=NOW + (timedelta(microseconds=1) if index == 0 else timedelta(days=14)),
                status="requested",
            )
        )
        conn.execute(
            TICKETS.insert().values(
                **scope,
                id=f"m59-{tenant}-ticket-{suffix}",
                client_id=UUID(int=index + 1, version=4),
                institution_id=institution,
                room_id=room,
                category="electrical",
                priority="normal",
                description="Lights flicker",
                photo_file_ids=PHOTOS,
                reported_by_person_id=person,
                reported_at=NOW,
                status="open",
                created_at=NOW,
                updated_at=NOW,
            )
        )
    conn.execute(
        PLANS.insert().values(
            **scope,
            id=f"m59-{tenant}-plan",
            room_id=room,
            title="Inspect lights",
            every_days=30,
            next_due_on=date(2027, 1, 1),
            active=True,
        )
    )
    conn.execute(
        TRIAGES.insert().values(
            **scope,
            id=f"m59-{tenant}-triage",
            ticket_id=f"m59-{tenant}-ticket-a",
            ai_generated=True,
            suggested_category="electrical",
            suggested_priority="high",
            reasons=REASONS,
            decision="pending",
            created_at=NOW,
        )
    )


def seed_other_institution(conn: Connection) -> None:
    conn.execute(
        text("""
        INSERT INTO institutions (
            id, tenant_id, name, type, region, status, default_locale, supported_locales,
            time_zone, currency, country, weekend_days
        )
        SELECT 'm59-other-ins', tenant_id, 'Other institution', type, region, status, default_locale,
            supported_locales, time_zone, currency, country, weekend_days
        FROM institutions WHERE id = 'ins-ls'
        """)
    )
    conn.execute(
        text("""
        INSERT INTO rooms (id, tenant_id, institution_id, code, name, kind, active)
        VALUES ('m59-other-room', 'ten-ls', 'm59-other-ins', 'OTHER', 'Other room', 'classroom', true)
        """)
    )
    conn.execute(
        text("""
        INSERT INTO assets (
            id, tenant_id, institution_id, tag, name, category, purchased_on, purchase_cost,
            currency, depreciation_method, residual_value, status
        )
        VALUES (
            'm59-other-asset', 'ten-ls', 'm59-other-ins', 'NEX-448', 'Light', 'building',
            '2026-01-01', 100, 'INR', 'none', 0, 'in_use'
        )
        """)
    )
