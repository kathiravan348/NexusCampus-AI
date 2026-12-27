"""Enquiries, applications, offers and the waiting list (M12) with their form and numbers (M08), NEX-912."""

import random
from datetime import date, datetime, timedelta
from typing import Any

from nexus.demo.attendance import at
from nexus.demo.calendar import SUNDAY, AcademicYear, add_years
from nexus.demo.institutions import Level
from nexus.demo.kit import Kit, stamp
from nexus.demo.names import BOYS, GIRLS, MEN, with_initial
from nexus.demo.people import Learner, phone
from nexus.demo.rows import learner_person
from nexus.demo.structure import Row, Tables, group_id, program_id, year_id

#: Phone numbers of families who ask start far behind those of all other people of the demo.
PHONES_FROM = 700_000
SOURCES = (("walk_in", 6), ("phone", 4), ("referral", 4), ("website", 3), ("event", 2), ("campaign", 1), ("other", 1))
LOST = (
    "Chose a school nearer to home.",
    "The fees are too high for the family.",
    "Could not be reached after three calls.",
    "The family moves to another town.",
    "Wanted a syllabus that is not offered here.",
)
FIELDS = (
    ("motherTongue", {"en-IN": "Mother tongue", "ta-IN": "தாய்மொழி"}, "choice", True),
    (
        "previousSchool",
        {"en-IN": "School or college until now", "ta-IN": "இதுவரை படித்த பள்ளி அல்லது கல்லூரி"},
        "text",
        False,
    ),
    ("needsBus", {"en-IN": "Needs the bus", "ta-IN": "பேருந்து தேவை"}, "boolean", False),
)
TONGUES = (
    ("tamil", {"en-IN": "Tamil", "ta-IN": "தமிழ்"}),
    ("telugu", {"en-IN": "Telugu", "ta-IN": "தெலுங்கு"}),
    ("sourashtra", {"en-IN": "Sourashtra", "ta-IN": "சௌராஷ்டிரம்"}),
    ("other", {"en-IN": "Other", "ta-IN": "பிற"}),
)
NUMBERS = (
    ("learner", "{SCHOOL}-{YYYY}-{SEQ:5}", False),
    ("application", "APP-{YYYY}-{SEQ:5}", True),
    ("receipt", "RCP-{YYYY}-{SEQ:6}", True),
    ("invoice", "INV-{YYYY}-{SEQ:6}", True),
    ("certificate", "CERT-{YYYY}-{SEQ:5}", True),
)
APPROVERS = (("office", 48), ("owner", 72))
#: For each family that comes, so many ask and go elsewhere.
ASK_AND_GO = 0.6
OPEN_NOW = 42


class Admissions:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("admissions")
        self.form = f"frm-{kit.school.short}-admission"
        self.configure()
        for year in kit.years[1:]:
            new = [one for one in kit.community.learners if one.joined_on == year.starts_on]
            for learner in new:
                self.enrolled(year, learner)
            for _ in range(int(len(new) * ASK_AND_GO)):
                self.lost(year)
        self.waiting(kit.years[-1])
        self.now()

    def configure(self) -> None:
        kit, made = self.kit, at(self.kit.start, 10)
        stamps = {"created_at": made, "updated_at": made}
        for order, (key, label, type_, required) in enumerate(FIELDS):
            options = [{"value": value, "label": words} for value, words in TONGUES] if type_ == "choice" else None
            kit.add(
                "custom_field_definitions",
                id=f"cfd-{kit.school.short}-{key.lower()}",
                entity="application",
                key=key,
                label=label,
                type=type_,
                required=required,
                sensitive=False,
                options=options,
                order=order,
                archived=False,
                **stamps,
            )
        kit.add("form_definitions", id=self.form, entity="application", name="Application for admission",
                field_keys=[key for key, *_ in FIELDS], public=False, published=True, **stamps)  # fmt: skip
        for subject, pattern, yearly in NUMBERS:
            kit.add("numbering_formats", id=f"num-{kit.school.short}-{subject}", subject=subject,
                    pattern=pattern.replace("{SCHOOL}", kit.school.short.upper()), resets_yearly=yearly,
                    next_sequence=90_000 if subject == "learner" else 50_000, updated_at=made)  # fmt: skip
        kit.add("workflow_definitions", id=f"wfl-{kit.school.short}-admission", subject="application",
                name="Admission: office, then principal",
                steps=[{"id": f"step-{nth}", "approverRoleId": f"rol-{kit.school.tenant_id}-{role}", "slaHours": hours,
                        "escalateToRoleId": None} for nth, (role, hours) in enumerate(APPROVERS, 1)],
                active=True, **stamps)  # fmt: skip
        kit.add("enquiry_forms", id="pef-" + stamp(f"{kit.school.key}:enquiries").replace("-", "")[:24],
                institution_id=kit.school.institution_id, created_at=made)  # fmt: skip

    def when(self, day: date) -> datetime:
        return at(day + timedelta(1) if day.weekday() == SUNDAY else day, self.random.randint(9, 15), 10)

    def ask(self, when: datetime, level: Level, child: str, contact: str, number: str, **more: Any) -> str:
        kit = self.kit
        row: Row = {"email": None, "follow_up": None, "lost_reason": None, "changed": when, **more}
        return kit.add(
            "enquiries",
            id=kit.next_id("enq", "enquiries"),
            list_order=len(kit.rows["enquiries"]) + 1,
            institution_id=kit.school.institution_id,
            campus_id=kit.school.campus_id,
            program_id=program_id(kit.school, level.program),
            assigned_staff_profile_id=kit.duty.first("OFFICE", when.date()).id,
            source=self.random.choices([s for s, _ in SOURCES], [w for _, w in SOURCES])[0],
            contact_name=contact,
            contact_phone=number,
            contact_email=row["email"],
            learner_name=child,
            follow_up_on=row["follow_up"],
            status=row["status"],
            lost_reason=row["lost_reason"],
            created_at=when,
            updated_at=row["changed"],
        )

    def stranger(self) -> tuple[str, str, str]:
        father = self.random.choice(MEN)
        name = with_initial(self.random.choice(self.random.choice((BOYS, GIRLS))), father)
        return name, with_initial(father, self.random.choice(MEN)), phone(
            PHONES_FROM + len(self.kit.rows["enquiries"])
        )  # fmt: skip

    def apply(
        self,
        year: AcademicYear,
        level: Level,
        person: str,
        guardians: list[str],
        enquiry: str,
        when: datetime,
        **more: Any,
    ) -> str:
        kit, rng = self.kit, self.random
        number = 1 + sum(row["academic_year_id"] == year_id(kit.school, year) for row in kit.rows["applications"])
        first = level.order == min(one.order for one in kit.school.levels)
        return kit.add(
            "applications",
            id=kit.next_id("app", "applications"),
            list_order=len(kit.rows["applications"]) + 1,
            institution_id=kit.school.institution_id,
            enquiry_id=enquiry,
            application_number=f"APP-{when.year}-{number:05d}",
            form_id=self.form,
            academic_year_id=year_id(kit.school, year),
            program_id=program_id(kit.school, level.program),
            year_level_id=f"ylv-{kit.school.short}-{level.code}".lower(),
            applicant_person_id=person,
            guardian_person_ids=guardians,
            answers={
                "motherTongue": rng.choices([value for value, _ in TONGUES], (80, 8, 7, 5))[0],
                "previousSchool": None if first else "Government school, " + kit.school.city,
                "needsBus": rng.random() < 0.3,
            },
            document_ids=[],
            submitted_at=when,
            created_at=when,
            **{"decided_at": None, "enrolment_id": None, "updated_at": more.get("decided_at") or when, **more},
        )

    def enrolled(self, year: AcademicYear, learner: Learner) -> None:
        rng, place = self.random, learner.places[0]
        asked = self.when(year.starts_on - timedelta(rng.randint(70, 120)))
        applied = self.when(asked.date() + timedelta(rng.randint(3, 12)))
        offered = self.when(applied.date() + timedelta(rng.randint(4, 14)))
        accepted = self.when(offered.date() + timedelta(rng.randint(1, 7)))
        guardian = learner.home.guardians[0]
        enquiry = self.ask(asked, place.level, learner.shown, guardian.shown, guardian.phone, email=guardian.email,
                           status="applied", changed=applied)  # fmt: skip
        application = self.apply(
            year, place.level, learner_person(learner), [one.id for one in learner.home.guardians], enquiry, applied,
            status="enrolled", decided_at=offered, updated_at=at(year.starts_on, 9),
            enrolment_id=f"enr-{learner.id.removeprefix('lrn-')}-{year.starts_on.year}",
        )  # fmt: skip
        self.offer(application, year, place.level, place.section, offered, "accepted", accepted)

    def offer(self, application: str, year: AcademicYear, level: Level, section: str, when: datetime, status: str,
              answered: datetime | None) -> None:  # fmt: skip
        self.kit.add(
            "admission_offers",
            id=self.kit.next_id("off", "admission_offers"),
            list_order=len(self.kit.rows["admission_offers"]) + 1,
            application_id=application,
            class_group_id=group_id(self.kit.school, year, level.code, section),
            expires_on=when.date() + timedelta(14),
            status=status,
            responded_at=answered,
            created_at=when,
        )

    def lost(self, year: AcademicYear) -> None:
        rng = self.random
        asked = self.when(year.starts_on - timedelta(rng.randint(40, 130)))
        self.ask(
            asked,
            rng.choice(self.kit.school.levels),
            *self.stranger(),
            status="lost",
            lost_reason=rng.choice(LOST),
            changed=self.when(asked.date() + timedelta(rng.randint(5, 25))),
        )

    def newcomer(self, year: AcademicYear, level: Level, asked: datetime, applied: datetime, **more: Any) -> str:
        """Somebody who applied and is not a learner here: a person of their own, with a parent."""
        kit, number = self.kit, len(self.kit.rows["people"])
        child, parent, contact = self.stranger()
        born = add_years(year.starts_on, -level.age) - timedelta(self.random.randint(0, 360))
        ids = [f"per-{kit.school.short}-n{number + nth:05d}" for nth in (1, 2)]
        for id_, name, birthday in zip(ids, (child, parent), (born, None), strict=True):
            kit.add("people", id=id_, legal_name=name, date_of_birth=birthday, phone=None if birthday else contact,
                    is_minor=birthday is not None and add_years(born, 18) > kit.today, preferred_locale="en-IN",
                    retention_state="active")  # fmt: skip
        enquiry = self.ask(asked, level, child, parent, contact, status="applied", changed=applied)
        return self.apply(year, level, ids[0], ids[1:], enquiry, applied, **more)

    def waiting(self, year: AcademicYear) -> None:
        """Families who applied for this year: turned down, given no answer in time, or still waiting for a place."""
        rng, levels = self.random, self.kit.school.levels
        for nth, status in enumerate(("rejected",) * 9 + ("withdrawn",) * 5 + ("offered",) * 4 + ("waitlisted",) * 14):
            level = levels[0] if status == "waitlisted" and nth % 2 else rng.choice(levels)
            asked = self.when(year.starts_on - timedelta(rng.randint(45, 90)))
            applied = self.when(asked.date() + timedelta(rng.randint(3, 10)))
            decided = self.when(applied.date() + timedelta(rng.randint(4, 14)))
            application = self.newcomer(
                year, level, asked, applied, status=status, decided_at=None if status == "withdrawn" else decided
            )
            if status == "offered":
                self.offer(application, year, level, level.sections[0], decided, "expired", None)
            if status == "waitlisted":
                program = program_id(self.kit.school, level.program)
                before = [row for row in self.kit.rows["waitlist_entries"] if row["program_id"] == program]
                self.kit.add("waitlist_entries", id=self.kit.next_id("wtl", "waitlist_entries"),
                             list_order=len(self.kit.rows["waitlist_entries"]) + 1, application_id=application,
                             program_id=program, position=len(before) + 1, added_at=decided)  # fmt: skip

    def now(self) -> None:
        """Families who ask for the next year, and some who want to change schools at once."""
        rng, today, year = random.Random(f"{self.kit.school.key}:asks"), self.kit.today, self.kit.years[-1]  # noqa: S311
        for _ in range(self.kit.school.sized(OPEN_NOW)):
            back = rng.randint(1, 45)
            status = rng.choice(("new", "contacted") if back < 8 else ("contacted", "visit_booked", "visit_booked"))
            asked = self.when(today - timedelta(back + 1))
            self.ask(asked, rng.choice(self.kit.school.levels[:6]), *self.stranger(), status=status,
                     follow_up=self.kit.duty.workday(today + timedelta(rng.randint(-2, 12))))  # fmt: skip
        for nth, status in enumerate(
            ("submitted", "submitted", "under_review", "under_review", "test_scheduled", "offered")
        ):
            level = rng.choice([one for one in self.kit.school.levels if one.order > 3] or list(self.kit.school.levels))
            applied = self.when(today - timedelta(6 + nth))
            decided = self.when(today - timedelta(3)) if status == "offered" else None
            application = self.newcomer(year, level, self.when(today - timedelta(14 + nth)), applied, status=status,
                                        decided_at=decided)  # fmt: skip
            if decided:
                self.offer(application, year, level, level.sections[0], decided, "open", None)

    def tables(self) -> Tables:
        return self.kit.tables("custom_field_definitions", "form_definitions", "workflow_definitions",
                               "numbering_formats", "enquiry_forms", "people", "enquiries", "applications",
                               "admission_offers", "waitlist_entries")  # fmt: skip
