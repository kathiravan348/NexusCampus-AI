"""Badges (M45), portfolios and photo consents (M91) and data protection (M06), NEX-912."""

import hashlib
from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, stamp, unique
from nexus.demo.rows import learner_person, learner_profile
from nexus.demo.structure import Tables

BADGES = (
    (
        "READER",
        "Reader of the year",
        "Read twenty books of the library.",
        "Twenty loans, and a short talk about one book.",
    ),
    ("HELPER", "Helping hand", "Helped others without being asked.", "Named by two teachers."),
    (
        "SCIENCE",
        "Young scientist",
        "Showed an own experiment at the science day.",
        "An experiment that works, explained to visitors.",
    ),
    ("SPORT", "Fair player", "Played hard and fair for the school.", "One season in a team without a warning."),
)
THOUGHTS = (
    "I practised the speech at home and was not afraid on the stage.",
    "Our model of the water cycle leaked at first. We found a better glue.",
    "I now read the question twice before I write.",
    "I helped a friend with tables, and learned them better myself.",
)
ASKED = (
    ("access", "completed"),
    ("correct", "completed"),
    ("export", "completed"),
    ("correct", "in_progress"),
    ("access", "received"),
)


class Honours:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("honours")
        self.here = [(one, place) for one, place in kit.here[kit.years[-1].index] if one.status == "enrolled"]
        self.badges()
        self.portfolios()
        self.consents()

    def badges(self) -> None:
        kit, rng, short, made = self.kit, self.random, self.kit.school.short, at(self.kit.years[0].starts_on, 10)
        for code, name, text, criteria in BADGES:
            template = kit.add(
                "credential_templates",
                id=f"ctp-{short}-{code.lower()}",
                institution_id=kit.school.institution_id,
                code=code,
                kind="certificate",
                name=name,
                description=text,
                criteria=criteria,
                outcome_ids=[],
                format="pdf_only",
                status="active",
                created_at=made,
                updated_at=made,
            )
            for year in kit.years:
                day = year.starts_on + timedelta(190)
                while not year.is_school_day(day):
                    day += timedelta(1)
                if not kit.start <= day < kit.today:
                    continue
                pool = [one for one, place in kit.here[year.index] if place.level.age >= 8]
                for one in unique(kit.focus[:1] if code == "READER" else [], rng.sample(pool, min(len(pool), 18))):
                    id_ = kit.next_id("icr", "issued_credentials")
                    seal = hashlib.sha256(id_.encode()).hexdigest()
                    kit.add(
                        "issued_credentials",
                        id=id_,
                        template_id=template,
                        institution_id=kit.school.institution_id,
                        learner_id=one.id,
                        format="pdf_only",
                        credential_uri=f"urn:uuid:{stamp(id_)}",
                        issuer_id=f"did:web:{kit.school.domain}",
                        recipient_identity_hash=f"sha256${seal}",
                        issued_at=at(day, 12),
                        status="issued",
                        verification_code=seal[:12].upper(),
                        issued_by_staff_profile_id=kit.duty.head.id,
                        request_keys=[],
                    )

    def portfolios(self) -> None:
        kit, rng = self.kit, self.random
        badges = {row["learner_id"]: row for row in kit.rows["issued_credentials"]}
        for learner, place in self.here:
            if place.level.age < 8 or (learner not in kit.focus and rng.random() > 0.35):
                continue
            key, made = learner.id.removeprefix("lrn-"), at(max(learner.joined_on, kit.start) + timedelta(20), 14)
            made = min(made, at(kit.back(3), 14))
            id_ = kit.add(
                "portfolios",
                id=f"pfl-{key}",
                learner_id=learner.id,
                title="My best work",
                visibility="learner_and_family",
                status="open",
                created_at=made,
                updated_at=made,
            )
            entries: list[tuple[str, str | None, str | None, str, str, datetime]] = [
                ("reflection", None, text, learner_profile(learner), "learner", made + timedelta(hours=n + 1))
                for n, text in enumerate(rng.sample(THOUGHTS, 2))
            ]
            if badge := badges.get(learner.id):
                entries.append(("credential", badge["id"], None, kit.teacher_of(kit.years[-1], place), "staff",
                                max(made, badge["issued_at"]) + timedelta(hours=3)))  # fmt: skip
            for n, (kind, ref, text, who, role, when) in enumerate(entries):
                kit.add(
                    "portfolio_entries",
                    id=f"pfe-{key}-{n}",
                    portfolio_id=id_,
                    kind=kind,
                    ref_id=ref,
                    reflection=text,
                    outcome_ids=[],
                    added_by_profile_id=who,
                    added_by_role=role,
                    added_at=when,
                )

    def consents(self) -> None:
        """Every family answers for photos and for the use of data when a learner joins; a few have not yet."""
        kit, rng = self.kit, self.random
        kit.add("tenant_compliance", pack_code="dpdp")
        for learner, _ in self.here:
            key, asked = learner.id.removeprefix("lrn-"), at(max(learner.joined_on, kit.start), 10)
            asked = min(asked, at(kit.today - timedelta(3), 10))
            answer = "pending" if rng.random() < 0.03 else "opted_out" if rng.random() < 0.06 else "allowed"
            media = {"allowed": "granted", "opted_out": "withdrawn", "pending": "pending"}[answer]
            ids = {}
            for purpose, status in (("data_processing", "granted"), ("media_sharing", media)):
                gone = asked + timedelta(days=1) if status == "withdrawn" else None
                ids[purpose] = kit.add(
                    "consents",
                    id=f"cns-{key}-{purpose[:4]}",
                    person_id=learner_person(learner),
                    purpose=purpose,
                    status=status,
                    given_by_person_id=learner.home.guardians[0].id,
                    method="paper",
                    recorded_at=asked,
                    withdrawn_at=gone,
                )
            kit.add(
                "learner_media_consents",
                learner_id=learner.id,
                status=answer,
                consent_id=None if answer == "pending" else ids["media_sharing"],
                updated_at=asked,
                answer_keys=[],
            )
        head = "usr" + kit.duty.head.adult.id.removeprefix("per")
        for nth, (kind, status) in enumerate(ASKED):
            got = at(kit.duty.workday(kit.today - timedelta(200 - 48 * nth)), 11)
            done = got + timedelta(days=9) if status == "completed" else None
            who = rng.choice(self.here)[0].home.guardians[0].id
            kit.add(
                "data_subject_requests",
                id=f"dsr-{kit.school.short}-{nth + 1}",
                person_id=who,
                kind=kind,
                status=status,
                received_at=got,
                due_at=got + timedelta(days=30),
                completed_at=done,
                handled_by=head if done else None,
            )

    def tables(self) -> Tables:
        return self.kit.tables(
            "credential_templates",
            "issued_credentials",
            "portfolios",
            "portfolio_entries",
            "tenant_compliance",
            "consents",
            "learner_media_consents",
            "data_subject_requests",
        )
