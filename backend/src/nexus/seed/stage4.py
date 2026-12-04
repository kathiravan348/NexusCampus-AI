"""Stage 4 demo rows (D122), written inside the caller's tenant transaction."""

from datetime import datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, text

from nexus.seed.stage3 import Row, Sealer, _columns, _snake, _upsert

# Parents first. Self-referencing outcomes and posts already follow parent-first order in the fixtures.
STAGE4_TABLES = (
    ("outcomeFrameworks", "outcome_frameworks"),
    ("outcomes", "outcomes"),
    ("outcomeMappings", "outcome_mappings"),
    ("syllabusUnits", "syllabus_units"),
    ("lessonPlans", "lesson_plans"),
    ("coverageEntries", "coverage_entries"),
    ("courseSpaces", "course_spaces"),
    ("courseModules", "course_modules"),
    ("courseItems", "course_items"),
    ("courseProgress", "course_progress"),
    ("discussionThreads", "discussion_threads"),
    ("discussionPosts", "discussion_posts"),
    ("contentAssets", "content_assets"),
    ("contentItems", "content_items"),
    ("contentAttempts", "content_attempts"),
    ("assignments", "assignments"),
    ("assignmentSubmissions", "assignment_submissions"),
    ("submissionFeedback", "submission_feedback"),
    ("aiMarkingSuggestions", "ai_marking_suggestions"),
    ("peerReviews", "peer_reviews"),
    ("originalitySignals", "originality_signals"),
    ("questionBanks", "question_banks"),
    ("questionItems", "question_items"),
    ("onlineTests", "online_tests"),
    ("testAttempts", "test_attempts"),
    ("testResponses", "test_responses"),
    ("itemStatistics", "item_statistics"),
    ("proctoringSettings", "proctoring_settings"),
    ("proctoringSessions", "proctoring_sessions"),
    ("recordingSegments", "recording_segments"),
    ("proctoringFlags", "proctoring_flags"),
    ("masteryRecords", "mastery_records"),
    ("tutorSettings", "tutor_settings"),
    ("tutorSessions", "tutor_sessions"),
    ("tutorMessages", "tutor_messages"),
    ("liveSessions", "live_sessions"),
    ("liveJoins", "live_joins"),
    ("liveRecordings", "live_recordings"),
    ("liveSummaries", "live_summaries"),
    ("learningPaths", "learning_paths"),
    ("mediaSharingConsents", "consents"),
    ("learnerMediaConsents", "learner_media_consents"),
    ("mediaItems", "media_items"),
    ("diaryEntries", "diary_entries"),
    ("observations", "observations"),
    ("milestoneProgress", "milestone_progress"),
    ("pickupChecks", "pickup_checks"),
    ("ratioSnapshots", "ratio_snapshots"),
    ("daySummaries", "day_summaries"),
    ("supportPlans", "support_plans"),
    ("supportGoals", "support_goals"),
    ("supportAccommodations", "support_accommodations"),
    ("supportSessions", "support_sessions"),
    ("supportGoalProgress", "support_goal_progress"),
    ("engagementSnapshots", "engagement_snapshots"),
    ("riskScores", "risk_scores"),
    ("interventions", "interventions"),
    ("portfolios", "portfolios"),
    ("portfolioEntries", "portfolio_entries"),
)
# The core reset already removes consents after all Stage 4 references are gone.
STAGE4_TABLES_CHILD_FIRST = tuple(table for _, table in reversed(STAGE4_TABLES) if table != "consents")

_COMPOSITE_KEYS = {
    "course_progress": ("course_space_id", "learner_id"),
    "mastery_records": ("learner_id", "outcome_id"),
    "tutor_settings": ("tenant_id", "course_space_id"),
    "learner_media_consents": ("tenant_id", "learner_id"),
}

# These contracts use natural keys, but their tables also require a server-only id.
_SURROGATE_KEYS = {
    "proctoring_settings": ("testId",),
    "milestone_progress": ("learnerId", "outcomeId"),
    "ratio_snapshots": ("classGroupId", "at"),
    "engagement_snapshots": ("learnerId", "courseSpaceId", "periodStart", "periodEnd"),
}


def _test_attempt(data: Row, row: Row) -> Row:
    if row["status"] != "in_progress":
        return row
    tenant_id = row["tenantId"]
    test = next(test for test in data["onlineTests"] if test["tenantId"] == tenant_id and test["id"] == row["testId"])
    items = {item["id"]: item for item in data["questionItems"] if item["tenantId"] == tenant_id}
    # The unfinished demo attempt uses a timed paper with fixed sections and no option shuffle.
    if test["shuffleOptions"] or test["timeLimitMinutes"] is None or any(s["pool"] for s in test["sections"]):
        raise ValueError("An unfinished demo attempt needs a fixed, timed paper with options in fixture order")
    started = datetime.fromisoformat(row["startedAt"])
    deadline = min(started + timedelta(minutes=test["timeLimitMinutes"]), datetime.fromisoformat(test["closesAt"]))
    delivery = [
        {
            "id": section["id"],
            "title": section["title"],
            "items": [_question_delivery(items[item_id]) for item_id in section["itemIds"]],
        }
        for section in test["sections"]
    ]
    return {**row, "delivery": delivery, "deadlineAt": deadline}


def _question_delivery(item: Row) -> Row:
    return {
        "id": item["id"],
        "kind": item["kind"],
        "stem": item["stem"],
        "language": item["language"],
        "options": [{"id": option["id"], "text": option["text"]} for option in item["options"]],
        "maxPoints": item["maxPoints"],
        "negativePoints": item["negativePoints"],
    }


def _item_statistic(row: Row) -> Row:
    # The mock has a natural key. The database also requires a stable, opaque primary key.
    name = f"nexus-demo:item-statistic:{row['tenantId']}:{row['itemId']}:{row['testId'] or ''}"
    return {**row, "id": str(uuid5(NAMESPACE_URL, name))}


def _with_surrogate_id(table: str, row: Row) -> Row:
    natural_key = ":".join(row[key] or "" for key in _SURROGATE_KEYS[table])
    name = f"nexus-demo:{table}:{row['tenantId']}:{natural_key}"
    return {**row, "id": str(uuid5(NAMESPACE_URL, name))}


def _media_item(row: Row) -> Row:
    caption = row["aiCaption"]
    return {
        **row,
        "aiCaptionText": caption["text"] if caption else None,
        "aiCaptionTier": caption["tier"] if caption else None,
    }


def _upsert_composite(conn: Connection, table: str, keys: tuple[str, ...], row: Row) -> None:
    # Table and column names come from the fixed mapping and the database schema, never bound values.
    columns = ", ".join(row)
    binds = ", ".join(f":{name}" for name in row)
    conflict = ", ".join(keys)
    updates = ", ".join(f"{name} = EXCLUDED.{name}" for name in row if name not in (*keys, "tenant_id"))
    conn.execute(
        text(
            f"INSERT INTO {table} ({columns}) VALUES ({binds}) "  # noqa: S608
            f"ON CONFLICT ({conflict}) DO UPDATE SET {updates}"
        ),
        row,
    )


def seed_stage4(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert the tenant's Stage 4 rows and return the number written per table."""
    counts: dict[str, int] = {}
    for key, table in STAGE4_TABLES:
        rows = [row for row in data.get(key, []) if row["tenantId"] == tenant_id]
        if not rows:
            continue
        columns = _columns(conn, table)
        for row in rows:
            if table == "test_attempts":
                row = _test_attempt(data, row)
            elif table == "item_statistics":
                row = _item_statistic(row)
            elif table in _SURROGATE_KEYS:
                row = _with_surrogate_id(table, row)
            elif table == "media_items":
                row = _media_item(row)
            elif table == "learner_media_consents":
                row = {**row, "answerKeys": []}
            elif table == "interventions":
                row = {**row, "requestKeys": []}
            record = {
                name: sealer.seal(tenant_id, table, name, value)
                for name, value in ((_snake(key), value) for key, value in row.items())
                if name in columns
            }
            if table in _COMPOSITE_KEYS:
                _upsert_composite(conn, table, _COMPOSITE_KEYS[table], record)
            else:
                _upsert(conn, table, columns, record)
        counts[table] = len(rows)
    return counts
