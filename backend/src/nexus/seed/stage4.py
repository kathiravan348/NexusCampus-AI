"""Stage 4 demo rows (D122), written inside the caller's tenant transaction."""

from datetime import UTC, datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Connection, text

from nexus.seed.stage3 import Row, Sealer, _columns, _snake, _upsert

# Parents first. Fixtures already order self-referencing outcomes, posts and bookings that way.
_TABLE_GROUPS = (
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
    ("catalogueRecords", "catalogue_records"),
    ("libraryCopies", "library_copies"),
    ("loans", "loans"),
    ("holds", "holds"),
    ("libraryFines", "library_fines"),
    ("readingRecommendations", "reading_recommendations"),
    ("testSeries", "test_series", "test_series_class_groups", "test_series_tests"),
    ("testRanks", "test_ranks"),
    ("doubts", "doubts"),
    ("doubtAnswers", "doubt_answers"),
    ("weakTopicPlans", "weak_topic_plans", "weak_topic_plan_topics"),
    ("catalogueCourses", "catalogue_courses"),
    ("sessionPacks", "session_packs"),
    ("packPurchases", "pack_purchases"),
    ("classSessions", "class_sessions"),
    ("sessionBookings", "session_bookings"),
    ("levelExams", "level_exams"),
    ("practiceFeedback", "practice_feedback"),
    ("programRequirements", "program_requirements", "program_requirement_subjects"),
    ("registrationWindows", "registration_windows"),
    ("electiveRegistrations", "elective_registrations", "elective_registration_choices"),
    ("degreeAudits", "degree_audits", "degree_audit_requirements"),
    ("theses", "theses", "thesis_supervisors", "thesis_milestones"),
    ("pathAdvice", "path_advice", "path_advice_suggestions"),
    ("storeProducts", "store_products", "store_product_refs"),
    ("coupons", "coupons", "coupon_products"),
    ("affiliates", "affiliates"),
    ("storeOrders", "store_orders", "store_order_lines"),
    ("storeSubscriptions", "store_subscriptions"),
    ("affiliateConversions", "affiliate_conversions"),
    ("surveys", "surveys", "survey_questions", "survey_class_groups", "survey_course_spaces", "survey_result_viewers"),
    ("surveyResponses", "survey_responses", "survey_answers"),
    ("credentialTemplates", "credential_templates"),
    ("issuedCredentials", "issued_credentials", "issued_credential_evidence"),
    ("credentialHidden", "credential_hidden"),
    ("credentialVerifications", "credential_verifications"),
)
STAGE4_TABLES = tuple((key, table) for key, *tables in _TABLE_GROUPS for table in tables)
# The core reset already removes consents after all Stage 4 references are gone.
STAGE4_TABLES_CHILD_FIRST = tuple(table for _, table in reversed(STAGE4_TABLES) if table != "consents")

_COMPOSITE_KEYS = {
    "course_progress": ("course_space_id", "learner_id"),
    "mastery_records": ("learner_id", "outcome_id"),
    "tutor_settings": ("tenant_id", "course_space_id"),
    "learner_media_consents": ("tenant_id", "learner_id"),
    "elective_registration_choices": ("registration_id", "priority"),
    "store_product_refs": ("tenant_id", "product_id", "position"),
    "coupon_products": ("tenant_id", "coupon_id", "position"),
    "store_order_lines": ("tenant_id", "order_id", "position"),
    "survey_result_viewers": ("survey_id", "staff_profile_id"),
    "survey_answers": ("response_id", "question_id"),
    "issued_credential_evidence": ("tenant_id", "credential_id", "position"),
    "credential_hidden": ("tenant_id", "learner_id", "credential_id"),
    "credential_verifications": ("verification_code",),
}

# These contracts use natural keys, but their tables also require a server-only id.
_SURROGATE_KEYS = {
    "item_statistics": ("itemId", "testId"),
    "proctoring_settings": ("testId",),
    "milestone_progress": ("learnerId", "outcomeId"),
    "ratio_snapshots": ("classGroupId", "at"),
    "engagement_snapshots": ("learnerId", "courseSpaceId", "periodStart", "periodEnd"),
    "reading_recommendations": ("borrowerProfileId", "recordId", "createdAt"),
    "test_ranks": ("seriesId", "testId", "learnerId"),
}

# Nested list, parent reference, and member field (None when the member is already an object).
_NESTED_ROWS = {
    "test_series_class_groups": ("classGroupIds", "seriesId", "classGroupId"),
    "test_series_tests": ("testIds", "seriesId", "testId"),
    "weak_topic_plan_topics": ("topics", "planId", None),
    "program_requirement_subjects": ("subjectIds", "requirementId", "subjectId"),
    "elective_registration_choices": ("choices", "registrationId", None),
    "degree_audit_requirements": ("requirements", "auditId", None),
    "thesis_supervisors": ("supervisorStaffProfileIds", "thesisId", "staffProfileId"),
    "thesis_milestones": ("milestones", "thesisId", None),
    "path_advice_suggestions": ("suggestions", "adviceId", None),
    "store_product_refs": ("refIds", "productId", "refId"),
    "coupon_products": ("productIds", "couponId", "productId"),
    "store_order_lines": ("lines", "orderId", None),
    "survey_questions": ("questions", "surveyId", None),
    "survey_class_groups": ("targetClassGroupIds", "surveyId", "classGroupId"),
    "survey_course_spaces": ("targetCourseSpaceIds", "surveyId", "courseSpaceId"),
    "survey_result_viewers": ("resultViewerProfileIds", "surveyId", "staffProfileId"),
    "survey_answers": ("answers", "responseId", None),
    "issued_credential_evidence": ("evidenceEntryIds", "credentialId", "portfolioEntryId"),
}
_POSITION_KEYS = {
    table: (_snake(parent), "position") for table, (_, parent, _) in _NESTED_ROWS.items() if table != "survey_questions"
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


def _with_surrogate_id(table: str, row: Row) -> Row:
    natural_key = ":".join(row[key] or "" for key in _SURROGATE_KEYS[table])
    prefix = "item-statistic" if table == "item_statistics" else table
    name = f"nexus-demo:{prefix}:{row['tenantId']}:{natural_key}"
    return {**row, "id": str(uuid5(NAMESPACE_URL, name))}


def _media_item(row: Row) -> Row:
    caption = row["aiCaption"]
    return {
        **row,
        "aiCaptionText": caption["text"] if caption else None,
        "aiCaptionTier": caption["tier"] if caption else None,
    }


def _survey_response(row: Row) -> Row:
    if not row["anonymous"]:
        return row
    day = datetime.fromisoformat(row["submittedAt"][:10]).replace(tzinfo=UTC)
    # A ULID encodes UTC midnight in its first 48 bits. The suffix is stable across seed runs.
    suffix = uuid5(NAMESPACE_URL, f"nexus-demo:survey-response:{row['tenantId']}:{row['id']}").int
    value = (int(day.timestamp() * 1000) << 80) | (suffix & ((1 << 80) - 1))
    alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    response_id = "".join(alphabet[(value >> shift) & 31] for shift in range(125, -1, -5))
    return {**row, "id": f"srp_{response_id}", "submittedAt": day, "respondentProfileId": None, "deviceId": None}


def _nested_rows(table: str, row: Row) -> list[Row]:
    field, parent_key, member_key = _NESTED_ROWS[table]
    common: Row = {"tenantId": row["tenantId"], parent_key: row["id"]}
    if table == "survey_answers":
        common["surveyId"] = row["surveyId"]
    return [
        {**(member if member_key is None else {member_key: member}), **common, "position": position}
        for position, member in enumerate(row[field], 1)
    ]


def _store_learner(conn: Connection, row: Row) -> Row:
    if row["learnerProfileId"] is None:
        return row
    learner_id = conn.execute(
        text("SELECT id FROM learners WHERE tenant_id = :tenant_id AND role_profile_id = :profile_id"),
        {"tenant_id": row["tenantId"], "profile_id": row["learnerProfileId"]},
    ).scalar_one()
    return {**row, "learnerProfileId": learner_id}


def _upsert_composite(conn: Connection, table: str, keys: tuple[str, ...], row: Row) -> None:
    # Table and column names come from the fixed mapping and the database schema, never bound values.
    columns = ", ".join(row)
    binds = ", ".join(f":{name}" for name in row)
    conflict = ", ".join(keys)
    updates = ", ".join(f"{name} = EXCLUDED.{name}" for name in row if name not in (*keys, "tenant_id"))
    action = f"UPDATE SET {updates}" if updates else "NOTHING"
    conn.execute(
        text(
            f"INSERT INTO {table} ({columns}) VALUES ({binds}) "  # noqa: S608
            f"ON CONFLICT ({conflict}) DO {action}"
        ),
        row,
    )


def seed_stage4(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert the tenant's Stage 4 rows and return the number written per table."""
    counts: dict[str, int] = {}
    for key, table in STAGE4_TABLES:
        rows = [row for row in data.get(key, []) if row["tenantId"] == tenant_id]
        if key == "surveyResponses":
            rows = [_survey_response(row) for row in rows]
        if table in _NESTED_ROWS:
            rows = [child for row in rows for child in _nested_rows(table, row)]
        if not rows:
            continue
        columns = _columns(conn, table)
        for row in rows:
            if table == "test_attempts":
                row = _test_attempt(data, row)
            elif table in _SURROGATE_KEYS:
                row = _with_surrogate_id(table, row)
            elif table == "media_items":
                row = _media_item(row)
            elif table == "learner_media_consents":
                row = {**row, "answerKeys": []}
            elif table == "interventions":
                row = {**row, "requestKeys": []}
            elif table in ("store_orders", "store_subscriptions"):
                row = _store_learner(conn, row)
            record = {
                name: sealer.seal(tenant_id, table, name, value)
                for name, value in ((_snake(key), value) for key, value in row.items())
                if name in columns
            }
            keys = _COMPOSITE_KEYS.get(table, _POSITION_KEYS.get(table))
            if table == "pickup_checks":
                names = ", ".join(f'"{name}"' for name in record)
                binds = ", ".join(f":{name}" for name in record)
                conn.execute(
                    text(f"INSERT INTO pickup_checks ({names}) VALUES ({binds}) ON CONFLICT (id) DO NOTHING"),  # noqa: S608
                    record,
                )
            elif keys is not None:
                _upsert_composite(conn, table, keys, record)
            else:
                _upsert(conn, table, columns, record)
        counts[table] = len(rows)
    return counts
