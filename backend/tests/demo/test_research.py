"""The research of the university (M71, NEX-907), worked out for a small one."""

from collections import defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo.load import plan_rows
from nexus.modules.m71 import schemas as m71
from tests.demo.schools import TESTED

SHAPES: dict[str, type[Contract]] = {
    "research_projects": m71.ResearchProjectOut,
    "research_grants": m71.ResearchGrantOut,
    "research_budget_lines": m71.ResearchBudgetLineOut,
    "research_publications": m71.ResearchPublicationOut,
    "research_ethics_approvals": m71.ResearchEthicsApprovalOut,
}


@pytest.fixture(scope="module")
def rows() -> dict[str, list[dict[str, Any]]]:
    found: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for table, content in plan_rows(TESTED["university"], date(2026, 12, 28))[0]:
        found[table] += content
    return found


def test_the_product_can_read_the_rows(rows: dict[str, list[dict[str, Any]]]) -> None:
    for table, shape in SHAPES.items():
        assert rows[table], table
        for row in rows[table]:
            shape.model_validate(SimpleNamespace(**{**dict.fromkeys(shape.model_fields), **row}), from_attributes=True)


def test_money_and_time_of_a_grant_fit(rows: dict[str, list[dict[str, Any]]]) -> None:
    lines: dict[str, int] = defaultdict(int)
    for row in rows["research_budget_lines"]:
        lines[row["grant_id"]] += row["budget_amount"]
    for row in rows["research_grants"]:
        given = row["awarded_amount"]
        assert (given is not None) == (row["status"] in ("awarded", "closed"))
        assert row["updated_at"] >= row["created_at"]
        if given:
            assert lines[row["id"]] == given <= row["requested_amount"]
            assert row["starts_on"] < row["ends_on"]


def test_papers_and_approvals_belong_to_projects_that_have_begun(rows: dict[str, list[dict[str, Any]]]) -> None:
    begun = {
        row["id"]: row["start_on"] for row in rows["research_projects"] if row["status"] in ("active", "completed")
    }
    for row in rows["research_publications"]:
        assert row["project_id"] in begun
        assert row["updated_at"] >= row["created_at"]
        assert row["published_on"] is None or row["published_on"] <= date(2026, 12, 28)
    for row in rows["research_ethics_approvals"]:
        assert row["updated_at"] >= row["submitted_at"] >= row["created_at"]


def test_the_team_works_and_studies_here(rows: dict[str, list[dict[str, Any]]]) -> None:
    here = {row["id"] for row in rows["role_profiles"]} | {row["id"] for row in rows["learners"]}
    for row in rows["research_projects"]:
        assert row["team"][0]["role"] == "principal_investigator"
        assert {one["staffProfileId"] for one in row["team"]} | set(row["learner_ids"]) <= here
