"""What only a coaching academy has (NEX-906): mock tests, ranks, doubts and reports to parents."""

from collections import defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo.load import plan_rows
from nexus.demo.run import INSTITUTIONS
from nexus.modules.m40 import schemas as m40

SHAPES: dict[str, type[Contract]] = {
    "test_series": m40.TestSeriesOut,
    "test_ranks": m40.TestRankOut,
    "doubts": m40.DoubtOut,
    "doubt_answers": m40.DoubtAnswerOut,
    "weak_topic_plans": m40.WeakTopicPlanOut,
    "parent_reports": m40.ParentReportOut,
}
LISTS: dict[str, dict[str, Any]] = {
    "test_series": {"class_group_ids": ["clg-1"], "test_ids": ["tst-1"]},
    "weak_topic_plans": {"topics": [{"outcome_id": "out-1", "reason": "Few.", "suggested_item_count": 1}]},
}


@pytest.fixture(scope="module")
def rows() -> dict[str, list[dict[str, Any]]]:
    found: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for table, content in plan_rows(INSTITUTIONS["academy"], date(2026, 12, 28))[0]:
        found[table] += content
    return found


def test_the_product_can_read_the_rows(rows: dict[str, list[dict[str, Any]]]) -> None:
    for table, shape in SHAPES.items():
        assert rows[table]
        empty = dict.fromkeys(shape.model_fields) | LISTS.get(table, {})
        for row in rows[table][:: max(1, len(rows[table]) // 300)]:
            shape.model_validate(SimpleNamespace(**{**empty, **row}), from_attributes=True)


def test_ranks_follow_from_the_attempts(rows: dict[str, list[dict[str, Any]]]) -> None:
    scores: dict[str, dict[str, Any]] = defaultdict(dict)
    mocks = {row["test_id"] for row in rows["test_series_tests"]}
    for row in rows["test_attempts"]:
        if row["test_id"] in mocks:
            scores[row["test_id"]][row["learner_id"]] = row["score_points"]
    assert sum(map(len, scores.values())) == len(rows["test_ranks"])
    for row in rows["test_ranks"][::97]:
        mine = scores[row["test_id"]]
        assert row["score_points"] == mine[row["learner_id"]]
        assert row["rank"] == 1 + sum(one > row["score_points"] for one in mine.values())
        assert row["participants"] == len(mine)
        assert float(row["score_points"]) == sum(part["scorePoints"] for part in row["section_scores"])


def test_kept_answers_add_up_to_the_score(rows: dict[str, list[dict[str, Any]]]) -> None:
    mocks = {row["test_id"] for row in rows["test_series_tests"]}
    total: dict[str, Any] = defaultdict(int)
    for row in rows["test_responses"]:
        total[row["attempt_id"]] += row["auto_score"]
    kept = [row for row in rows["test_attempts"] if row["test_id"] in mocks and row["id"] in total]
    assert len(kept) > 1_000
    assert all(total[row["id"]] == row["score_points"] for row in kept)


def test_an_answer_fits_the_state_of_its_doubt(rows: dict[str, list[dict[str, Any]]]) -> None:
    kinds: dict[str, set[str]] = defaultdict(set)
    for row in rows["doubt_answers"]:
        kinds[row["doubt_id"]].add(row["kind"])
    for row in rows["doubts"]:
        found = kinds[row["id"]]
        assert ("staff" in found) == (row["status"] in ("answered", "closed"))
        assert row["status"] != "open" or not found
        assert row["status"] != "ai_answered" or found == {"ai"}


def test_reports_name_real_days_and_tests(rows: dict[str, list[dict[str, Any]]]) -> None:
    for row in rows["parent_reports"]:
        assert 0 <= row["attendance_bps"] <= 10_000
        assert (row["tests_taken"] == 0) == (row["average_percentile_bps"] is None)
    assert min(row["attendance_bps"] for row in rows["parent_reports"]) < 9_000
