"""Shared DB row helpers for M90 tests (NEX-453, NEX-486)."""

import json
from typing import Any
from uuid import uuid4

from sqlalchemy import text

PRIYA, HELEN = "rp-ls-priya-staff", "rp-rv-helen-staff"
AGENDA: list[dict[str, Any]] = [
    {"order": 1, "title": "Budget", "presenterStaffProfileId": HELEN, "paperFileIds": ["file-m90-b", "file-m90-a"]},
    {"order": 2, "title": "Any other business", "presenterStaffProfileId": None, "paperFileIds": []},
]
_ONE = json.dumps([{"order": 1, "title": "Opening", "presenterStaffProfileId": None, "paperFileIds": []}])
_TABLES = (
    "governance_minutes_ai_summaries",
    "governance_minutes",
    "governance_resolutions",
    "governance_meetings",
    "governance_bodies",
)


def _members(*rows: tuple[str, str]) -> str:
    return json.dumps([{"staffProfileId": staff, "role": role} for staff, role in rows])


def _body(
    row_id: str, tenant: str, ins: str | None, kind: str, parent: str | None, members: str, quorum: int
) -> dict[str, Any]:
    return {
        "id": row_id,
        "t": tenant,
        "ins": ins,
        "name": f"Body {row_id}",
        "kind": kind,
        "parent": parent,
        "members": members,
        "quorum": quorum,
    }


def _meeting(row_id: str, tenant: str, body: str, day: str, agenda: str, status: str) -> dict[str, Any]:
    return {
        "id": row_id,
        "t": tenant,
        "body": body,
        "cid": str(uuid4()),
        "title": f"Meeting {row_id}",
        "starts": f"{day}T09:00:00Z",
        "ends": f"{day}T11:00:00Z",
        "loc": None,
        "agenda": agenda,
        "status": status,
    }


def seed(conn: Any) -> None:
    """Insert governance rows for ten-rv (M90 is on there) and one of each for ten-ls (tenant B)."""
    board = _members((HELEN, "chair"), ("rp-rv-m90-member", "member"), ("rp-rv-m90-obs", "observer"))
    conn.execute(
        text(
            "INSERT INTO governance_bodies (id, tenant_id, institution_id, name, kind, parent_body_id, members, "
            "quorum) VALUES (:id, :t, :ins, :name, :kind, :parent, CAST(:members AS jsonb), :quorum)"
        ),
        [
            _body("m90-body-board", "ten-rv", None, "governing_board", None, board, 2),
            _body("m90-body-sub", "ten-rv", "ins-rv", "sub_committee", "m90-body-board", _members((HELEN, "chair")), 1),
            _body("m90-body-ls", "ten-ls", "ins-ls", "academic_senate", None, _members((PRIYA, "chair")), 1),
        ],
    )
    conn.execute(
        text(
            "INSERT INTO governance_meetings (id, tenant_id, body_id, client_id, title, starts_at, ends_at, location, "
            "agenda, status) VALUES (:id, :t, :body, :cid, :title, :starts, :ends, :loc, CAST(:agenda AS jsonb), "
            ":status)"
        ),
        [
            {
                **_meeting("m90-meet-1", "ten-rv", "m90-body-board", "2026-12-01", json.dumps(AGENDA), "held"),
                "loc": "Board room",
            },
            _meeting("m90-meet-2", "ten-rv", "m90-body-sub", "2027-01-10", _ONE, "scheduled"),
            _meeting("m90-meet-ls", "ten-ls", "m90-body-ls", "2026-12-02", _ONE, "held"),
        ],
    )
    conn.execute(
        text(
            "INSERT INTO governance_resolutions (id, tenant_id, meeting_id, client_id, agenda_order, number, text, "
            "votes_for, votes_against, abstentions, outcome, recorded_by_staff_profile_id) VALUES "
            "(:id, :t, :meet, :cid, 1, :num, 'Approve the budget', 3, 1, 0, 'passed', :by)"
        ),
        [
            {
                "id": "m90-res-1",
                "t": "ten-rv",
                "meet": "m90-meet-1",
                "cid": str(uuid4()),
                "num": "RES/2026-01",
                "by": HELEN,
            },
            {
                "id": "m90-res-ls",
                "t": "ten-ls",
                "meet": "m90-meet-ls",
                "cid": str(uuid4()),
                "num": "SEN-01",
                "by": PRIYA,
            },
        ],
    )
    conn.execute(
        text(
            "INSERT INTO governance_minutes (id, tenant_id, meeting_id, version, file_id, status, "
            "approved_by_staff_profile_id, approved_at) VALUES (:id, :t, :meet, :ver, :fid, :status, :by, "
            "CASE WHEN CAST(:by AS varchar) IS NULL THEN NULL ELSE now() END)"
        ),
        [
            {
                "id": "m90-min-1",
                "t": "ten-rv",
                "meet": "m90-meet-1",
                "ver": 1,
                "fid": "file-m90-min-1",
                "status": "approved",
                "by": HELEN,
            },
            {
                "id": "m90-min-2",
                "t": "ten-rv",
                "meet": "m90-meet-1",
                "ver": 2,
                "fid": "file-m90-min-2",
                "status": "draft",
                "by": None,
            },
            {
                "id": "m90-min-ls",
                "t": "ten-ls",
                "meet": "m90-meet-ls",
                "ver": 1,
                "fid": "file-m90-min-ls",
                "status": "draft",
                "by": None,
            },
        ],
    )
    actions = json.dumps([{"text": "Circulate budget", "ownerStaffProfileId": HELEN, "dueOn": "2027-01-15"}])
    conn.execute(
        text(
            "INSERT INTO governance_minutes_ai_summaries (id, tenant_id, minutes_id, ai_generated, summary, "
            "action_items, decision) VALUES (:id, :t, :min, true, 'Budget approved.', CAST(:actions AS jsonb), "
            "'pending')"
        ),
        [
            {"id": "m90-sum-1", "t": "ten-rv", "min": "m90-min-2", "actions": actions},
            {"id": "m90-sum-ls", "t": "ten-ls", "min": "m90-min-ls", "actions": "[]"},
        ],
    )


def cleanup(conn: Any) -> None:
    for table in _TABLES:
        conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm90-%'"))  # noqa: S608


def cleanup_writes(conn: Any) -> None:
    """Remove resolutions and meetings the write tests created through the API (NEX-486)."""
    conn.execute(text("DELETE FROM governance_resolutions WHERE tenant_id = 'ten-rv' AND id LIKE 'gvr-%'"))
    conn.execute(text("DELETE FROM governance_meetings WHERE tenant_id = 'ten-rv' AND id LIKE 'gvm-%'"))
