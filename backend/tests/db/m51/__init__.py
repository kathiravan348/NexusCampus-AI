"""Fictional data for the M51 database tests."""

from datetime import date

from sqlalchemy import Connection

from nexus.core.models import Base

MONDAY = date(2026, 12, 7)


def _period(slot: str, group: str, ends_at: str) -> dict[str, str | None]:
    return {
        "timetableSlotId": slot,
        "classGroupId": group,
        "subjectId": None,
        "startsAt": "09:00",
        "endsAt": ends_at,
    }


TIMETABLE_TABLES = ("programs", "class_groups", "subjects", "subject_offerings", "timetable_slots")


def _seed_timetable(conn: Connection, suffix: str) -> tuple[str, str, str]:
    tenant = f"ten-{suffix}"
    institution, year = f"ins-{suffix}", f"cal-{suffix}-2026"
    program, group, subject, offering = (f"m51-{suffix}-{name}" for name in ("program", "group", "subject", "offering"))

    def insert(table: str, row_id: str, **fields: object) -> None:
        conn.execute(Base.metadata.tables[table].insert().values(id=row_id, tenant_id=tenant, **fields))

    insert(
        "programs", program, institution_id=institution, code="M51", name="Cover programme", kind="course", active=True
    )
    insert(
        "class_groups",
        group,
        institution_id=institution,
        academic_year_id=year,
        program_id=program,
        kind="group",
        code="M51",
        name="Cover group",
    )
    insert("subjects", subject, institution_id=institution, code="M51", name="Cover subject", kind="core", active=True)
    insert(
        "subject_offerings",
        offering,
        academic_year_id=year,
        class_group_id=group,
        subject_id=subject,
        staff_profile_ids=[],
    )
    slots = (f"m51-{suffix}-first", f"m51-{suffix}-second")
    for weekday, slot in zip((1, 7), slots, strict=True):
        insert(
            "timetable_slots",
            slot,
            academic_year_id=year,
            subject_offering_id=offering,
            weekday=weekday,
            start="09:00",
            end="10:00",
            staff_profile_ids=[],
            effective_from=MONDAY,
        )
    return slots[0], slots[1], group


def seed_tenant(conn: Connection, suffix: str, absent: str, substitute: str) -> None:
    tenant = f"ten-{suffix}"
    first, second, group = _seed_timetable(conn, suffix)
    for label, day, status, slot, ends_at in (
        ("mon", MONDAY, "assigned", first, "09:45"),
        ("sun", date(2026, 12, 13), "done", second, "09:30"),
        ("next", date(2026, 12, 14), "assigned", first, "10:00"),
    ):
        key = f"m51-{suffix}-{label}"
        # The matching timetable slot is deliberately second on the Sunday request.
        other = [_period(first, group, "09:50")] if slot == second else []
        conn.execute(
            Base.metadata.tables["cover_requests"]
            .insert()
            .values(
                id=key,
                tenant_id=tenant,
                institution_id=f"ins-{suffix}",
                absent_staff_profile_id=absent,
                date=day,
                periods=[*other, _period(slot, group, ends_at)],
                status="partly_covered",
            )
        )
        conn.execute(
            Base.metadata.tables["cover_assignments"]
            .insert()
            .values(
                id=key,
                tenant_id=tenant,
                cover_request_id=key,
                timetable_slot_id=slot,
                cover_staff_profile_id=substitute,
                assigned_by_staff_profile_id=substitute,
                source="manual",
                status=status,
            )
        )
    key = f"m51-{suffix}-mon"
    conn.execute(
        Base.metadata.tables["cover_assignments"]
        .insert()
        .values(
            id=f"m51-{suffix}-cancelled",
            tenant_id=tenant,
            cover_request_id=key,
            timetable_slot_id=first,
            cover_staff_profile_id=substitute,
            assigned_by_staff_profile_id=substitute,
            source="manual",
            status="cancelled",
        )
    )
    conn.execute(
        Base.metadata.tables["cover_proposals"]
        .insert()
        .values(
            id=key,
            tenant_id=tenant,
            cover_request_id=key,
            timetable_slot_id=first,
            proposed_staff_profile_id=substitute,
            ai_generated=True,
            rank=1,
            reasons=[{"code": "free_period", "detail": "Available."}],
            decision="pending",
        )
    )
    conn.execute(
        Base.metadata.tables["cover_fairness_rules"]
        .insert()
        .values(
            id=key,
            tenant_id=tenant,
            institution_id=f"ins-{suffix}",
            max_covers_per_week=5,
            max_covers_per_day=2,
            protected_free_periods_per_day=1,
            exclude_staff_profile_ids=[absent],
            active=True,
            effective_from=MONDAY,
        )
    )
