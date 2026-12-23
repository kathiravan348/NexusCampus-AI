"""Two classes of Riverside with a teacher and one learner each, for tests that read a roster (NEX-693)."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Connection, Engine, text

from tests.db.stage7 import SCHOOL, TENANT, insert

PREFIX = "m75c"
OFFERING, OTHER_OFFERING = f"{PREFIX}-off-ten", f"{PREFIX}-off-nine"
_TABLES = ("enrolments", "learners", "subject_offerings", "subjects", "class_groups", "programs")


def _add(conn: Connection) -> None:
    year = conn.scalar(text("SELECT id FROM academic_calendars WHERE tenant_id = :t ORDER BY id"), {"t": TENANT})
    own = {"tenant_id": TENANT}
    insert(conn, "programs", id=f"{PREFIX}-pr", institution_id=SCHOOL, code="M75C", name="School", kind="course",
           active=True, **own)  # fmt: skip
    for name, learner in (("ten", "oliver"), ("nine", "ella")):
        group, subject, lrn = f"{PREFIX}-clg-{name}", f"{PREFIX}-sub-{name}", f"{PREFIX}-lrn-{learner}"
        insert(conn, "class_groups", id=group, institution_id=SCHOOL, academic_year_id=year,
               program_id=f"{PREFIX}-pr", kind="group", code=f"M75C-{name}", name=f"Year {name}", **own)  # fmt: skip
        insert(conn, "subjects", id=subject, institution_id=SCHOOL, code=f"M75C-{name}", name=f"Maths {name}",
               kind="core", active=True, **own)  # fmt: skip
        insert(conn, "subject_offerings", id=f"{PREFIX}-off-{name}", academic_year_id=year, class_group_id=group,
               subject_id=subject, staff_profile_ids=["rp-rv-tom-staff"], weekly_periods=4, **own)  # fmt: skip
        conn.execute(
            text(
                "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
                "learner_number, status, admission_date, retention_state, custom_fields) SELECT :id, tenant_id, "
                "institution_id, campus_id, person_id, id, :id, 'enrolled', '2026-01-01', 'active', '{}' "
                "FROM role_profiles WHERE id = :p"
            ),
            {"id": lrn, "p": f"rp-rv-{learner}-learner"},
        )
        insert(conn, "enrolments", id=f"{PREFIX}-enr-{learner}", learner_id=lrn, academic_year_id=year,
               program_id=f"{PREFIX}-pr", class_group_id=group, status="active", effective_from="2026-09-01",
               **own)  # fmt: skip


@pytest.fixture
def classes(stage7_db: Engine) -> Iterator[None]:
    with stage7_db.begin() as conn:
        _add(conn)
    yield
    with stage7_db.begin() as conn:
        for table in _TABLES:
            conn.execute(text(f"DELETE FROM {table} WHERE id LIKE '{PREFIX}-%'"))  # noqa: S608
