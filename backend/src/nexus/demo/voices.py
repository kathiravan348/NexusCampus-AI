"""What people think (M44 surveys) and ask for (M63 service desk), NEX-912."""

import random
from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import INDIA
from nexus.demo.kit import Kit, stamp
from nexus.demo.rows import learner_person
from nexus.demo.structure import Tables

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
WORDS = ("Thank you for the quick answers on the phone.", "The bus is often ten minutes late.",
         "Please send the exam dates earlier.", "My child likes the new library books.")  # fmt: skip
#: Title, kind, audience, days ago it opened, days open, rating question, choice question, choices.
SURVEYS = (
    ("How was the last school year?", "parent", "guardians", 250, 21, "How happy are you with the school?",
     "What should we improve first?", ("Buses", "Homework", "Canteen", "Sports")),
    ("Your lessons this term", "course_feedback", "learners", 60, 14, "How well do you follow the lessons?",
     "Which way helps you most?", ("Examples on the board", "Group work", "Practicals", "Videos")),
    ("Working at our school", "staff", "staff", 100, 14, "How well are you supported in your work?",
     "What would help you most?", ("More time to prepare", "Training", "Better equipment", "Fewer meetings")),
    ("Food in the canteen", "general", "learners", 12, 30, "How do you like the food?",
     "What should we add?", ("Fruit", "Millet dishes", "More sundal", "Fresh juice")),
)  # fmt: skip
SERVICES = (
    ("CERT", "Certificates and letters", "academic", ("guardian", "learner"), "office", 8, 48),
    ("FEE", "Fee receipts and questions", "finance", ("guardian",), "accounts", 8, 48),
    ("IT", "Computers and sign-in", "it", ("staff", "guardian", "learner"), "office", 4, 24),
    ("BLD", "Repairs in the building", "facilities", ("staff",), "admin", 8, 72),
    ("HR", "Salary slips and leave", "hr", ("staff",), "accounts", 24, 72),
)
#: Service or None, kind, who asks, subject, body, answer.
ASKED = (
    (
        "CERT",
        "request",
        "guardian",
        "Bonafide certificate",
        "I need a bonafide certificate for the bank.",
        "It is ready at the office.",
    ),
    (
        "FEE",
        "request",
        "guardian",
        "Copy of a receipt",
        "Please send the receipt of the first term again.",
        "Sent to your e-mail address.",
    ),
    (
        "IT",
        "request",
        "staff",
        "Smart board does not start",
        "The board in my classroom stays dark.",
        "The cable was loose; it works again.",
    ),
    (
        "BLD",
        "request",
        "staff",
        "Fan makes a noise",
        "The fan near the door is loud since Monday.",
        "The bearing was changed.",
    ),
    ("HR", "request", "staff", "Salary slip", "Please print my slip of last month.", "It is in your mail box."),
    (
        None,
        "complaint",
        "guardian",
        "Bus drives too fast",
        "The bus drove fast near the temple street.",
        "We spoke with the driver and watch the speed.",
    ),
    (
        "IT",
        "request",
        "guardian",
        "Cannot sign in",
        "The app does not take my new number.",
        "The number is changed in our records.",
    ),
    (
        None,
        "grievance",
        "staff",
        "Extra duties shared unfairly",
        "The same people get the exam duties each time.",
        "The list is made in turns from now on.",
    ),
)
REQUESTS = 120


class Voices:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("voices")
        for nth, one in enumerate(SURVEYS, 1):
            self.survey(nth, *one)
        self.desk()

    def survey(self, nth: int, title: str, kind: str, audience: str, ago: int, open_: int, rating: str, choice: str,
               choices: tuple[str, ...]) -> None:  # fmt: skip
        kit, rng, opens = self.kit, self.random, at(self.kit.today - timedelta(ago), 9)
        closes = opens + timedelta(days=open_)
        id_ = kit.add(
            "surveys",
            id=f"srv-{kit.school.short}-{nth}",
            institution_id=kit.school.institution_id,
            title=title,
            kind=kind,
            audience=audience,
            anonymity="anonymous",
            min_responses_to_show=5,
            opens_at=opens,
            closes_at=closes,
            status="open" if closes.date() > kit.today else "closed",
            created_by_staff_profile_id=kit.duty.head.id,
            created_at=opens - timedelta(days=3),
            updated_at=opens,
        )
        asked = (("rating", rating, True, 5, None, None), ("single_choice", choice, True, None, list(choices), None),
                 ("text", "Is there anything else?", False, None, None, 500))  # fmt: skip
        questions = [
            kit.add(
                "survey_questions",
                id=f"sqn-{kit.school.short}-{nth}-{n}",
                survey_id=id_,
                position=n,
                type=type_,
                prompt=text,
                required=must,
                scale_max=scale,
                options=options,
                max_length=longest,
            )
            for n, (type_, text, must, scale, options, longest) in enumerate(asked, 1)
        ]
        for number in range(45 if audience == "staff" else 220):
            day = opens.date() + timedelta(min(rng.randint(0, open_ - 1), (kit.today - opens.date()).days - 1))
            # The day alone is kept of an answer without a name, also in its number.
            when = datetime(day.year, day.month, day.day, tzinfo=INDIA) + timedelta(hours=5, minutes=30)
            answer = kit.add("survey_responses", id=ulid(when, rng), survey_id=id_, anonymous=True, submitted_at=when,
                             client_id=stamp(f"{id_}:{number}"))  # fmt: skip
            given: list[tuple[int | None, list[int], str | None]] = [
                (rng.choices((2, 3, 4, 5), (1, 3, 8, 6))[0], [], None),
                (None, [rng.randrange(len(choices))], None),
            ]
            if rng.random() < 0.15:
                given.append((None, [], rng.choice(WORDS)))
            for n, (stars, picked, text) in enumerate(given, 1):
                kit.add(
                    "survey_answers",
                    response_id=answer,
                    question_id=questions[n - 1],
                    survey_id=id_,
                    position=n,
                    rating=stars,
                    option_indexes=picked,
                    text=text,
                )

    def desk(self) -> None:
        kit, rng, short = self.kit, self.random, self.kit.school.short
        begun = at(kit.years[0].starts_on, 9)
        for code, name, category, audience, role, first, solved in SERVICES:
            kit.add(
                "service_catalogue_items",
                id=f"sci-{short}-{code.lower()}",
                institution_id=kit.school.institution_id,
                code=code,
                name=name,
                category=category,
                audience=list(audience),
                owner_role_code=role,
                sla_first_response_hours=first,
                sla_resolve_hours=solved,
                active=True,
                created_at=begun,
                updated_at=begun,
            )
        many = 40 + kit.school.sized(REQUESTS)
        days = sorted(rng.choices([day for _, day in kit.days], k=many))
        families = [one for one, _ in kit.here[kit.years[-1].index]]
        for number, day in enumerate(days, 1):
            wanted, kind, who, subject, body, answer = rng.choice(ASKED)
            waits = number > many - 9
            made = at(day, rng.randint(9, 15), rng.randint(0, 59))
            person = (
                rng.choice(kit.community.staff).adult.id
                if who == "staff"
                else rng.choice(families).home.guardians[0].id
            )
            if number % 40 == 5:
                person, wanted, kind, subject, body = (
                    learner_person(kit.focus[-1]),
                    "IT",
                    "request",
                    "Password",
                    "I forgot it.",
                )
            clerk = kit.duty.first("OFFICE", day)
            hours = next((one[-1] for one in SERVICES if one[0] == wanted), 72)
            seen = made + timedelta(minutes=rng.randint(20, 200))
            done = made + timedelta(hours=rng.choice((3, 20, 26, 45, 70)))
            due = made + timedelta(hours=hours)
            if waits and number % 3 != 2:  # the rest is late
                due = at(kit.today + timedelta(1 + number % 4), 16)
            state = "closed" if not waits else ("open", "in_progress", "waiting")[number % 3]
            id_ = kit.add(
                "service_requests",
                id=kit.next_id("srq", "service_requests"),
                reference=f"SR-{number:04d}",
                client_id=stamp(f"srq:{number}"),
                kind=kind,
                catalogue_item_id=f"sci-{short}-{wanted.lower()}" if wanted else None,
                raised_by_person_id=person,
                anonymous=False,
                subject=subject,
                body=body,
                named_person_ids=[],
                assigned_to_staff_profile_id=None if state == "open" else clerk.id,
                priority=rng.choice(("normal", "normal", "low", "high")),
                status=state,
                first_responded_at=None if state == "open" else seen,
                resolved_at=None if waits else done,
                due_by=due,
                sla_breached=not waits and done > due,
                attachment_file_ids=[],
                created_at=made,
                updated_at=made if state == "open" else seen if waits else done,
            )
            steps: list[tuple[str, str | None, str | None, str | None, datetime]] = []
            if state != "open":
                steps.append(("status_change", None, "open", "in_progress", seen))
            if state == "closed":
                steps += [
                    ("comment", answer, None, None, done - timedelta(minutes=5)),
                    ("status_change", None, "in_progress", "closed", done),
                ]
            for what, text, before, after, when in steps:
                kit.add(
                    "service_request_events",
                    id=kit.next_id("sre", "service_request_events"),
                    service_request_id=id_,
                    kind=what,
                    visibility="requester",
                    text=text,
                    from_status=before,
                    to_status=after,
                    actor_person_id=clerk.adult.id,
                    created_at=when,
                )

    def tables(self) -> Tables:
        return self.kit.tables("surveys", "survey_questions", "survey_responses", "survey_answers",
                               "service_catalogue_items", "service_requests", "service_request_events")  # fmt: skip


def ulid(when: datetime, rng: random.Random) -> str:
    """`srp_` and a ULID whose time is the start of the day, as the module makes them."""
    value = (int(when.timestamp() * 1000) << 80) | rng.getrandbits(80)
    return "srp_" + "".join(CROCKFORD[(value >> 5 * n) & 31] for n in range(25, -1, -1))
