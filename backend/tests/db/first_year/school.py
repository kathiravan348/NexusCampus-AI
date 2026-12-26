"""One institution of the first-year test: created by the installer's command, then driven through the API."""

from datetime import date, datetime, timedelta
from typing import Any, cast
from zoneinfo import ZoneInfo

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr

from nexus.provisioning.first import main as first_institution
from nexus.settings import Settings
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m18.test_setup import Api
from tests.fake_keycloak import FakeKeycloak

Body = dict[str, Any]
#: The day at the school. Between 00:00 and 05:30 in India it is still yesterday in UTC.
TODAY = datetime.now(ZoneInfo("Asia/Kolkata")).date()
START, END = TODAY - timedelta(days=200), TODAY + timedelta(days=100)
NEXT = END + timedelta(days=1)
# type -> how its programme, class and term are called
SHAPES = {
    "ey": ("early_years", "group", "term"),
    "k12": ("school_stage", "section", "term"),
    "he": ("degree", "section", "semester"),
    "voc": ("diploma", "batch", "term"),
    "tp": ("course", "batch", "block"),
    "sk": ("certificate", "batch", "session"),
    "onl": ("course", "cohort", "block"),
    "grp": ("school_stage", "section", "term"),
}


class School:
    """One institution, driven through the API by whoever is signed in."""

    def __init__(self, client: TestClient, kc: FakeKeycloak, kind: str) -> None:
        self.client, self.kc, self.kind = client, kc, kind
        self.tenant, self.id = f"ten-first-{kind}", f"ins-ten-first-{kind}"
        self.api = Api(client)

    def post(self, path: str, body: Any = None, status: int = 201) -> dict[str, Any]:
        return self.api("POST", path, body, status)

    def items(self, path: str, **params: Any) -> list[dict[str, Any]]:
        res = self.client.get(f"/api/v1/{path}", params=params)
        assert res.status_code == 200, f"{path}: {res.text}"
        return list(res.json()["items"])

    def mail(self, who: str) -> str:
        return f"{who}@{self.kind}.example.edu"

    def enter(self, who: str) -> None:
        email = self.mail(who)
        self.client.cookies.clear()
        done = sign_in(self.client, self.kc, sub=f"kc-{email}", email=email, organization=[self.tenant])
        assert done.status_code == 302 and "error" not in done.headers["location"], done.headers["location"]


def provision(client: TestClient, db: DbUrls, kind: str) -> None:
    state = cast(FastAPI, client.app).state
    settings = Settings(
        install_mode="self_hosted",
        region="in",
        database_url=SecretStr(db.app_url),
        migrate_database_url=SecretStr(db.owner_url),
    )
    argv = ["--id", f"ten-first-{kind}", "--name", f"First {kind}", "--type", kind]
    argv += ["--admin-name", "Asha Verma", "--admin-email", f"head@{kind}.example.edu"]
    first_institution(argv, settings=settings, vault=state.vault, keycloak=state.keycloak_admin)


def set_up(s: School) -> dict[str, str]:
    """Campus, two years, staff, programme with two levels, subject, classes."""
    program_kind, group_kind, period_kind = SHAPES[s.kind]
    ids: dict[str, str] = {}
    address = {"line1": "1 Main Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "MAIN", "name": "Main", "timeZone": None, "address": address}
    ids["campus"] = s.post("campuses", campus)["id"]

    def year(name: str, starts: date, ends: date) -> str:
        middle = starts + (ends - starts) / 2
        halves = ((starts, middle), (middle + timedelta(days=1), ends))
        periods = [
            {"id": f"per-{name}-{n}", "kind": period_kind, "name": f"Part {n}", "startsOn": str(a), "endsOn": str(b)}
            for n, (a, b) in enumerate(halves, 1)
        ]
        body = {"academicYear": name, "startsOn": str(starts), "endsOn": str(ends), "periods": periods}
        body |= {"holidays": [], "displayCalendar": "gregory"}
        return str(s.post(f"institutions/{s.id}/calendars", body)["id"])

    ids["year"], ids["next"] = year("Y1", START, END), year("Y2", NEXT, NEXT + timedelta(days=300))

    me = s.client.get("/api/v1/me").json()["user"]["id"]
    place = {"institutionId": s.id, "campusId": None, "effectiveFrom": str(START)}
    ids["head"] = s.post(f"users/{me}/staff-profile", place)["id"]  # the first administrator is staff too
    teacher = next(role["id"] for role in s.items("roles") if role["name"] == "Teacher")
    invite: Body = {
        "personId": None,
        "legalName": "Ravi Menon",
        "email": s.mail("teacher"),
        "roleId": teacher,
    }
    invite |= {"scope": {"kind": "institution", "targetId": s.id}, "staffProfile": place}
    s.post("users/invite", invite)

    level = [{"code": "L1", "name": "Level 1"}, {"code": "L2", "name": "Level 2"}]
    program = {"code": "MAIN", "name": "Main programme", "kind": program_kind, "durationYears": 2, "levels": level}
    subject = {"code": "LANG", "name": "Language", "kind": "core", "credits": None}
    s.post("academic-structure", {"institutionId": s.id, "programs": [program], "subjects": [subject]})
    ids["program"], ids["subject"] = s.items("programs")[0]["id"], s.items("subjects")[0]["id"]
    levels = [row["id"] for row in sorted(s.items("year-levels"), key=lambda row: str(row["code"]))]
    for key, year_id, level_id in (("class", ids["year"], str(levels[0])), ("target", ids["next"], str(levels[1]))):
        group: Body = {
            "campusId": ids["campus"],
            "academicYearId": year_id,
            "programId": ids["program"],
            "capacity": 30,
        }
        group |= {"yearLevelId": level_id, "kind": group_kind, "code": key.upper(), "name": key.title()}
        ids[key] = s.post("class-groups", {**group, "homeroomStaffProfileId": ids["head"]})["id"]
    offering: Body = {
        "subjectId": ids["subject"],
        "periodId": None,
        "staffProfileIds": [ids["head"]],
        "weeklyPeriods": 1,
    }
    s.post("subject-offerings", {"classGroupId": ids["class"], "offerings": [offering]})
    ids["offering"] = s.items("subject-offerings")[0]["id"]
    return ids
