"""Research of a university (M71), NEX-907: projects with their teams, grants, papers and ethics approvals.

No sponsor, journal or paper is real, and no paper has a DOI, because any number could belong to a real one."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import add_months
from nexus.demo.college_life import Research
from nexus.demo.kit import Kit, stamp
from nexus.demo.people import Staff
from nexus.demo.structure import Tables

LAKH = 100_000 * 100
SPENDING = (("staff", "Project assistants", 45), ("equipment", "Instruments", 25), ("consumables", "Material", 14),
            ("travel", "Field work and meetings", 8), ("overhead", "Share of the university", 8))  # fmt: skip
PAPERS = (("journal_article", "{}: results of the first year"), ("conference_paper", "{}: early findings"),
          ("journal_article", "{}: a comparison of two methods"), ("dataset", "{}: measurements"),
          ("report", "{}: report to the sponsor"), ("book_chapter", "{}: an overview"))  # fmt: skip


class ResearchWork:
    def __init__(self, kit: Kit, plan: Research) -> None:
        self.kit, self.plan, self.random = kit, plan, kit.random("research")
        self.scholars = [x for x in kit.here[kit.years[-1].index] if x[0].status == "enrolled"]
        topics = [(expert, text) for expert, texts in plan.topics.items() for text in texts]
        # One after another through the departments, so that the newest projects are not all of one.
        topics.sort(key=lambda one: plan.topics[one[0]].index(one[1]))
        for nth, (expert, text) in enumerate(topics):
            self.project(nth, expert, text, len(topics))

    def team(self, expert: str) -> list[Staff]:
        people = [one for one in self.kit.duty.staff("FAC") if one.expert == expert and one.is_here(self.kit.today)]
        return self.random.sample(people, min(3, len(people)))

    def project(self, nth: int, expert: str, text: str, count: int) -> None:
        kit, rng = self.kit, self.random
        title, _, mark = text.partition("|")
        id_ = f"rpj-{kit.school.short}-{nth + 1:03d}"
        # The first ones are the oldest: from three years ago until today.
        months = 34 - nth * 36 // count
        status = "proposed" if months < 1 else "completed" if months > 26 else "active"
        if nth % 23 == 17:
            status = "withdrawn"
        begin = add_months(kit.today, -max(months, -2)).replace(day=1)
        end = add_months(begin, 24) - timedelta(1)
        made = at(min(begin, kit.back(3)) - timedelta(50), 11)
        team = self.team(expert)
        near = [one for one, place in self.scholars if place.level.track in self.plan.tracks.get(expert, ())]
        helpers = rng.sample(near, min(len(near), rng.randint(1, 4)))
        roles = ("principal_investigator", "co_investigator", "researcher")
        done = status == "completed"
        kit.add(
            "research_projects", id=id_, institution_id=kit.school.institution_id, client_id=stamp(id_),
            code=f"R{begin.year}-{expert}-{nth + 1:02d}", title=title,
            summary=f"The group studies {title[0].lower()}{title[1:]} with measurements in Tamil Nadu and shares the "
            f"data.",
            status=status, start_on=begin, end_on=end if done or status == "active" else None,
            team=[{"staffProfileId": one.id, "role": role} for one, role in zip(team, roles, strict=False)],
            learner_ids=[one.id for one in helpers], created_at=made,
            updated_at=at(kit.back(4), 12) if not done else at(min(end, kit.back(5)), 12),
        )  # fmt: skip
        self.grant(nth, id_, status, begin, end, made.date())
        if status in ("active", "completed"):
            self.papers(nth, id_, title, team, [one.id for one in helpers], begin)
        if mark:
            self.ethics(nth, id_, mark, status, begin, end, made.date())

    def grant(self, nth: int, project: str, status: str, begin: date, end: date, made: date) -> None:
        kit, rng = self.kit, self.random
        state = {"completed": "closed", "active": "awarded", "withdrawn": "declined"}.get(status, "submitted")
        if status == "proposed" and nth % 3 == 0:
            state = "drafting"
        asked = rng.randint(6, 58) * LAKH
        given = asked * rng.choice((70, 80, 90, 100)) // 100 if state in ("awarded", "closed") else None
        sent = at(made + timedelta(9), 15)
        id_ = kit.add(
            "research_grants", id=f"rgr-{project[4:]}", project_id=project, client_id=stamp(f"grant-{project}"),
            sponsor_name=self.plan.sponsors[nth % len(self.plan.sponsors)],
            sponsor_reference=f"DEMO/{begin.year}/{nth + 101}" if given else None, status=state, currency="INR",
            requested_amount=asked, awarded_amount=given, submitted_at=None if state == "drafting" else sent,
            awarded_on=begin - timedelta(12) if given else None, starts_on=begin if given else None,
            ends_on=end if given else None,
            created_at=at(made + timedelta(2), 10), updated_at=max(sent, at(kit.back(6), 9)),
        )  # fmt: skip
        if not given:
            return
        part = min(1.0, max(0.03, (kit.today - begin).days / (end - begin).days))
        for line, (category, label, share) in enumerate(SPENDING, 1):
            budget = given * share // 100
            used = 0.97 if state == "closed" else min(1.04, part * rng.uniform(0.7, 1.15))
            kit.add(
                "research_budget_lines", id=f"rbl-{project[4:]}-{line}", grant_id=id_, category=category, label=label,
                    currency="INR", budget_amount=budget, spent_amount=int(budget * used) // 100 * 100,
                    created_at=sent, updated_at=at(kit.back(6), 9))  # fmt: skip

    def papers(self, nth: int, project: str, title: str, team: list[Staff], helpers: list[str], begin: date) -> None:
        kit, rng = self.kit, self.random
        for number in range(min(6, (kit.today - begin).days // 120)):
            kind, pattern = PAPERS[(nth + number) % len(PAPERS)]
            day = begin + timedelta(90 + number * 110)
            age = (kit.today - day).days
            state = "published" if age > 150 else rng.choice(("accepted", "submitted", "submitted", "rejected"))
            if age < 40:
                state = "draft"
            out = day + timedelta(140)
            writers = [{"order": 1, "staffProfileId": team[0].id, "learnerId": None, "externalName": None}]
            if helpers:
                writers.append({"order": 2, "staffProfileId": None, "learnerId": helpers[0], "externalName": None})
            if number % 2:
                writers.append({"order": len(writers) + 1, "staffProfileId": None, "learnerId": None,
                                "externalName": self.plan.guests[nth % len(self.plan.guests)]})  # fmt: skip
            kit.add(
                "research_publications", id=f"rpb-{project[4:]}-{number + 1}", institution_id=kit.school.institution_id,
                project_id=project, kind=kind, title=pattern.format(title),
                venue=self.plan.venues[(nth + number) % len(self.plan.venues)] if kind != "dataset" else None,
                status=state, published_on=out if state == "published" else None, authors=writers,
                open_access=rng.random() < 0.45, created_at=at(day, 11),
                updated_at=at(out if state == "published" else min(day + timedelta(20), kit.back(2)), 12),
            )  # fmt: skip

    def ethics(self, nth: int, project: str, mark: str, status: str, begin: date, end: date, made: date) -> None:
        """`mark`: people take part, or children do."""
        kit = self.kit
        state = "approved" if nth % 3 else "approved_with_conditions"
        if status == "proposed":
            state = "submitted"
        elif status == "completed":
            state = "expired"
        elif status == "withdrawn":
            state = "withdrawn"
        sent, decided = at(made + timedelta(5), 10), at(made + timedelta(26), 16)
        ruled = state in ("approved", "approved_with_conditions", "expired", "rejected")
        kit.add(
            "research_ethics_approvals", id=f"rea-{project[4:]}", project_id=project,
            committee_name="Research ethics committee of the university", reference=f"EC/{made.year}/{nth + 11}",
            risk_level="moderate" if mark == "children" else "low", involves_human_participants=True,
            involves_minors=mark == "children", status=state, submitted_at=sent,
            decided_by_staff_profile_id=kit.duty.first("VHEAD", kit.today).id if ruled else None,
            decided_at=decided if ruled else None,
            conditions="Written consent in Tamil; names are kept apart from the answers."
            if state == "approved_with_conditions" else None,
            valid_from=begin if ruled else None, valid_until=end if ruled else None,
            created_at=at(made + timedelta(3), 10),
            updated_at=decided if ruled else sent,
        )  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables("research_projects", "research_grants", "research_budget_lines", "research_publications",
                               "research_ethics_approvals")  # fmt: skip
