"""Shared DB row helpers for M72 tests (NEX-455)."""

import json
from typing import Any

from sqlalchemy import text

ROBERT = "rp-nb-robert-staff"
AI_SECTIONS: list[dict[str, Any]] = [
    {
        "criterionId": "m72-cr-2",
        "body": "Second",
        "aiDrafted": False,
        "reviewedByStaffProfileId": None,
        "reviewedAt": None,
    },
    {
        "criterionId": "m72-cr-1",
        "body": "Drafted by AI",
        "aiDrafted": True,
        "reviewedByStaffProfileId": None,
        "reviewedAt": None,
    },
]
_REVIEWED = [
    {
        "criterionId": "m72-cr-nb",
        "body": "Done",
        "aiDrafted": True,
        "reviewedByStaffProfileId": ROBERT,
        "reviewedAt": "2026-11-02T00:00:00Z",
    }
]
_FRAMEWORK = (
    "INSERT INTO accreditation_frameworks (id, tenant_id, code, name, authority, country, institution_types, "
    "version, status, demo) VALUES (:id, :t, :code, 'Framework', 'Authority', NULL, CAST(:types AS text[]), '1', "
    ":status, true)"
)
_CRITERION = (
    "INSERT INTO accreditation_criteria (id, framework_id, parent_id, code, title, description, weight, sort_order) "
    "VALUES (:id, :fw, :parent, :code, 'Criterion', NULL, :weight, :sort)"
)
_LINK = (
    "INSERT INTO accreditation_evidence_links (id, tenant_id, institution_id, criterion_id, client_id, "
    "source_module, source_entity, source_id, file_id, summary, ai_suggested, status, reviewed_by_staff_profile_id, "
    "reviewed_at, created_at, updated_at) VALUES (:id, :t, :ins, :cr, NULL, 'M71', :entity, :source, :file, "
    "'Evidence', :ai, :status, :by, :at, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')"
)
_REPORT = (
    "INSERT INTO accreditation_self_study_reports (id, tenant_id, institution_id, framework_id, cycle_label, status, "
    "sections, approved_by_staff_profile_id, approved_at, created_at, updated_at) VALUES (:id, :t, :ins, :fw, "
    "'2026 cycle', :status, CAST(:sections AS jsonb), :by, :at, '2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z')"
)


def _fw(row_id: str, tenant: str | None, status: str, types: str) -> dict[str, Any]:
    return {"id": row_id, "t": tenant, "code": row_id.upper().removeprefix("M72-"), "types": types, "status": status}


def _cr(row_id: str, framework: str, parent: str | None = None, sort: int = 0) -> dict[str, Any]:
    return {
        "id": row_id,
        "fw": framework,
        "parent": parent,
        "code": row_id.removeprefix("m72-cr-"),
        "weight": 12.5 if parent is None else None,
        "sort": sort,
    }


def _link(row_id: str, tenant: str, ins: str, criterion: str, status: str) -> dict[str, Any]:
    decided = status != "proposed"
    return {
        "id": row_id,
        "t": tenant,
        "ins": ins,
        "cr": criterion,
        "entity": None if not decided else "research_project",
        "source": None if not decided else "m71-src",
        "file": None if decided else "file-m72-1",
        "ai": not decided,
        "status": status,
        "by": (ROBERT if tenant == "ten-nb" else "rp-ls-priya-staff") if decided else None,
        "at": "2026-11-02T00:00:00Z" if decided else None,
    }


def _report(row_id: str, tenant: str, ins: str, framework: str, status: str, sections: list[Any]) -> dict[str, Any]:
    decided = status == "approved"
    return {
        "id": row_id,
        "t": tenant,
        "ins": ins,
        "fw": framework,
        "status": status,
        "sections": json.dumps(sections),
        "by": ROBERT if decided else None,
        "at": "2026-11-03T00:00:00Z" if decided else None,
    }


def seed(conn: Any) -> None:
    """Global frameworks, ten-nb (M72 is on there) rows and one of each for ten-ls (tenant B)."""
    conn.execute(
        text(_FRAMEWORK),
        [
            _fw("m72-fw-global", None, "active", "{he,k12}"),
            _fw("m72-fw-draft", None, "draft", "{he}"),
            _fw("m72-fw-k12", None, "active", "{k12}"),
            _fw("m72-fw-nb", "ten-nb", "active", "{he}"),
            _fw("m72-fw-ls", "ten-ls", "active", "{ey}"),
        ],
    )
    conn.execute(
        text(_CRITERION),
        [
            _cr("m72-cr-1", "m72-fw-global", sort=1),
            _cr("m72-cr-2", "m72-fw-global", sort=2),
            _cr("m72-cr-1a", "m72-fw-global", "m72-cr-1", sort=3),
            _cr("m72-cr-d", "m72-fw-draft"),
            _cr("m72-cr-k12", "m72-fw-k12"),
            _cr("m72-cr-nb", "m72-fw-nb"),
            _cr("m72-cr-ls", "m72-fw-ls"),
        ],
    )
    conn.execute(
        text(_LINK),
        [
            _link("m72-ael-acc", "ten-nb", "ins-nb", "m72-cr-1", "accepted"),
            _link("m72-ael-prop", "ten-nb", "ins-nb", "m72-cr-1", "proposed"),
            _link("m72-ael-ls", "ten-ls", "ins-ls", "m72-cr-ls", "accepted"),
        ],
    )
    conn.execute(
        text(_REPORT),
        [
            _report("m72-rep-draft", "ten-nb", "ins-nb", "m72-fw-global", "drafting", AI_SECTIONS),
            _report("m72-rep-appr", "ten-nb", "ins-nb", "m72-fw-nb", "approved", _REVIEWED),
            _report(
                "m72-rep-ls",
                "ten-ls",
                "ins-ls",
                "m72-fw-ls",
                "drafting",
                [
                    {
                        **_REVIEWED[0],
                        "criterionId": "m72-cr-ls",
                        "aiDrafted": False,
                        "reviewedByStaffProfileId": None,
                        "reviewedAt": None,
                    }
                ],
            ),
        ],
    )


def cleanup(conn: Any) -> None:
    conn.execute(text("DELETE FROM accreditation_self_study_reports WHERE id LIKE 'm72-%'"))
    conn.execute(text("DELETE FROM accreditation_evidence_links WHERE id LIKE 'm72-%' OR criterion_id LIKE 'm72-%'"))
    conn.execute(text("DELETE FROM accreditation_criteria WHERE id LIKE 'm72-%' AND parent_id IS NOT NULL"))
    conn.execute(text("DELETE FROM accreditation_criteria WHERE id LIKE 'm72-%'"))
    conn.execute(text("DELETE FROM accreditation_frameworks WHERE id LIKE 'm72-%'"))
