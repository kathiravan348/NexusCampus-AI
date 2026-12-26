"""The dashboards of the teaching modules (NEX-861): own courses for a teacher, the places of a right for managers."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, School, provision, set_up
from tests.db.first_year.test_home_children import fill as fill_home
from tests.db.first_year.test_module_figures import shown
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.db.stage7 import insert
from tests.fake_keycloak import FakeKeycloak

READ = ["m30.course.read", "m32.assignment.read", "m33.test.read", "m39.library.read", "m37.diary.read"]
MANAGE = ["m30.course.manage", "m32.assignment.manage", "m32.submission.mark", "m33.test.manage"]
DESK = ["m39.circulation.manage", "m37.diary.record"]
MODULES = ("M30", "M32", "M33", "M37", "M39")
DAY = timedelta(days=1)


def _json(conn: Connection, table: str, column: str, value: str, **values: Any) -> None:
    names = ", ".join([*values, column])
    marks = ", ".join([*(f":{key}" for key in values), "CAST(:json_value AS jsonb)"])
    conn.execute(text(f"INSERT INTO {table} ({names}) VALUES ({marks})"), {**values, "json_value": value})  # noqa: S608


def fill(conn: Connection, s: School, ids: dict[str, str], teacher: str) -> None:
    now = datetime.now(UTC)
    ten: dict[str, Any] = {"tenant_id": s.tenant}
    place = {**ten, "institution_id": s.id}
    space = {"kind": "course", "academic_year_id": None, "self_enrol": False, **place}
    insert(conn, "course_spaces", id="tf-draft", code="D", title="D", class_group_ids=[ids["class"]],
           staff_profile_ids=[ids["head"]], status="draft", **space)  # fmt: skip
    insert(conn, "course_spaces", id="tf-own", code="O", title="O", class_group_ids=[ids["target"]],
           staff_profile_ids=[teacher], status="published", **space)  # fmt: skip
    insert(conn, "course_spaces", id="tf-all", code="A", title="A", class_group_ids=[],
           staff_profile_ids=[ids["head"]], status="published", **space)  # fmt: skip
    for name, back in (("new", 1), ("old", 9)):
        thread: dict[str, Any] = {
            "course_space_id": "ch-c",
            "title": "T",
            "author_profile_id": ids["head"],
            "post_count": 1,
        }
        thread |= {"pinned": False, "locked": False, "created_at": now - 10 * DAY, "last_post_at": now - back * DAY}
        insert(conn, "discussion_threads", id=f"tf-{name}", **thread, **ten)
    section = '[{"id": "s1", "title": "S", "itemIds": ["q"], "pool": null}]'
    for name, opens, status in (("open", -1, "open"), ("soon", 2, "scheduled"), ("far", 20, "scheduled")):
        test: dict[str, Any] = {
            "id": f"tf-{name}",
            "course_space_id": "ch-c",
            "title": "Test",
            "mode": "practice",
            "status": status,
        }
        test |= {"opens_at": now + opens * DAY, "closes_at": now + (opens + 3) * DAY, "show_results": "manual"}
        _json(conn, "online_tests", "sections", section, **test, shuffle_options=False, proctored=False, **ten)
    attempt = {"test_id": "tf-open", "learner_id": ids["a"], "attempt_number": 1, "status": "submitted"}
    attempt |= {"started_at": now - DAY / 2, "submitted_at": now, "max_points": 5, "client_id": str(uuid4())}
    insert(conn, "test_attempts", id="tf-try", **attempt, **ten)
    book = {"kind": "book", "title": "Atlas", "authors": ["A"], "subjects": [], "source": "manual", "language": "en"}
    insert(conn, "catalogue_records", id="tf-book", summary="", created_at=now, updated_at=now, **book, **place)
    for n, due in enumerate((-2, 5)):
        copy = {"record_id": "tf-book", "barcode": f"TF-{n}000", "campus_id": ids["campus"], "status": "on_loan"}
        insert(conn, "library_copies", id=f"tf-copy{n}", **copy, **ten)
        loan = {"copy_id": f"tf-copy{n}", "borrower_profile_id": ids["head"], "borrower_kind": "staff", "renewals": 0}
        loan |= {"issued_at": now - 9 * DAY, "due_on": TODAY + due * DAY, "status": "active", "client_id": uuid4()}
        insert(conn, "loans", id=f"tf-loan{n}", issued_by_staff_profile_id=ids["head"], **loan, **ten)
    hold = {"record_id": "tf-book", "borrower_profile_id": ids["head"], "placed_at": now, "position": 1}
    insert(conn, "holds", id="tf-hold", status="ready", ready_until=now + DAY, **hold, **ten)
    for n in range(2):  # two entries of one child count once
        entry = {
            "learner_id": ids["a"],
            "kind": "note",
            "occurred_at": now,
            "created_at": now,
            "date": TODAY,
            "client_id": str(uuid4()),
        }
        entry |= {"note": "v1:1:QUJD:QUJD", "shared_with_family": True, "recorded_by_staff_profile_id": ids["head"]}
        insert(conn, "diary_entries", id=f"tf-diary{n}", **entry, **ten)


def test_teaching_dashboards(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["institution", "campus"]
    lead = s.post("roles", {"name": "Lead", "permissions": READ + MANAGE + DESK, "allowedScopeKinds": kinds})["id"]
    plain = s.post("roles", {"name": "Plain", "permissions": READ, "allowedScopeKinds": kinds})["id"]
    reader(s, "all", "institution", s.id, lead)
    reader(s, "main", "campus", ids["campus"], lead)
    reader(s, "north", "campus", north, lead)
    reader(s, "teach", "campus", ids["campus"], plain)
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
                "FROM unnest(CAST(:m AS text[])) m ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
            ),
            {"t": s.tenant, "m": [*MODULES, "M56"]},
        )
        teacher = conn.scalar(
            text(
                "SELECT r.id FROM role_profiles r JOIN people p ON p.id = r.person_id "
                "WHERE r.tenant_id = :t AND p.legal_name = 'teach'"
            ),
            {"t": s.tenant},
        )
        fill_home(conn, s, ids)
        fill(conn, s, ids, str(teacher))
    engine.dispose()

    library = {"loansOut": 2, "loansOverdue": 1, "holdsReady": 1}
    for who, published in (("all", 3), ("main", 2)):  # a course without a class belongs to the whole institution
        s.enter(who)
        assert shown(client, "M30") == {"coursesPublished": published, "coursesDraft": 1, "discussionsWeek": 1}, who
        assert shown(client, "M32") == {"homeworkOpen": 3, "homeworkDue": 2, "homeworkToMark": 1}, who
        assert shown(client, "M33") == {"testsOpen": 1, "testsSoon": 1, "testsToMark": 1}, who
        assert shown(client, "M39") == library, who
        assert shown(client, "M37") == {"diaryToday": 1, "summariesDraft": 0}, who
    s.enter("north")
    for module in MODULES:
        found = shown(client, module)
        assert found and not any(found.values()), module
    s.enter("teach")
    assert shown(client, "M30") == {"coursesPublished": 1, "discussionsWeek": 0}
    assert shown(client, "M32") == {"homeworkOpen": 0, "homeworkDue": 0}
    assert shown(client, "M33") == {"testsOpen": 0, "testsSoon": 0}
    assert shown(client, "M39") == shown(client, "M37") == {}
