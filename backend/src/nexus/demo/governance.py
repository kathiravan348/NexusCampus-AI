"""Boards and rules (M90), the school's own quality review (M72) and returns to the authorities (M88), NEX-912.

Minutes, versions of a rule and sent returns are files; the demo keeps none, so those lists stay without them."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, instant, stamp
from nexus.demo.shared import FRAMEWORK_OF, PACK_OF
from nexus.demo.structure import Tables

#: Title, talk points, and what was decided on the first of them.
MEETINGS = (
    (
        "Opening of the school year",
        ("Number of learners and classes", "Fees of the year"),
        "Open the classes as planned.",
    ),
    (
        "Safety and buses",
        ("Report on the buses", "Fire drill"),
        "Give every bus a second attendant in the rain months.",
    ),
    ("Results and budget", ("Exam results", "Budget of next year"), "Add evening classes for Class 10 and 12."),
    (
        "Building and equipment",
        ("Repairs in the holidays", "New equipment for the laboratories"),
        "Paint the old block.",
    ),
)
POLICIES = (
    ("SAFE", "Protection of children", "safeguarding", 12),
    ("EXAM", "Exams and grades", "academic", 24),
    ("LEAVE", "Leave of staff", "hr", 24),
    ("FEES", "Fees and refunds", "finance", 12),
    ("DATA", "Use of personal data", "it_data", 12),
    ("FIRE", "Fire and first aid", "health_safety", 12),
)
EVIDENCE = (
    ("M29", "outcome_framework", "ofw-{short}", "Learning outcomes of all subjects are written down.", "accepted"),
    ("M44", "survey", "srv-{short}-1", "Survey of the families about the last year.", "accepted"),
    ("M44", "survey", "srv-{short}-3", "Survey of the staff.", "accepted"),
    ("M45", "credential_template", "ctp-{short}-reader", "Reading is honoured each year.", "accepted"),
    ("M90", "policy", "pol-{short}-safe", "The rule for the protection of children is in force.", "accepted"),
    ("M90", "policy", "pol-{short}-fire", "Fire and first aid are ruled.", "proposed"),
)
ISSUES = (
    ("error", "missing", "learner_admission_date", "The date of admission is missing for one learner."),
    ("error", "invalid", "institution_code", "The code of the school has not the right length."),
    (
        "warning",
        "inconsistent",
        "enrolled_learner_count",
        "The number of learners differs from the last return by more than 5 %.",
    ),
)


class Governance:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.short = kit, kit.school.short
        self.begun = at(kit.years[0].starts_on, 10)
        self.boards()
        self.rules()
        self.quality()
        self.returns()

    def boards(self) -> None:
        kit = self.kit
        staff = [one for one in kit.community.staff if one.job.code != "HEAD"][:4]
        roles = [("chair", kit.duty.head), ("secretary", staff[0]), *(("member", one) for one in staff[1:])]
        stamps = {"created_at": self.begun, "updated_at": self.begun}
        board = kit.add(
            "governance_bodies",
            id=f"gov-{self.short}-board",
            institution_id=kit.school.institution_id,
            name="School management committee",
            kind="governing_board",
            parent_body_id=None,
            quorum=3,
            members=[{"staffProfileId": one.id, "role": role} for role, one in roles],
            **stamps,
        )
        kit.add(
            "governance_bodies",
            id=f"gov-{self.short}-safety",
            institution_id=kit.school.institution_id,
            name="Safety group",
            kind="sub_committee",
            parent_body_id=board,
            quorum=2,
            members=[{"staffProfileId": one.id, "role": role} for role, one in roles[:3]],
            **stamps,
        )
        number = 0
        for year in kit.years:
            for part, (title, points, decided) in enumerate(MEETINGS):
                day = kit.duty.workday(year.starts_on + timedelta(20 + part * 80))
                if day < kit.start or day > kit.today + timedelta(60):
                    continue
                number += 1
                self.meeting(number, board, day, title, points, decided)

    def meeting(self, number: int, board: str, day: date, title: str, points: tuple[str, ...], decided: str) -> None:
        kit, held = self.kit, day < self.kit.today
        starts, made = at(day, 16), min(at(day - timedelta(10), 11), at(kit.today - timedelta(1), 11))
        id_ = kit.add(
            "governance_meetings",
            id=f"gvm-{self.short}-{number}",
            body_id=board,
            client_id=stamp(f"gvm:{number}"),
            title=title,
            starts_at=starts,
            ends_at=starts + timedelta(minutes=90),
            location="Assembly hall",
            agenda=[
                {"order": n, "title": text, "presenterStaffProfileId": kit.duty.head.id, "paperFileIds": []}
                for n, text in enumerate(points, 1)
            ],
            status="held" if held else "scheduled",
            created_at=made,
            updated_at=made,
        )
        if held:
            kit.add(
                "governance_resolutions",
                id=f"gvr-{self.short}-{number}",
                meeting_id=id_,
                client_id=stamp(f"gvr:{number}"),
                agenda_order=1,
                number=f"SMC-{day.year}/{number:02d}",
                text=decided,
                votes_for=4,
                votes_against=number % 2,
                abstentions=0,
                outcome="passed",
                recorded_by_staff_profile_id=kit.duty.head.id,
                created_at=starts + timedelta(hours=2),
                updated_at=starts + timedelta(hours=2),
            )

    def rules(self) -> None:
        for code, title, category, months in POLICIES:
            self.kit.add(
                "policies",
                id=f"pol-{self.short}-{code.lower()}",
                institution_id=self.kit.school.institution_id,
                code=code,
                title=title,
                category=category,
                owner_staff_profile_id=self.kit.duty.head.id,
                review_every_months=months,
                active=True,
                created_at=self.begun,
                updated_at=self.begun,
            )

    def quality(self) -> None:
        """This year's review is being written; half of its chapters are done."""
        kit, head = self.kit, self.kit.duty.head.id
        frame, criteria = FRAMEWORK_OF[kit.school.type]
        made = at(kit.duty.workday(kit.today - timedelta(45)), 11)
        for nth, (module, entity, ref, text, status) in enumerate(EVIDENCE):
            seen = made + timedelta(days=3) if status == "accepted" else None
            kit.add(
                "accreditation_evidence_links",
                id=f"ael-{self.short}-{nth + 1}",
                institution_id=kit.school.institution_id,
                criterion_id=criteria[nth % len(criteria)],
                client_id=stamp(f"ael:{self.short}:{nth}"),
                source_module=module,
                source_entity=entity,
                source_id=ref.format(short=self.short),
                summary=text,
                ai_suggested=False,
                status=status,
                reviewed_by_staff_profile_id=head if seen else None,
                reviewed_at=seen,
                created_at=made,
                updated_at=seen or made,
            )
        kit.add(
            "accreditation_self_study_reports",
            id=f"ass-{self.short}",
            institution_id=kit.school.institution_id,
            framework_id=frame,
            cycle_label=f"Review {kit.years[-1].label}",
            status="drafting",
            sections=[
                {
                    "criterionId": one,
                    "body": "What we do well, and what we want to change, with the proof beside it.",
                    "aiDrafted": False,
                    "reviewedByStaffProfileId": head,
                    "reviewedAt": instant(made + timedelta(days=5)),
                }
                for one in criteria[: len(criteria) // 2]
            ],
            created_at=made,
            updated_at=made + timedelta(days=5),
        )

    def returns(self) -> None:
        kit = self.kit
        made = at(kit.duty.workday(kit.today - timedelta(9)), 15)
        run = kit.add(
            "statutory_return_runs",
            id=f"srr-{self.short}-1",
            institution_id=kit.school.institution_id,
            pack_id=PACK_OF[kit.school.type],
            client_id=stamp(f"srr:{self.short}"),
            period_label=kit.years[-1].label,
            status="needs_fixes",
            prepared_by_staff_profile_id=kit.duty.first("OFFICE", kit.today).id,
            error_count=1,
            warning_count=1,
            created_at=made,
            updated_at=made + timedelta(days=1),
        )
        learner = kit.focus[0].id
        for nth, (severity, kind, field, text) in enumerate(ISSUES):
            solved = nth == 1
            entity = "learner" if field.startswith("learner") else "institution"
            kit.add(
                "statutory_return_issues",
                id=f"sri-{self.short}-{nth + 1}",
                run_id=run,
                severity=severity,
                kind=kind,
                field_key=field,
                record_entity=entity,
                message=text,
                record_id=learner if entity == "learner" else kit.school.institution_id,
                resolved_by_staff_profile_id=kit.duty.head.id if solved else None,
                resolved_at=made + timedelta(days=1) if solved else None,
                created_at=made,
            )

    def tables(self) -> Tables:
        return self.kit.tables(
            "governance_bodies",
            "governance_meetings",
            "governance_resolutions",
            "policies",
            "accreditation_evidence_links",
            "accreditation_self_study_reports",
            "statutory_return_runs",
            "statutory_return_issues",
        )
