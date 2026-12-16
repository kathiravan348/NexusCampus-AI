"""Shared DB row helpers for M71 tests (NEX-454)."""

import json
from typing import Any
from uuid import uuid4

from sqlalchemy import text

TEAM: list[dict[str, str]] = [
    {"staffProfileId": "rp-nb-robert-staff", "role": "principal_investigator"},
    {"staffProfileId": "rp-nb-elena-staff", "role": "researcher"},
]
_TABLES = ("research_budget_lines", "research_grants", "research_projects")
_PROJECT = (
    "INSERT INTO research_projects (id, tenant_id, institution_id, client_id, code, title, summary, status, "
    "start_on, end_on, team, learner_ids) VALUES (:id, :t, :ins, :cid, :code, :title, NULL, :status, "
    "'2026-01-01', :end, CAST(:team AS jsonb), CAST(:learners AS text[]))"
)
_GRANT = (
    "INSERT INTO research_grants (id, tenant_id, project_id, client_id, sponsor_name, status, currency, "
    "requested_amount, awarded_amount, submitted_at, awarded_on, starts_on, ends_on, created_at, updated_at) "
    "VALUES (:id, :t, :p, :cid, "
    "'Science Fund', :status, 'USD', 500000, :award, :sub, :aon, :son, :eon, '2026-11-01T00:00:00Z', "
    "'2026-11-01T00:00:00Z')"
)
_LINE = (
    "INSERT INTO research_budget_lines (id, tenant_id, grant_id, category, label, currency, budget_amount, "
    "spent_amount) VALUES (:id, :t, :g, 'equipment', 'Microscope', 'USD', 100000, 120000)"
)


def _project(row_id: str, tenant: str, ins: str, status: str, end: str | None = None) -> dict[str, Any]:
    code = row_id.upper().replace("M71-PRJ-", "R-")
    learners = "{lrn-nb-jordan}" if tenant == "ten-nb" else "{}"
    return {
        "id": row_id,
        "t": tenant,
        "ins": ins,
        "cid": str(uuid4()),
        "code": code,
        "title": f"Project {row_id}",
        "status": status,
        "end": end,
        "team": json.dumps(TEAM),
        "learners": learners,
    }


def _grant(row_id: str, tenant: str, project: str, status: str) -> dict[str, Any]:
    awarded = status in ("awarded", "closed")
    return {
        "id": row_id,
        "t": tenant,
        "p": project,
        "cid": str(uuid4()),
        "status": status,
        "award": 400000 if awarded else None,
        "sub": None if status == "drafting" else "2026-12-01T00:00:00Z",
        "aon": "2026-12-10" if awarded else None,
        "son": "2027-01-01" if awarded else None,
        "eon": "2028-01-01" if awarded else None,
    }


def seed(conn: Any) -> None:
    """Insert research rows for ten-nb (M71 is on there) and one of each for ten-ls (tenant B)."""
    conn.execute(
        text(_PROJECT),
        [
            _project("m71-prj-active", "ten-nb", "ins-nb", "active"),
            _project("m71-prj-done", "ten-nb", "ins-nb", "completed", "2026-11-30"),
            _project("m71-prj-prop", "ten-nb", "ins-nb", "proposed"),
            _project("m71-prj-wd", "ten-nb", "ins-nb", "withdrawn"),
            _project("m71-prj-ls", "ten-ls", "ins-ls", "active"),
        ],
    )
    conn.execute(
        text(_GRANT),
        [
            _grant("m71-gr-award", "ten-nb", "m71-prj-done", "awarded"),
            _grant("m71-gr-draft", "ten-nb", "m71-prj-active", "drafting"),
            _grant("m71-gr-prop", "ten-nb", "m71-prj-prop", "submitted"),
            _grant("m71-gr-sub", "ten-nb", "m71-prj-active", "submitted"),
            _grant("m71-gr-ls", "ten-ls", "m71-prj-ls", "submitted"),
        ],
    )
    conn.execute(
        text(_LINE),
        [
            {"id": "m71-bl-1", "t": "ten-nb", "g": "m71-gr-award"},
            {"id": "m71-bl-2", "t": "ten-nb", "g": "m71-gr-draft"},
            {"id": "m71-bl-ls", "t": "ten-ls", "g": "m71-gr-ls"},
        ],
    )


def cleanup(conn: Any) -> None:
    for table in _TABLES:
        conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm71-%'"))  # noqa: S608
