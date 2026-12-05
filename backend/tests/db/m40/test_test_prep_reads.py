"""M40 reads, contract shapes and database policy coverage."""

from typing import cast

from fastapi.testclient import TestClient
from sqlalchemy import Engine, Table, inspect, text

from nexus.modules.m40 import models
from tests.db.m40 import ANSWER_TEXT, DOUBT_TEXT, REPORT_TEXT, TENANT, Data, tenant_context
from tests.db.m40 import app_db as app_db
from tests.db.m40 import data as data
from tests.db.m40 import owner as owner
from tests.db.m40 import staff as staff


def test_m40_read_routes(staff: TestClient, data: Data, owner: Engine) -> None:
    series = staff.get(data.path("test-series")).json()
    item = next(item for item in series["items"] if item["id"] == data.id("series"))
    fields = "id tenantId institutionId code name targetExam classGroupIds testIds status createdAt updatedAt"
    assert set(item) == set(fields.split())
    order = [data.id("series-b"), data.id("series-a")]
    assert item["testIds"] == item["classGroupIds"] == order

    rank = staff.get(data.path("test-series/{series}/ranks")).json()["items"][0]
    fields = (
        "tenantId seriesId testId learnerId scorePoints maxPoints participants rank percentileBps "
        "sectionScores publishedAt"
    )
    assert set(rank) == set(fields.split())
    assert rank["scorePoints"] == rank["sectionScores"][0]["scorePoints"] == -0.33
    assert rank["publishedAt"].endswith("Z")

    for path, suffix, fields in (
        (
            "doubts",
            "doubt",
            "id tenantId learnerId courseSpaceId questionItemId subjectId text attachmentCount status clientId "
            "deviceId createdAt",
        ),
        (
            "weak-topic-plans",
            "plan",
            "id tenantId learnerId seriesId aiGenerated tier topics status sharedByStaffProfileId sharedAt createdAt",
        ),
        (
            "parent-reports",
            "report",
            "id tenantId learnerId seriesId periodStart periodEnd testsTaken averagePercentileBps attendanceBps "
            "teacherComment status sentByStaffProfileId sentAt",
        ),
    ):
        response = staff.get(data.path(path), params={"learnerId": data.id("learner")})
        assert response.status_code == 200
        envelope = response.json()
        assert set(envelope) == {"items", "total", "page", "pageSize"}
        assert envelope["total"] == len(envelope["items"]) == 1
        assert envelope["items"][0]["id"] == data.id(suffix)
        assert set(envelope["items"][0]) == set(fields.split())
        for learner in ("absent", data.id("foreign-learner")):
            assert staff.get(data.path(path), params={"learnerId": learner}).status_code == 404

    answer = staff.get(data.path("doubts/{doubt}/answers")).json()["items"][0]
    fields = (
        "id tenantId doubtId kind text aiGenerated tier sources answeredByStaffProfileId verifiedByStaffProfileId "
        "createdAt"
    )
    assert set(answer) == set(fields.split())
    assert answer["aiGenerated"] is True
    assert answer["sources"][0]["recordId"] == "item-example"
    assert answer["text"] == ANSWER_TEXT

    pages = [staff.get(data.path("doubts"), params={"page": page, "pageSize": 1}).json() for page in (1, 2)]
    all_doubts = staff.get(data.path("doubts")).json()
    assert next(row["text"] for row in all_doubts["items"] if row["id"] == data.id("doubt")) == DOUBT_TEXT
    reports = staff.get(data.path("parent-reports"), params={"learnerId": data.id("learner")}).json()
    assert reports["items"][0]["teacherComment"] == REPORT_TEXT
    with owner.connect() as db:
        sealed = db.execute(
            text("""
                SELECT d.text, a.text, r.teacher_comment
                FROM doubts AS d JOIN doubt_answers AS a ON a.doubt_id = d.id
                JOIN parent_reports AS r ON r.learner_id = d.learner_id
                WHERE d.id = :id
            """),
            {"id": data.id("doubt")},
        ).one()
        assert all(value.startswith("v1:") for value in sealed)
    ids = [row["id"] for row in all_doubts["items"]]
    assert ids == sorted(ids)
    assert all(row["tenantId"] == TENANT for row in all_doubts["items"])
    assert [p["items"][0]["id"] for p in pages] == ids[:2]
    assert all(p["pageSize"] == 1 and p["total"] == all_doubts["total"] for p in pages)
    assert staff.get(data.path("test-series"), params={"pageSize": 0}).status_code == 400
    for path in (
        f"test-series/{data.id('foreign-series')}/ranks",
        "test-series/missing/ranks",
        f"doubts/{data.id('foreign-doubt')}/answers",
        "doubts/missing/answers",
    ):
        assert staff.get(data.path(path)).status_code == 404


def test_m40_unreadable_doubt_fails_without_text(staff: TestClient, data: Data, owner: Engine) -> None:
    with owner.begin() as db:
        # A correctly shaped ciphertext still fails authentication if copied from another field.
        db.execute(
            text("UPDATE doubts SET text = (SELECT text FROM doubt_answers WHERE id = :answer) WHERE id = :doubt"),
            {"answer": data.id("ai"), "doubt": data.id("doubt")},
        )
    response = staff.get(data.path("doubts"), params={"learnerId": data.id("learner")})
    assert response.status_code == 500 and response.json()["error"]["code"] == "internal"
    assert ANSWER_TEXT not in response.text and DOUBT_TEXT not in response.text and "v1:" not in response.text


def test_m40_tables_match_models_and_force_rls(owner: Engine, app_db: Engine, data: Data) -> None:
    inspector = inspect(owner)
    for model in (
        models.TestSeries,
        models.TestSeriesClassGroup,
        models.TestSeriesTest,
        models.TestRank,
        models.Doubt,
        models.DoubtAnswer,
        models.WeakTopicPlan,
        models.WeakTopic,
        models.ParentReport,
    ):
        table = cast(Table, model.__table__)
        actual = {column["name"]: column["nullable"] for column in inspector.get_columns(table.name)}
        assert actual == {column.name: column.nullable for column in table.columns}
        with owner.connect() as db:
            policy = db.execute(
                text("""
                    SELECT c.relrowsecurity, c.relforcerowsecurity, p.polname
                    FROM pg_class c JOIN pg_policy p ON p.polrelid = c.oid WHERE c.relname = :table
                """),
                {"table": table.name},
            ).one()
        assert tuple(policy) == (True, True, "tenant_isolation")

    with app_db.begin() as db:
        assert db.scalar(text("SELECT count(*) FROM doubts")) == 0
        tenant_context(db, TENANT)
        query = text("SELECT id FROM doubts WHERE id IN (:own, :foreign) ORDER BY id")
        assert db.scalars(query, {"own": data.id("doubt"), "foreign": data.id("foreign-doubt")}).all() == [
            data.id("doubt")
        ]
