"""Shared DB row helpers for M88 tests (NEX-483, NEX-484)."""

from typing import Any

from sqlalchemy import text

PRIYA, HELEN = "rp-ls-priya-staff", "rp-rv-helen-staff"
SHA_1 = "a" * 64
SHA_2 = "b" * 64
SHA_3 = "c" * 64
SHA_RV = "d" * 64


def seed_archive(conn: Any) -> None:
    """Insert test archive records and WORM versions for ten-ls and ten-rv."""
    conn.execute(
        text(
            "INSERT INTO archive_records (id, tenant_id, institution_id, kind, title, subject_entity, subject_id, "
            "source_module, current_version, retention_state, retain_until, legal_hold, legal_hold_note) VALUES "
            "(:id, :t, :ins, :kind, :title, :se, :sid, :mod, :ver, :state, :until, :hold, :note)"
        ),
        [
            {
                "id": "m88-arc-rec-1",
                "t": "ten-ls",
                "ins": "ins-ls",
                "kind": "transcript",
                "title": "Learner Transcript 2025-26",
                "se": "learner",
                "sid": "lrn-ls-1",
                "mod": "M22",
                "ver": 2,
                "state": "archived",
                "until": "2033-03-31",
                "hold": True,
                "note": "Board inquiry hold",
            },
            {
                "id": "m88-arc-rec-2",
                "t": "ten-ls",
                "ins": "ins-ls",
                "kind": "statutory_return",
                "title": "Annual Return 2024-25",
                "se": None,
                "sid": None,
                "mod": "M88",
                "ver": 1,
                "state": "crypto_shredded",
                "until": None,
                "hold": False,
                "note": None,
            },
            {
                "id": "m88-arc-rec-rv",
                "t": "ten-rv",
                "ins": "ins-rv",
                "kind": "certificate",
                "title": "Completion Certificate 2025-26",
                "se": "institution",
                "sid": "ins-rv",
                "mod": "M23",
                "ver": 1,
                "state": "active",
                "until": "2032-08-31",
                "hold": False,
                "note": None,
            },
        ],
    )
    conn.execute(
        text(
            "INSERT INTO archive_record_versions (id, tenant_id, record_id, version, file_id, sha256, size_bytes, "
            "media_type, reason, correction_note, supersedes_version, recorded_by_staff_profile_id) VALUES "
            "(:id, :t, :rec, :ver, :fid, :sha, :size, :mt, :reason, :note, :sup, :by)"
        ),
        [
            {
                "id": "m88-arc-ver-1",
                "t": "ten-ls",
                "rec": "m88-arc-rec-1",
                "ver": 1,
                "fid": "file-m88-arc-1-v1",
                "sha": SHA_1,
                "size": 102400,
                "mt": "application/pdf",
                "reason": "initial",
                "note": None,
                "sup": None,
                "by": PRIYA,
            },
            {
                "id": "m88-arc-ver-2",
                "t": "ten-ls",
                "rec": "m88-arc-rec-1",
                "ver": 2,
                "fid": "file-m88-arc-1-v2",
                "sha": SHA_2,
                "size": 104800,
                "mt": "application/pdf",
                "reason": "correction",
                "note": "Corrected attendance count",
                "sup": 1,
                "by": PRIYA,
            },
            {
                "id": "m88-arc-ver-3",
                "t": "ten-ls",
                "rec": "m88-arc-rec-2",
                "ver": 1,
                "fid": "file-m88-arc-2-v1",
                "sha": SHA_3,
                "size": 51200,
                "mt": "application/json",
                "reason": "initial",
                "note": None,
                "sup": None,
                "by": PRIYA,
            },
            {
                "id": "m88-arc-ver-rv",
                "t": "ten-rv",
                "rec": "m88-arc-rec-rv",
                "ver": 1,
                "fid": "file-m88-arc-rv-v1",
                "sha": SHA_RV,
                "size": 65536,
                "mt": "application/pdf",
                "reason": "initial",
                "note": None,
                "sup": None,
                "by": HELEN,
            },
        ],
    )


def cleanup_archive(conn: Any) -> None:
    """Remove test archive rows inside a single owner transaction, restoring the WORM trigger."""
    conn.execute(text("ALTER TABLE archive_record_versions DISABLE TRIGGER archive_record_versions_append_only"))
    try:
        conn.execute(text("DELETE FROM archive_record_versions WHERE id LIKE 'm88-arc-%'"))
        conn.execute(text("DELETE FROM archive_records WHERE id LIKE 'm88-arc-%'"))
    finally:
        conn.execute(text("ALTER TABLE archive_record_versions ENABLE TRIGGER archive_record_versions_append_only"))


def teacher_role(conn: Any) -> str:
    """The role of the ten-ls teacher used for permission edges."""
    role_id = conn.scalar(
        text(
            "SELECT ra.role_id FROM role_assignments ra JOIN users u ON u.id = ra.user_id "
            "WHERE u.email = 'arjun.mehta@littlesteps.example.edu' AND ra.tenant_id = 'ten-ls' LIMIT 1"
        )
    )
    assert role_id is not None
    return str(role_id)


def set_permission(conn: Any, role_id: str, code: str, present: bool) -> bool:
    """Add or remove one ten-ls role permission; returns whether it was there before."""
    params = {"r": role_id, "c": code}
    where = "WHERE tenant_id = 'ten-ls' AND role_id = :r AND permission_code = :c"
    had = bool(conn.scalar(text(f"SELECT 1 FROM role_permissions {where}"), params))  # noqa: S608
    if present and not had:
        conn.execute(
            text("INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES ('ten-ls', :r, :c)"),
            params,
        )
    elif not present and had:
        conn.execute(text(f"DELETE FROM role_permissions {where}"), params)  # noqa: S608
    return had
