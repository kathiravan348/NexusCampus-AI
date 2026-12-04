"""Survey read integration tests."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import CheckConstraint, Connection, UniqueConstraint, create_engine, insert, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from nexus.modules.m44 import models
from tests.db.m44 import BASE, DbUrls, add_survey, database, fixture_id, sign_in, viewer
from tests.fake_keycloak import FakeKeycloak


def test_survey_visibility(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    assert client.get(BASE).status_code == 401
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            learner = viewer(db, "learner")
            guardian = viewer(db, "guardian")
            learners = add_survey(db, staff, "learner-visible")
            guardians = add_survey(db, staff, "guardian-visible", audience="guardians")
            staff_only = add_survey(db, staff, "staff-visible", audience="staff")
            draft = add_survey(db, staff, "draft", status="draft")
            hidden_tenant = add_survey(db, viewer(db, "staff", institution="ins-ls"), "other-tenant")
        sign_in(client, kc, learner)
        detail = client.get(f"{BASE}/{learners}")
        assert detail.status_code == 200
        assert detail.json()["questions"] == [
            {
                "id": f"{learners}-rating",
                "type": "rating",
                "prompt": "How was the class?",
                "required": True,
                "scaleMax": 5,
            },
            {
                "id": f"{learners}-text",
                "type": "text",
                "prompt": "What could improve?",
                "required": False,
                "maxLength": 100,
            },
        ]
        assert client.get(f"{BASE}/{guardians}").status_code == 404
        assert client.get(f"{BASE}/{draft}").status_code == 404
        assert client.get(f"{BASE}/{hidden_tenant}").status_code == 404
        assert client.get(f"{BASE}/{learners}/results").status_code == 403
        assert client.get(f"{BASE}/{learners}/themes").status_code == 403
        assert client.get(f"{BASE}/answered").json() == {"surveyIds": []}
        assert client.get(BASE, params={"page": 0}).status_code == 400
        sign_in(client, kc, guardian)
        assert client.get(f"{BASE}/{guardians}").status_code == 200
        assert client.get(f"{BASE}/{learners}").status_code == 404
        sign_in(client, kc, staff)
        assert client.get(f"{BASE}/{staff_only}").status_code == 200
        assert client.get(f"{BASE}/{draft}").status_code == 404
        with engine.begin() as db:
            role = fixture_id("manager")
            args = {"role": role, "tenant": staff.tenant, "user": staff.user, "institution": staff.institution}
            db.execute(
                text("""
                INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds)
                VALUES (:role, :tenant, 'Survey manager', false, ARRAY['institution'])
            """),
                args,
            )
            db.execute(
                text("""
                INSERT INTO role_permissions (role_id, tenant_id, permission_code)
                VALUES (:role, :tenant, 'm44.survey.manage')
            """),
                args,
            )
            db.execute(
                text("""
                INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id,
                    effective_from, granted_by)
                VALUES (:role, :tenant, :user, :role, 'institution', :institution, '2026-01-01', :user)
            """),
                args,
            )
        assert client.get(f"{BASE}/{draft}").status_code == 200
        page = client.get(BASE, params={"pageSize": 1}).json()
        assert page["pageSize"] == 1 and page["total"] >= 4
        next_page = client.get(BASE, params={"page": 2, "pageSize": 1}).json()
        assert page["items"][0]["id"] < next_page["items"][0]["id"]


def _rating(db: Connection, tenant: str, survey: str, respondent: str, rating: int) -> None:
    response_id = f"result-{uuid4()}"
    db.execute(
        insert(models.SurveyResponse),
        {
            "id": response_id,
            "tenant_id": tenant,
            "survey_id": survey,
            "respondent_profile_id": respondent,
            "anonymous": False,
            "submitted_at": datetime(2026, 11, 1, tzinfo=UTC),
            "client_id": uuid4(),
        },
    )
    db.execute(
        insert(models.SurveyAnswer),
        {
            "tenant_id": tenant,
            "response_id": response_id,
            "survey_id": survey,
            "question_id": f"{survey}-rating",
            "position": 1,
            "rating": rating,
            "option_indexes": [],
        },
    )


def _theme(db: Connection, tenant: str, survey: str, count: int) -> str:
    summary_id = f"summary-{uuid4()}"
    db.execute(
        insert(models.ThemeSummary),
        {
            "id": summary_id,
            "tenant_id": tenant,
            "survey_id": survey,
            "ai_generated": True,
            "tier": "fast",
            "summary": "Learners mention clear explanations.",
            "based_on_responses": count,
            "status": "draft",
        },
    )
    db.execute(
        insert(models.SurveyTheme),
        {
            "summary_id": summary_id,
            "tenant_id": tenant,
            "position": 1,
            "label": "Clear explanations",
            "mention_count": 2,
            "sentiment": "positive",
        },
    )
    return summary_id


def test_faculty_allowlist_and_result_threshold(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    with database(test_db) as engine:
        with engine.begin() as db:
            staff = viewer(db, "staff")
            excluded = viewer(db, "staff", offset=1)
            survey = add_survey(db, staff, "faculty", faculty=True, anonymity="named")
            db.execute(
                insert(models.SurveyResultViewer),
                {"tenant_id": staff.tenant, "survey_id": survey, "staff_profile_id": staff.profile},
            )
            for rating in (1, 3, 5, 5):
                _rating(db, staff.tenant, survey, staff.profile, rating)
            _theme(db, staff.tenant, survey, 4)
            shown = _theme(db, staff.tenant, survey, 5)
        sign_in(client, kc, excluded)
        for suffix in ["results", "themes"]:
            assert client.get(f"{BASE}/{survey}/{suffix}").status_code == 404
            assert client.get(f"{BASE}/missing/{suffix}").status_code == 404
        sign_in(client, kc, staff)
        url = f"{BASE}/{survey}/results"
        suppressed = client.get(url).json()["items"][0]
        assert suppressed == {
            "surveyId": survey,
            "questionId": f"{survey}-rating",
            "minResponsesToShow": 5,
            "responseCount": 4,
            "suppressed": True,
            "distribution": None,
            "average": None,
        }
        with engine.begin() as db:
            _rating(db, staff.tenant, survey, staff.profile, 1)
        first = client.get(url, params={"pageSize": 1}).json()
        assert first["total"] == 2
        assert first["items"][0] == {
            "surveyId": survey,
            "questionId": f"{survey}-rating",
            "minResponsesToShow": 5,
            "responseCount": 5,
            "suppressed": False,
            "distribution": {"1": 2, "3": 1, "5": 2},
            "average": 3,
        }
        second = client.get(url, params={"pageSize": 1, "page": 2}).json()["items"][0]
        assert second["questionId"] == f"{survey}-text" and second["suppressed"] and second["responseCount"] == 0
        themes = client.get(f"{BASE}/{survey}/themes").json()["items"]
        assert [theme["id"] for theme in themes] == [shown]
        assert themes[0]["aiGenerated"] is True
        assert themes[0]["themes"] == [{"label": "Clear explanations", "mentionCount": 2, "sentiment": "positive"}]


def test_migration_matches_models_and_limits_app_role(test_db: DbUrls) -> None:
    names = (
        "surveys",
        "survey_questions",
        "survey_class_groups",
        "survey_course_spaces",
        "survey_result_viewers",
        "survey_responses",
        "survey_answers",
        "survey_answered_markers",
        "theme_summaries",
        "survey_themes",
    )
    writes = {"survey_responses", "survey_answers", "survey_answered_markers"}
    with database(test_db) as engine, engine.begin() as db:
        inspector = inspect(db)
        for name in names:
            model = Base.metadata.tables[name]
            assert {col["name"]: col["nullable"] for col in inspector.get_columns(name)} == {
                col.name: col.nullable for col in model.columns
            }
            assert inspector.get_pk_constraint(name)["constrained_columns"] == [col.name for col in model.primary_key]
            assert {check["name"] for check in inspector.get_check_constraints(name)} == {
                check.name for check in model.constraints if isinstance(check, CheckConstraint)
            }
            assert {tuple(unique["column_names"]) for unique in inspector.get_unique_constraints(name)} == {
                tuple(col.name for col in unique.columns)
                for unique in model.constraints
                if isinstance(unique, UniqueConstraint)
            }
            assert {
                (tuple(ref["constrained_columns"]), ref["referred_table"], tuple(ref["referred_columns"]))
                for ref in inspector.get_foreign_keys(name)
            } == {
                (tuple(ref.column_keys), ref.referred_table.name, tuple(key.column.name for key in ref.elements))
                for ref in model.foreign_key_constraints
            }
            privileges = db.execute(
                text("""
                SELECT relrowsecurity, relforcerowsecurity,
                       has_table_privilege('nexus_app', oid, 'SELECT'), has_table_privilege('nexus_app', oid, 'INSERT'),
                       has_table_privilege('nexus_app', oid, 'UPDATE, DELETE')
                FROM pg_class WHERE relname = :table
            """),
                {"table": name},
            ).one()
            assert tuple(privileges) == (True, True, True, name in writes, False)
        staff = viewer(db, "staff")
        survey = add_survey(db, staff, "constraints")
        other = add_survey(db, viewer(db, "staff", institution="ins-ls"), "other-constraints")
        with pytest.raises(IntegrityError), db.begin_nested():
            db.execute(text("UPDATE surveys SET min_responses_to_show = 4 WHERE id = :survey"), {"survey": survey})
        with pytest.raises(IntegrityError), db.begin_nested():
            db.execute(
                text("""
                INSERT INTO survey_responses (id, tenant_id, survey_id, anonymous, submitted_at, client_id)
                VALUES ('srp_00000000000000000000000000', :tenant, :survey, true, '2026-11-01T00:00:00Z', :client)
            """),
                {"tenant": staff.tenant, "survey": survey, "client": uuid4()},
            )
        db.commit()
        app = create_engine(test_db.app_url, hide_parameters=True)
        try:
            with app.begin() as app_db:
                app_db.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": staff.tenant})
                visible = app_db.scalars(
                    text("SELECT id FROM surveys WHERE id IN (:own, :other)"), {"own": survey, "other": other}
                )
                assert list(visible) == [survey]
                assert app_db.scalar(text("SELECT m44_lock_survey(:other)"), {"other": other}) is False
        finally:
            app.dispose()
