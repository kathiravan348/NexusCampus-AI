"""Staff, things and campus life of the CBSE school (NEX-899): the Matric plan with other places and another size."""

from dataclasses import replace

from nexus.demo.institutions import Job
from nexus.demo.like import sized_campus, sized_house, told
from nexus.demo.matric_campus import CAMPUS as MATRIC_CAMPUS
from nexus.demo.matric_house import HOUSE as MATRIC_HOUSE
from nexus.demo.matric_staff import JOBS as MATRIC_JOBS
from nexus.demo.matric_staff import STAFF_PLAN as MATRIC_STAFF
from nexus.demo.matric_year import NOTICES as MATRIC_NOTICES

COUNTS = {"KGT": 8, "PRT": 34, "BTT": 42, "PGT": 19, "PET": 5, "OFFICE": 7, "ACCT": 4, "LAB": 4, "LIB": 2,
          "DRIVER": 8, "ATT": 8, "CARE": 6, "CANTEEN": 4}  # fmt: skip
EXPERTS = {
    "BTT": {"ENG": 7, "MAT": 8, "SCI": 8, "HIN": 5, "TAM": 5, "SOC": 5, "ICT": 4},
    "PGT": {"ENG": 3, "MAT": 3, "PHY": 2, "CHE": 2, "BIO": 2, "CSC": 2, "COM": 3, "HUM": 2},
}
#: Compared with the Matric school: 1.5 times the learners, and pay and prices of a dearer school.
SIZE, PAY = 1.5, 1.35


def staffed(
    jobs: tuple[Job, ...], counts: dict[str, int], experts: dict[str, dict[str, int]], pay: float
) -> tuple[Job, ...]:
    """The same jobs with other numbers of people, and pay so many times as high."""
    return tuple(
        replace(
            job,
            count=counts.get(job.code, job.count),
            experts=experts.get(job.code, {}),
            pay=(round(job.pay[0] * pay / 100) * 100, round(job.pay[1] * pay / 100) * 100),
        )
        for job in jobs
    )


JOBS = staffed(MATRIC_JOBS, COUNTS, EXPERTS, PAY)

WORDS = {
    "Vaigai dam": "Aliyar dam",
    "Vaigai Paper": "Noyyal Paper",
    "Thendral Stationery": "Kuyil Stationery",
    "Meenambal Paper": "Annapoorani Paper",
    "Pandiya Print": "Textile City Print",
    "Koodal Offset": "Race Course Offset",
    "Porunai Sports": "Anaimalai Sports",
    "Old palace, Madurai": "Forest museum, Coimbatore",
    "Palace and museum": "Forest museum",
    "Palace": "Museum",
    "District science centre, Tirunelveli": "Regional science centre, Coimbatore",
    "near Melur": "near Pollachi",
    "Sirumalai hills": "Maruthamalai hills",
    "Madurai": "Coimbatore",
    "Thenmalai Matric School": "Thenmalai Public School",
    "Karuvelam Higher Secondary School": "Karuvelam Senior Secondary School",
    "higher secondary": "senior secondary",
    "Half-yearly": "Term 2",
    "half-yearly": "Term 2",
}
CLASSES = {
    f"{level}-{old}": f"{level}-{new}"
    for level in (11, 12)
    for old, new in (("BM1", "SMA"), ("BM2", "SBI"), ("CS1", "COM"), ("CS2", "HUM"))
}
_HOUSE = told(MATRIC_HOUSE, WORDS, CLASSES)
HOUSE = replace(
    sized_house(_HOUSE, SIZE, money=SIZE * 1.6),
    things=tuple(
        replace(one, each=8)
        if one.code == "BUS"
        else replace(
            one, places=tuple(place for place in one.places if place[2:] != "-COM" or place in CLASSES.values())
        )
        for one in _HOUSE.things
    ),
)
CAMPUS = sized_campus(told(MATRIC_CAMPUS, WORDS), SIZE)
STAFF_PLAN = told(MATRIC_STAFF, WORDS)
NOTICES = told(MATRIC_NOTICES, WORDS, {"MID HIGH": "MID SEC", "HSC": "SSC"})
