"""Shared DB helpers and fixtures for M60 visitors & gate tests (NEX-607)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name

API = "/api/v1/"
MANAGER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "robert.hayes@northbridge.example.edu",
    "sub": "kc-robert",
}
TEACHER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "elena.ruiz@northbridge.example.edu",
    "sub": "kc-elena",
}
OTHER_STAFF: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "marcus.lee@northbridge.example.edu",
    "sub": "kc-marcus",
}
GUARDIAN: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "patricia.gomez@family.test",
    "sub": "kc-patricia",
}

TENANT_A = "ten-nb"
TENANT_B = "ten-rv"
M60_PERMISSIONS = ("m60.visitor.read", "m60.visitor.manage", "m60.gate.record", "m60.pickup.verify")
DENIED_REASON_PLAIN = "Expired appointment letter"
RESTRICTION_NOTE_PLAIN = "Do not release without written authorization"


def tenant_ids(conn: Connection, tenant_id: str) -> dict[str, str]:
    campus = conn.scalar(text("SELECT id FROM campuses WHERE tenant_id = :t ORDER BY id LIMIT 1"), {"t": tenant_id})
    staff = list(
        conn.scalars(
            text("SELECT id FROM role_profiles WHERE tenant_id = :t AND kind = 'staff' ORDER BY id LIMIT 2"),
            {"t": tenant_id},
        )
    )
    learner_rp = conn.scalar(
        text("SELECT id FROM role_profiles WHERE tenant_id = :t AND kind = 'learner' ORDER BY id LIMIT 1"),
        {"t": tenant_id},
    )
    learner = conn.scalar(text("SELECT id FROM learners WHERE tenant_id = :t ORDER BY id LIMIT 1"), {"t": tenant_id})
    if learner is None and learner_rp is not None:
        learner = f"m60-lrn-{tenant_id}"
        conn.execute(
            text("""
                INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                    learner_number, admission_date, status, retention_state)
                SELECT :learner_id, tenant_id, institution_id, person_id, id,
                    :learner_id, '2026-01-01', 'enrolled', 'active'
                FROM role_profiles WHERE tenant_id = :tenant_id AND id = :profile_id
                """),
            {"learner_id": learner, "tenant_id": tenant_id, "profile_id": str(learner_rp)},
        )
    assert campus and len(staff) >= 1 and learner_rp and learner
    return {
        "campus": str(campus),
        "staff1": str(staff[0]),
        "staff2": str(staff[1] if len(staff) > 1 else staff[0]),
        "learner_rp": str(learner_rp),
        "learner": str(learner),
    }


async def seal_samples(cipher: FieldCipher, tenant_id: str) -> dict[str, str]:
    kname = key_name(tenant_id, "tenant_data")
    return {
        "denied_reason": await cipher.encrypt(kname, "visitor_passes.denied_reason", DENIED_REASON_PLAIN),
        "note": await cipher.encrypt(kname, "gate_restrictions.note", RESTRICTION_NOTE_PLAIN),
    }


def grant_role_permission(conn: Connection, tenant_id: str, role_id: str, permission: str) -> None:
    conn.execute(
        text(
            "INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES (:t, :r, :p) "
            "ON CONFLICT DO NOTHING"
        ),
        {"t": tenant_id, "r": role_id, "p": permission},
    )


def revoke_role_permission(conn: Connection, tenant_id: str, role_id: str, permission: str) -> None:
    conn.execute(
        text("DELETE FROM role_permissions WHERE tenant_id = :t AND role_id = :r AND permission_code = :p"),
        {"t": tenant_id, "r": role_id, "p": permission},
    )


def seed_rows(
    conn: Connection,
    tenant_id: str,
    prefix: str,
    ids: dict[str, str],
    sealed: dict[str, str],
) -> dict[str, str]:
    now = datetime.now(UTC)
    t_from = now - timedelta(hours=2)
    t_to = now + timedelta(hours=2)
    t_early = now - timedelta(hours=3)
    t_late = now - timedelta(minutes=30)

    pass_pre = f"{prefix}-pass-pre"
    pass_denied = f"{prefix}-pass-denied"
    gate_first = f"{prefix}-gate-1"
    gate_second = f"{prefix}-gate-2"
    restr_active = f"{prefix}-restr-active"
    restr_ended = f"{prefix}-restr-ended"

    conn.execute(
        text(
            "INSERT INTO visitor_passes (id, tenant_id, campus_id, visitor_name, visitor_phone, organisation, "
            "kind, purpose, host_staff_profile_id, expected_from, expected_to, status, "
            "created_by_staff_profile_id, created_at, updated_at) "
            "VALUES (:id, :t, :c, 'Alice Guest', '+14155550100', 'Acme Co', 'guest', 'Campus tour', "
            ":staff, :ef, :et, 'pre_registered', :staff, :ca, :ua)"
        ),
        {
            "id": pass_pre,
            "t": tenant_id,
            "c": ids["campus"],
            "staff": ids["staff1"],
            "ef": t_from,
            "et": t_to,
            "ca": t_early,
            "ua": t_early,
        },
    )
    conn.execute(
        text(
            "INSERT INTO visitor_passes (id, tenant_id, campus_id, visitor_name, visitor_phone, organisation, "
            "kind, purpose, host_staff_profile_id, expected_from, expected_to, status, denied_reason, "
            "created_by_staff_profile_id, created_at, updated_at) "
            "VALUES (:id, :t, :c, 'Bob Denied', NULL, NULL, 'contractor', 'Maintenance', "
            "NULL, :ef, :et, 'denied', :reason, :staff, :ca, :ua)"
        ),
        {
            "id": pass_denied,
            "t": tenant_id,
            "c": ids["campus"],
            "ef": t_early,
            "et": t_to,
            "reason": sealed["denied_reason"],
            "staff": ids["staff1"],
            "ca": t_early,
            "ua": t_early,
        },
    )
    conn.execute(
        text(
            "INSERT INTO gate_log_entries (id, tenant_id, campus_id, gate_id, at, direction, subject_kind, "
            "subject_ref_id, vehicle_plate, method, corrects_entry_id, client_id, device_id, "
            "recorded_by_staff_profile_id) "
            "VALUES (:id, :t, :c, :g, :at, 'in', 'visitor', :ref, NULL, 'badge', NULL, :cid, 'dev-1', :staff)"
        ),
        {
            "id": gate_first,
            "t": tenant_id,
            "c": ids["campus"],
            "g": f"{prefix}-main-gate",
            "at": t_early,
            "ref": pass_pre,
            "cid": UUID(str(uuid4())),
            "staff": ids["staff1"],
        },
    )
    conn.execute(
        text(
            "INSERT INTO gate_log_entries (id, tenant_id, campus_id, gate_id, at, direction, subject_kind, "
            "subject_ref_id, vehicle_plate, method, corrects_entry_id, client_id, device_id, "
            "recorded_by_staff_profile_id) "
            "VALUES (:id, :t, :c, :g, :at, 'out', 'vehicle', NULL, 'AB12 CD34', 'manual', NULL, :cid, NULL, :staff)"
        ),
        {
            "id": gate_second,
            "t": tenant_id,
            "c": ids["campus"],
            "g": f"{prefix}-service-gate",
            "at": t_late,
            "cid": UUID(str(uuid4())),
            "staff": ids["staff1"],
        },
    )
    conn.execute(
        text(
            "INSERT INTO gate_restrictions (id, tenant_id, kind, subject_name, learner_id, note, "
            "active_from, active_to, created_by_staff_profile_id, created_at) "
            "VALUES (:id, :t, 'pickup_blocked', 'Restricted Person', :learner, :note, '2026-01-01', NULL, "
            ":staff, :ca)"
        ),
        {
            "id": restr_active,
            "t": tenant_id,
            "learner": ids["learner"],
            "note": sealed["note"],
            "staff": ids["staff1"],
            "ca": t_early,
        },
    )
    conn.execute(
        text(
            "INSERT INTO gate_restrictions (id, tenant_id, kind, subject_name, learner_id, note, "
            "active_from, active_to, created_by_staff_profile_id, created_at) "
            "VALUES (:id, :t, 'deny_entry', 'Past Visitor', NULL, :note, '2025-01-01', '2025-12-31', "
            ":staff, :ca)"
        ),
        {
            "id": restr_ended,
            "t": tenant_id,
            "note": sealed["note"],
            "staff": ids["staff1"],
            "ca": t_early,
        },
    )
    return {
        "pass_pre": pass_pre,
        "pass_denied": pass_denied,
        "gate_first": gate_first,
        "gate_second": gate_second,
        "gate_name": f"{prefix}-main-gate",
        "restr_active": restr_active,
        "restr_ended": restr_ended,
    }


def cleanup_m60(conn: Connection) -> None:
    # Delete audit events for M60 test targets if needed; gate_log_entries is append-only so disable trigger temporarily
    # ONLY for test teardown as DB owner.
    conn.execute(text("ALTER TABLE gate_log_entries DISABLE TRIGGER gate_log_entries_append_only"))
    conn.execute(text("DELETE FROM gate_log_entries"))
    conn.execute(text("ALTER TABLE gate_log_entries ENABLE TRIGGER gate_log_entries_append_only"))
    conn.execute(text("DELETE FROM gate_restrictions"))
    conn.execute(text("DELETE FROM visitor_photos"))
    conn.execute(text("DELETE FROM visitor_passes"))
    conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
    conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id IN ('ten-nb', 'ten-rv')"))
