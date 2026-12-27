"""Six people can sign in to the demo, each with their own rights and nothing more (NEX-889)."""

import json
from datetime import date
from typing import Any

import pytest
from pydantic import SecretStr

from nexus.core.permissions import CODES
from nexus.demo import accounts, roles, sign_in
from nexus.demo.calendar import academic_years
from nexus.demo.load import DemoFailed
from nexus.demo.matric import MATRIC
from nexus.demo.people import build
from nexus.demo.rows import tables
from nexus.settings import Settings

TODAY = date(2026, 12, 28)
YEARS = academic_years(TODAY)
Rows = dict[str, list[dict[str, Any]]]


@pytest.fixture(scope="module")
def made() -> tuple[list[accounts.Account], Rows]:
    community = build(MATRIC, YEARS)
    chosen = accounts.choose(MATRIC, YEARS, community)
    core = dict(tables(MATRIC, YEARS, community, TODAY))
    return chosen, {**core, **dict(accounts.tables(MATRIC, YEARS, community, chosen, TODAY))}


def _grants(rows: Rows, person_id: str) -> list[tuple[str, str, str | None]]:
    user_id = next(user["id"] for user in rows["users"] if user["person_id"] == person_id)
    return [
        (row["role_id"].rsplit("-", 1)[-1], row["scope_kind"], row["scope_target_id"])
        for row in rows["role_assignments"]
        if row["user_id"] == user_id
    ]


def _profile(rows: Rows, account: accounts.Account) -> str:
    return next(str(row["id"]) for row in rows["role_profiles"] if row["person_id"] == account.person_id)


def test_each_of_the_six_has_one_role(made: tuple[list[accounts.Account], Rows]) -> None:
    chosen, rows = made
    school = MATRIC.institution_id
    found = [_grants(rows, account.person_id) for account in chosen]
    assert [grants[0][:2] for grants in found] == [
        ("owner", "institution"),
        ("office", "institution"),
        ("accounts", "institution"),
        ("teacher", "class"),
        ("guardian", "own"),
        ("learner", "own"),
    ]
    assert [len(grants) for grants in found[:3] + found[4:]] == [1] * 5
    # The teacher holds one grant for each class they teach, and none for the whole school.
    assert len(found[3]) > 1 and {grant[:2] for grant in found[3]} == {("teacher", "class")}
    assert found[0][0][2] == found[1][0][2] == found[2][0][2] == school


def test_the_parent_has_two_learners_and_the_teacher_leads_the_class_of_one(
    made: tuple[list[accounts.Account], Rows],
) -> None:
    chosen, rows = made
    children = {
        link["learner_person_id"]
        for link in rows["guardian_links"]
        if link["guardian_person_id"] == chosen[4].person_id
    }
    assert len(children) == 2
    learners = {row["id"] for row in rows["learners"] if row["person_id"] in children and row["status"] == "enrolled"}
    assert len(learners) == 2
    classes = {row["class_group_id"] for row in rows["enrolments"] if row["learner_id"] in learners}
    led = {row["id"] for row in rows["class_groups"] if row["homeroom_staff_profile_id"] == _profile(rows, chosen[3])}
    assert led & classes & {grant[2] for grant in _grants(rows, chosen[3].person_id)}


def test_teachers_see_the_classes_they_teach_this_year_and_no_others(
    made: tuple[list[accounts.Account], Rows],
) -> None:
    _, rows = made
    this_year = f"cal-mat-{YEARS[-1].starts_on.year}"
    taught = {
        (staff, row["class_group_id"])
        for row in rows["subject_offerings"]
        if row["academic_year_id"] == this_year
        for staff in row["staff_profile_ids"]
    }
    profile_of = {row["person_id"]: row["id"] for row in rows["role_profiles"]}
    person_of = {row["id"]: row["person_id"] for row in rows["users"]}
    granted = [
        (profile_of[person_of[row["user_id"]]], row["scope_target_id"])
        for row in rows["role_assignments"]
        if row["role_id"].endswith("-teacher")
    ]
    assert set(granted) == taught and len(granted) == len(taught)


def test_everyone_on_the_staff_has_a_role(made: tuple[list[accounts.Account], Rows]) -> None:
    _, rows = made
    staff = {row["person_id"] for row in rows["role_profiles"] if row["kind"] == "staff"}
    with_role = {row["user_id"] for row in rows["role_assignments"]}
    assert all(user["id"] in with_role for user in rows["users"] if user["person_id"] in staff)
    roles = {row["id"] for row in rows["roles"]} | {f"rol-ten-tn-matric-{x}" for x in ("owner", "admin", "teacher")}
    assert {row["role_id"] for row in rows["role_assignments"]} - roles <= {
        "rol-ten-tn-matric-guardian",
        "rol-ten-tn-matric-learner",
    }


def test_users_are_unique_and_only_one_owner_exists(made: tuple[list[accounts.Account], Rows]) -> None:
    _, rows = made
    emails = [user["email"].lower() for user in rows["users"]]
    assert len(set(emails)) == len(emails) > 2000
    assert all(email.endswith((".test", ".example.edu")) for email in emails)
    assert sum(row["role_id"].endswith("-owner") for row in rows["role_assignments"]) == 1


def test_the_schools_own_roles_hold_known_rights_and_no_sensitive_ones() -> None:
    # Health is for the nurse alone, and talks and protection of learners for the counsellor alone (NEX-911).
    private = {"nurse": "m61", "counsellor": "m62"}
    for role, (_, codes) in roles.OWN_ROLES.items():
        assert set(codes) <= CODES
        assert list(codes) == sorted(set(codes))
        assert not any(code.endswith("read_restricted") or code[:3] == "m83" for code in codes)
        assert {code[:3] for code in codes} & {"m61", "m62"} <= {private.get(role)}


def test_the_realm_is_a_copy_with_the_demos_addresses() -> None:
    settings = Settings(
        keycloak_realm="nexus-demo",
        api_public_url="http://127.0.0.1:8010",
        oidc_client_secret=SecretStr("client-secret"),
    )
    text = json.dumps(realm := sign_in.realm(settings))
    assert realm["realm"] == "nexus-demo"
    assert "http://127.0.0.1:8010/api/v1/auth/callback" in text
    assert ":8000" not in text and "${" not in text and "nexus-dev" not in text


def test_without_a_password_nothing_is_sent(
    monkeypatch: pytest.MonkeyPatch, made: tuple[list[accounts.Account], Rows]
) -> None:
    monkeypatch.setattr("asyncio.run", lambda _: pytest.fail("must not run"))
    with pytest.raises(DemoFailed, match="NEXUS_DEMO_USER_PASSWORD"):
        sign_in.put(Settings(demo_user_password=SecretStr("")), MATRIC, made[0])
