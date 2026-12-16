"""Shared DB row helpers for M71 tests (NEX-454, NEX-488, NEX-489)."""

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


# NEX-488: publications and ethics approvals.
AUTHORS: list[dict[str, Any]] = [
    {"order": 2, "staffProfileId": None, "learnerId": None, "externalName": "Ada Byron"},
    {"order": 1, "staffProfileId": "rp-nb-robert-staff", "learnerId": None, "externalName": None},
]
_PUBLICATION = (
    "INSERT INTO research_publications (id, tenant_id, institution_id, project_id, kind, title, venue, status, doi, "
    "published_on, authors, open_access) VALUES (:id, :t, :ins, :p, 'journal_article', 'Paper', 'Journal', :status, "
    ":doi, :pon, CAST(:authors AS jsonb), true)"
)
_ETHICS = (
    "INSERT INTO research_ethics_approvals (id, tenant_id, project_id, committee_name, risk_level, "
    "involves_human_participants, involves_minors, status, submitted_at, decided_by_staff_profile_id, decided_at, "
    "conditions, valid_from, valid_until, created_at, updated_at) VALUES (:id, :t, :p, 'Ethics Board', 'low', true, "
    ":minors, :status, :sub, :by, :at, :cond, :vf, :vu, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')"
)


def _publication(row_id: str, tenant: str, project: str | None, status: str) -> dict[str, Any]:
    published = status == "published"
    return {
        "id": row_id,
        "t": tenant,
        "ins": "ins-nb" if tenant == "ten-nb" else "ins-ls",
        "p": project,
        "status": status,
        "doi": "10.1234/abc" if published else None,
        "pon": "2026-10-01" if published else None,
        "authors": json.dumps(AUTHORS),
    }


def _ethics(row_id: str, tenant: str, project: str, status: str) -> dict[str, Any]:
    decided = status == "approved_with_conditions"
    return {
        "id": row_id,
        "t": tenant,
        "p": project,
        "minors": decided,
        "status": status,
        "sub": None if status == "draft" else "2026-11-02T00:00:00Z",
        "by": "rp-nb-robert-staff" if decided else None,
        "at": "2026-11-05T00:00:00Z" if decided else None,
        "cond": "Annual report" if decided else None,
        "vf": "2026-11-05" if decided else None,
        "vu": "2027-11-05" if decided else None,
    }


def seed_outputs(conn: Any) -> None:
    """Publications and ethics approvals on top of `seed` (ten-nb, and one of each for ten-ls)."""
    conn.execute(
        text(_PUBLICATION),
        [
            _publication("m71-pub-draft", "ten-nb", "m71-prj-active", "draft"),
            _publication("m71-pub-free", "ten-nb", None, "accepted"),
            _publication("m71-pub-prop", "ten-nb", "m71-prj-prop", "accepted"),
            _publication("m71-pub-pub", "ten-nb", "m71-prj-active", "published"),
            _publication("m71-pub-ls", "ten-ls", "m71-prj-ls", "accepted"),
        ],
    )
    conn.execute(
        text(_ETHICS),
        [
            _ethics("m71-eth-cond", "ten-nb", "m71-prj-active", "approved_with_conditions"),
            _ethics("m71-eth-draft", "ten-nb", "m71-prj-prop", "draft"),
            _ethics("m71-eth-ls", "ten-ls", "m71-prj-ls", "submitted"),
        ],
    )


def cleanup_outputs(conn: Any) -> None:
    for table in ("research_ethics_approvals", "research_publications"):
        conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm71-%'"))  # noqa: S608


def cleanup_writes(conn: Any) -> None:
    """Remove grants and projects the write tests created through the API (NEX-489)."""
    conn.execute(text("DELETE FROM research_grants WHERE tenant_id = 'ten-nb' AND id LIKE 'rgr-%'"))
    conn.execute(text("DELETE FROM research_projects WHERE tenant_id = 'ten-nb' AND id LIKE 'rpr-%'"))
