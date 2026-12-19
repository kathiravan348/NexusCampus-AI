"""M65 isolated test data."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, text

from tests.db.m64 import activities_db as activities_db


@pytest.fixture
def sports_db(activities_db: Engine) -> Iterator[Engine]:
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            for table in ("training_attendance", "match_contributions"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            for table in (
                "fitness_records",
                "training_attendance",
                "training_sessions",
                "match_contributions",
                "sport_fixtures",
                "sport_team_squad",
                "sport_team_coaches",
                "sport_teams",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("training_attendance", "match_contributions"):
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))


def team_input(staff_id: str) -> dict[str, object]:
    return {
        "sport": "Football",
        "name": "Senior football",
        "ageGroup": None,
        "gender": "mixed",
        "coachStaffProfileIds": [staff_id],
        "active": True,
    }
