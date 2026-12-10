"""Fictional data for the M50 database tests."""

from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import Connection

from nexus.core.models import Base

PRIYA, ARJUN, HELEN = "rp-ls-priya-staff", "rp-ls-arjun-staff", "rp-rv-helen-staff"
AT = datetime(2026, 10, 1, tzinfo=UTC)


def seed_appraisal(conn: Connection, ciphertext: dict[tuple[str, str], str]) -> None:
    def add(table: str, tenant: str, row: str, **fields: Any) -> None:
        conn.execute(Base.metadata.tables[table].insert().values(id=f"m50-{row}", tenant_id=tenant, **fields))

    start, end = date(2026, 1, 1), date(2026, 12, 31)
    dates = dict(starts_on=start, ends_on=end, self_review_due_on=AT.date(), manager_review_due_on=end)
    for suffix in ("ls", "rv"):
        tenant = f"ten-{suffix}"
        cycle = dict(institution_id=f"ins-{suffix}", name="Cycle", status="open", **dates)
        add("appraisal_cycles", tenant, f"cycle-{suffix}", **cycle)
        add("pd_courses", tenant, f"pd-{suffix}", title="Planning", provider="Centre", mode="online", hours=8)
    for suffix, group, staff, reviewer in (
        ("priya", "ls", PRIYA, PRIYA),
        ("arjun", "ls", ARJUN, PRIYA),
        ("helen", "rv", HELEN, HELEN),
    ):
        tenant, employment = f"ten-{group}", f"m50-emp-{suffix}"
        emp = dict(
            staff_profile_id=staff,
            employee_number=f"M50-{suffix.upper()}",
            employment_type="permanent",
            start_date=start,
            status="active",
        )
        add("staff_employments", tenant, f"emp-{suffix}", **emp)
        refs = dict(staff_employment_id=employment, appraisal_cycle_id=f"m50-cycle-{group}")
        add("staff_goals", tenant, f"goal-{suffix}", title="Plan lessons", status="agreed", **refs)
        cert = dict(
            staff_profile_id=staff,
            name="Certificate",
            issuer="Centre",
            issued_on=start,
            pd_course_id=f"m50-pd-{group}",
            certificate_file_id="cert-file",
        )
        add("staff_certifications", tenant, f"cert-{suffix}", **cert)
        comments = {field: ciphertext["appraisal_reviews", field] for field in ("self_comments", "manager_comments")}
        done = dict(reviewer_staff_profile_id=reviewer, overall_rating=4, status="completed", completed_at=AT)
        add("appraisal_reviews", tenant, f"review-{suffix}", **refs, **done, **(comments if group == "ls" else {}))
    obs = dict(
        observed_at=AT,
        focus="Lesson planning",
        ratings=[{"criterion": "Preparation", "score": 3}],
        comments=ciphertext["staff_observations", "comments"],
        status="draft",
    )
    for suffix, observer, subject in (("draft", PRIYA, ARJUN), ("authored", ARJUN, PRIYA)):
        profiles = dict(observer_staff_profile_id=observer, observed_staff_profile_id=subject)
        add("staff_observations", "ten-ls", f"obs-{suffix}", **profiles, **obs)
    ai = dict(
        ai_generated=True,
        text=ciphertext["appraisal_ai_suggestions", "text"],
        reasons=["Learning objective"],
        decision="pending",
    )
    add(
        "appraisal_ai_suggestions",
        "ten-ls",
        "ai-obs",
        kind="observation_summary",
        observation_id="m50-obs-draft",
        suggested_pd_course_ids=[],
        **ai,
    )
    add(
        "appraisal_ai_suggestions",
        "ten-ls",
        "ai-pd",
        kind="pd_suggestion",
        appraisal_review_id="m50-review-arjun",
        suggested_pd_course_ids=["m50-pd-ls"],
        **ai,
    )
