"""Teams, training, matches and fitness tests (M65, NEX-911)."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.campus_plan import Team
from nexus.demo.kit import Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.structure import Tables

#: Weeks between two matches of a team, and weeks of training that are shown.
MATCH_EVERY, TRAINING_WEEKS = 5, 26


class Sports:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("sports")
        for number, team in enumerate(kit.plan.teams, 1):
            self.team(number, team)
        self.fitness()

    def squad(self, year: AcademicYear, team: Team, number: int) -> list[Learner]:
        rng = self.kit.random(f"squad:{number}:{year.index}")
        here = [one for one in self.kit.of_age(year, *team.ages) if one.joined_on < self.kit.today]
        chosen = rng.sample(here, min(team.size, len(here)))
        # The demo's learners play in one team that fits their age.
        extra = [x for n, x in enumerate(self.kit.focus) if x in here and x not in chosen and number % 3 == n]
        return [*chosen[: team.size - len(extra)], *extra]

    def team(self, number: int, team: Team) -> None:
        kit = self.kit
        id_ = f"tem-{kit.school.short}-{number:02d}"
        coach = kit.duty.by_job[kit.plan.sports][number % len(kit.duty.by_job[kit.plan.sports])]
        coach = coach if coach.left_on is None else kit.duty.first(kit.plan.sports, kit.today)
        kit.add(
            "sport_teams",
            id=id_,
            sport=team.sport,
            name=team.name,
            age_group=team.age_group,
            gender=team.gender,
            active=True,
        )
        kit.add("sport_team_coaches", team_id=id_, position=0, staff_profile_id=coach.id)
        for position, one in enumerate(self.squad(kit.years[-1], team, number)):
            kit.add(
                "sport_team_squad",
                team_id=id_,
                position=position,
                learner_id=one.id,
                squad_position=team.places[position % len(team.places)],
                captain=position == 0,
            )
        for year in kit.years:
            self.matches(id_, number, team, year)
        self.training(id_, team, coach.id, self.squad(kit.years[-1], team, number))

    def matches(self, id_: str, number: int, team: Team, year: AcademicYear) -> None:
        kit, rng = self.kit, self.random
        squad = self.squad(year, team, number)
        saturdays = [day for day in year.school_days() if day.isoweekday() == 6 and day >= kit.start]
        for day in saturdays[number % MATCH_EVERY + 1 :: MATCH_EVERY]:
            if day > kit.today + timedelta(60):
                break
            over = kit.duty.past(day)
            state = rng.choices(("played", "cancelled", "postponed"), (92, 4, 4))[0] if over else "scheduled"
            ours, theirs = (self.score(team), self.score(team)) if state == "played" else (None, None)
            result = None
            if ours is not None and theirs is not None:
                result = "win" if ours > theirs else "loss" if ours < theirs else "draw"
            home = rng.random() < 0.5
            made = at(min(day - timedelta(20), kit.today - timedelta(2)), 15, 0)
            match = kit.next_id("fix", "sport_fixtures")
            rival = rng.choice(kit.plan.rivals)
            kit.add(
                "sport_fixtures",
                id=match,
                team_id=id_,
                opponent_kind="school",
                opponent_name=rival,
                starts_at=at(day, 14, 0),
                venue="School ground" if home else f"Ground of {rival}",
                home_away="home" if home else "away",
                status=state,
                our_score=ours,
                their_score=theirs,
                outcome=result,
                created_at=made,
                updated_at=at(day, 17, 0) if over else made,
            )
            if ours:
                self.share(match, team, squad, ours)

    def score(self, team: Team) -> int:
        return max(0, round(self.random.triangular(0, team.best, team.usual)))

    def share(self, match: str, team: Team, squad: list[Learner], total: int) -> None:
        """Splits the score among a few players, so the match and its players agree."""
        kit, rng, left = self.kit, self.random, total
        players = rng.sample(squad, min(len(squad), 5))
        for nth, one in enumerate(players):
            value = left if nth == len(players) - 1 else rng.randint(0, left)
            left -= value
            if value:
                kit.add(
                    "match_contributions",
                    id=kit.next_id("mco", "match_contributions"),
                    fixture_id=match,
                    learner_id=one.id,
                    kind=team.scores,
                    value=value,
                )

    def training(self, id_: str, team: Team, coach: str, squad: list[Learner]) -> None:
        kit, rng = self.kit, self.random
        year = kit.years[-1]
        first = max(year.starts_on, kit.today - timedelta(7 * TRAINING_WEEKS))
        for day in year.school_days(kit.today + timedelta(14)):
            if day < first or day.isoweekday() not in team.weekdays:
                continue
            session = kit.next_id("trs", "training_sessions")
            kit.add(
                "training_sessions",
                id=session,
                team_id=id_,
                starts_at=at(day, 16, 15),
                duration_minutes=75,
                focus=rng.choice(("Fitness and passing", "Match practice", "Technique", "Teamwork", "Speed")),
                coach_staff_profile_id=coach,
            )
            for one in squad if kit.duty.past(day) else []:
                row = kit.next_id("tra", "training_attendance")
                kit.add(
                    "training_attendance",
                    id=row,
                    session_id=session,
                    learner_id=one.id,
                    status=rng.choices(("present", "absent", "excused", "injured"), (86, 7, 5, 2))[0],
                    client_id=stamp(row),
                    recorded_by_staff_profile_id=coach,
                    at=at(day, 16, 20),
                )

    def fitness(self) -> None:
        """Twice a year for some classes; most learners do a little better the second time."""
        kit = self.kit
        for year in kit.years:
            for turn, number in enumerate((35, 150)):
                day = kit.nth_day(year, number)
                if day is not None and kit.duty.past(day):
                    self.tests(year, day, turn)

    def tests(self, year: AcademicYear, day: date, turn: int) -> None:
        kit, rng = self.kit, self.random
        coach = kit.duty.first(kit.plan.sports, day).id
        for one in kit.of_age(year, *kit.plan.fitness_ages):
            for name, unit, usual, spread in kit.plan.fitness:
                value = rng.gauss(usual, spread) * (1 + (0.03 if unit != "seconds" else -0.02) * turn)
                kit.add(
                    "fitness_records",
                    id=kit.next_id("fit", "fitness_records"),
                    learner_id=one.id,
                    test_name=name,
                    value=str(max(1, round(value) if unit in ("count", "cm") else round(value, 1))),
                    unit=unit,
                    tested_on=day,
                    recorded_by_staff_profile_id=coach,
                    created_at=at(day, 15, 30),
                )

    def tables(self) -> Tables:
        return self.kit.tables(
            "sport_teams",
            "sport_team_coaches",
            "sport_team_squad",
            "sport_fixtures",
            "match_contributions",
            "training_sessions",
            "training_attendance",
            "fitness_records",
        )
