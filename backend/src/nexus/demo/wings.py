"""The multi-wing school of the demo (NEX-900): one campus in Chennai with four wings, 144 classes, 5,800 learners.

Lessons, grades and exams are those of the CBSE school; people, places and size are its own.
"""

from dataclasses import replace

from nexus.demo.cbse import CBSE, TOTAL, cbse_levels, fees_of
from nexus.demo.cbse_plan import CAMPUS as CBSE_CAMPUS
from nexus.demo.cbse_plan import HOUSE as CBSE_HOUSE
from nexus.demo.cbse_plan import JOBS as CBSE_JOBS
from nexus.demo.cbse_plan import NOTICES, STAFF_PLAN, staffed
from nexus.demo.institutions import Buses, BusLine, Room
from nexus.demo.like import sized_campus, sized_house, told

COUNTS = {"VHEAD": 4, "KGT": 18, "PRT": 80, "BTT": 98, "PGT": 34, "PET": 11, "OFFICE": 14, "ACCT": 7, "LAB": 8,
          "LIB": 4, "DRIVER": 18, "ATT": 18, "CARE": 12, "NURSE": 2, "COUNSEL": 2, "CANTEEN": 5}  # fmt: skip
EXPERTS = {
    "BTT": {"ENG": 16, "MAT": 19, "SCI": 19, "HIN": 12, "TAM": 12, "SOC": 12, "ICT": 8},
    "PGT": {"ENG": 6, "MAT": 6, "PHY": 3, "CHE": 3, "BIO": 2, "CSC": 5, "COM": 6, "HUM": 3},
}
#: Compared with the CBSE school.
SIZE = 2.4
WORDS = {
    "Aliyar dam": "Poondi reservoir",
    "Noyyal Paper": "Adyar Bridge Paper",
    "Kuyil Stationery": "Marina Stationery",
    "Annapoorani Paper": "Neithal Paper",
    "Textile City Print": "Harbour City Print",
    "Race Course Offset": "Light House Offset",
    "Anaimalai Sports": "Palkalai Sports",
    "Forest museum, Coimbatore": "Government museum, Chennai",
    "Regional science centre, Coimbatore": "Science centre, Chennai",
    "Forest museum": "Government museum",
    "near Pollachi": "near Mamallapuram",
    "Maruthamalai hills": "Javadhu hills",
    "Coimbatore": "Chennai",
    "MID SEC": "SEC",
}
#: The nine sections of Classes 11 and 12: three groups of maths, two of biology, three of commerce, one of humanities.
GROUPS = "SMA SMB SMC SBI SBJ COM CON COP HUM"

_SCHOOL_PLACE = (12.9750, 80.2120)
#: Real parts of the city and roughly where they are; the school itself stands nowhere.
_WAYS = (
    ("Tambaram", ("Tambaram", 12.925, 80.118), ("Chromepet", 12.952, 80.141), ("Pallavaram", 12.968, 80.150)),
    ("Selaiyur", ("Selaiyur", 12.916, 80.140), ("Rajakilpakkam", 12.917, 80.152), ("Sembakkam", 12.926, 80.158)),
    ("Medavakkam", ("Medavakkam", 12.920, 80.192), ("Kovilambakkam", 12.941, 80.186), ("Pallikaranai", 12.938, 80.212)),
    ("Sholinganallur", ("Sholinganallur", 12.901, 80.228), ("Karapakkam", 12.914, 80.229),
     ("Perungudi", 12.965, 80.246)),
    ("Kelambakkam", ("Kelambakkam", 12.787, 80.220), ("Navalur", 12.846, 80.226), ("Semmancheri", 12.873, 80.227)),
    ("Injambakkam", ("Injambakkam", 12.918, 80.250), ("Neelankarai", 12.949, 80.255), ("Palavakkam", 12.960, 80.257)),
    ("Adyar", ("Besant Nagar", 13.000, 80.267), ("Adyar", 13.003, 80.255), ("Thiruvanmiyur", 12.983, 80.259)),
    ("Mylapore", ("Triplicane", 13.059, 80.276), ("Mylapore", 13.034, 80.268), ("Mandaveli", 13.027, 80.263)),
    ("T. Nagar", ("Nungambakkam", 13.060, 80.242), ("T. Nagar", 13.042, 80.234), ("Saidapet", 13.021, 80.224)),
    ("Vadapalani", ("Koyambedu", 13.070, 80.195), ("Vadapalani", 13.050, 80.212), ("Ashok Nagar", 13.037, 80.212)),
    ("Porur", ("Porur", 13.038, 80.156), ("Valasaravakkam", 13.043, 80.173), ("Ramapuram", 13.032, 80.178)),
    ("Anna Nagar", ("Anna Nagar", 13.085, 80.210), ("Aminjikarai", 13.071, 80.222), ("Kodambakkam", 13.052, 80.225)),
    ("Ambattur", ("Ambattur", 13.114, 80.155), ("Mogappair", 13.084, 80.175), ("Virugambakkam", 13.053, 80.192)),
    ("Perambur", ("Perambur", 13.113, 80.233), ("Kilpauk", 13.083, 80.242), ("Chetpet", 13.071, 80.242)),
    ("Velachery", ("Vijayanagar", 12.973, 80.221), ("Velachery", 12.979, 80.221)),
    ("Nanganallur", ("Nanganallur", 12.981, 80.188), ("Madipakkam", 12.963, 80.199), ("Adambakkam", 12.988, 80.204)),
    ("Guindy", ("Alandur", 13.000, 80.201), ("Guindy", 13.007, 80.213)),
    ("Kundrathur", ("Kundrathur", 12.998, 80.097), ("Pammal", 12.975, 80.133), ("Meenambakkam", 12.987, 80.176)),
)  # fmt: skip

_LARGE = {
    **CBSE.rooms,
    **{f"CL{n}": Room(f"Computer lab {n}", "lab", 42) for n in range(4, 11)},
    "LIB2": Room("Library of the primary wing", "library", 60),
    "LIB3": Room("Library of the senior wing", "library", 60),
    "GR4": Room("Playground of the primary wing", "sports", 120),
    "GR5": Room("Volleyball courts", "sports", 80),
}
#: More places for the same things.
_MORE = {"PC": tuple(f"CL{n}" for n in range(3, 11)), "RACK": ("LIB2", "LIB3")}
_HOUSE = sized_house(told(CBSE_HOUSE, WORDS), SIZE)

WINGS = replace(
    CBSE,
    key="wings",
    tenant_id="ten-tn-wings",
    name="Kadal Thendral Integrated School",
    short="wng",
    city="Chennai",
    postal_code="600000",
    colours=("#1B4B7A", "#A7C9F2"),
    domain="kadalthendral.example.edu",
    programs={
        "KG": ("Nursery wing", "early_years"),
        "PRI": ("Primary wing, Classes 1 to 5", "school_stage"),
        "SEC": ("Secondary wing, Classes 6 to 10", "school_stage"),
        "SSC": ("Senior wing, Classes 11 and 12", "school_stage"),
    },
    rooms=_LARGE,
    levels=cbse_levels((("PRI", 1, 5), ("SEC", 6, 10)), ("ABCDEFGH", 30), "ABCDEFGHIJK", (40, 42, 45), GROUPS),
    fees={level: fees_of(level, round(total * 12 // 10, -3)) for level, total in TOTAL.items()},
    buses=Buses(
        lines=tuple(BusLine(name, tuple(stops), _SCHOOL_PLACE) for name, *stops in _WAYS),
        seats=54,
        fee=19_000,
        share=0.155,
        programs=frozenset({"PRI", "SEC", "SSC"}),
    ),
    examined=frozenset({"PRI", "SEC", "SSC"}),
    notices=told(NOTICES, WORDS),
    jobs=staffed(CBSE_JOBS, COUNTS, EXPERTS, 1.1),
    staff_plan=told(STAFF_PLAN, WORDS),
    house=replace(
        _HOUSE,
        things=tuple(
            replace(
                one,
                each=len(_WAYS) if one.code == "BUS" else one.each,
                places=(*one.places, *_MORE.get(one.code, ())),
            )
            for one in _HOUSE.things
        ),
    ),
    campus=sized_campus(told(CBSE_CAMPUS, WORDS), SIZE),
)
